/**
 * Lists the public images saved in the database whose file no longer exists
 * (HTTP 404 / 410), for example a Cloudinary file that was deleted.
 *
 * READ ONLY: the script never writes to the database. It produces
 *   - dead-images-report.json  every URL checked, with its status
 *   - dead-images-fix.sql      UPDATE statements to REVIEW, then run yourself
 *
 * Usage (from backend/, DATABASE_URL read from .env):
 *   node scripts/find-dead-images.mjs
 *   node scripts/find-dead-images.mjs --concurrency=4 --timeout=15000 --out=./reports
 *
 * Only public image columns are checked. Identity documents, medical
 * credentials, dispute evidence and conversation media are private: asking for
 * them without a signature would give misleading answers, so they are skipped.
 * Only a 404 / 410 counts as "dead"; timeouts, 401/403 and 5xx are reported as
 * "unknown" and never appear in the SQL file.
 */
import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL est obligatoire.');
}

const option = (name, fallback) => {
  const raw = process.argv
    .find((value) => value.startsWith(`--${name}=`))
    ?.slice(name.length + 3);
  return raw === undefined ? fallback : raw;
};
const concurrency = Math.max(1, Number(option('concurrency', 8)) || 8);
const timeoutMs = Math.max(1000, Number(option('timeout', 10000)) || 10000);
const outDir = resolve(option('out', '.'));

// Public image columns only (see the header for what is left out on purpose).
const COLUMNS = [
  { table: 'users', column: 'avatar_url', label: 'Avatar utilisateur' },
  {
    table: 'professional_profiles',
    column: 'banner_url',
    label: 'Bannière prestataire',
  },
  { table: 'services', column: 'image_url', label: 'Image de service' },
  {
    table: 'portfolio_items',
    column: 'image_url',
    label: 'Réalisation (portfolio)',
  },
  { table: 'categories', column: 'icon_url', label: 'Icône de catégorie' },
  {
    table: 'app_banners',
    column: 'image_url',
    label: "Bannière de l'application",
  },
];

const connectionString = (() => {
  const url = new URL(databaseUrl);
  if (
    url.hostname.endsWith('.neon.tech') &&
    ['prefer', 'require', 'verify-ca'].includes(url.searchParams.get('sslmode'))
  ) {
    url.searchParams.set('sslmode', 'verify-full');
  }
  return url.toString();
})();

const quote = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
const sqlString = (value) => `'${value.replaceAll("'", "''")}'`;

async function loadReferences(client) {
  const references = [];
  for (const { table, column, label } of COLUMNS) {
    const meta = await client.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
      [table, column],
    );
    if (meta.rowCount === 0) {
      console.warn(`Colonne absente, ignorée : ${table}.${column}`);
      continue;
    }
    const nullable = meta.rows[0].is_nullable === 'YES';
    const rows = await client.query(
      `SELECT ${quote(column)} AS url, COUNT(*)::int AS rows
       FROM ${quote(table)}
       WHERE ${quote(column)} ~* '^https?://'
       GROUP BY 1`,
    );
    for (const row of rows.rows) {
      references.push({
        table,
        column,
        label,
        nullable,
        url: row.url,
        rows: row.rows,
      });
    }
  }
  return references;
}

async function probe(url) {
  const attempt = async (method) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method,
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'user-agent': 'jokko-dead-image-check/1.0' },
      });
      await response.body?.cancel().catch(() => undefined);
      return { status: response.status };
    } catch (error) {
      return {
        status: null,
        error:
          error?.name === 'AbortError'
            ? 'timeout'
            : String(error?.cause?.code ?? error?.message ?? error),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  let result = await attempt('HEAD');
  // Some hosts refuse HEAD: confirm with a GET before concluding anything.
  if (result.status === null || [400, 403, 405, 501].includes(result.status)) {
    const retry = await attempt('GET');
    if (retry.status !== null || result.status === null) result = retry;
  }
  return result;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await worker(items[index], index);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

const classify = (status) =>
  status === null
    ? 'unknown'
    : status === 404 || status === 410
      ? 'dead'
      : status >= 200 && status < 400
        ? 'ok'
        : 'unknown';

const client = new pg.Client({ connectionString });
await client.connect();
let references;
try {
  // A read-only transaction: even a bug in this script could not modify data.
  await client.query('BEGIN READ ONLY');
  references = await loadReferences(client);
  await client.query('ROLLBACK');
} finally {
  await client.end();
}

const distinctUrls = [...new Set(references.map((reference) => reference.url))];
console.log(
  `${references.length} références, ${distinctUrls.length} adresses distinctes à vérifier (parallélisme ${concurrency}, délai ${timeoutMs} ms)…`,
);

let done = 0;
const probes = new Map();
await mapLimit(distinctUrls, concurrency, async (url) => {
  const result = await probe(url);
  probes.set(url, { ...result, state: classify(result.status) });
  done += 1;
  if (done % 25 === 0 || done === distinctUrls.length) {
    process.stdout.write(`\r  ${done}/${distinctUrls.length} vérifiées`);
  }
});
process.stdout.write('\n');

const report = references.map((reference) => ({
  ...reference,
  status: probes.get(reference.url).status,
  state: probes.get(reference.url).state,
  error: probes.get(reference.url).error ?? null,
}));
const dead = report.filter((item) => item.state === 'dead');
const unknown = report.filter((item) => item.state === 'unknown');

await mkdir(outDir, { recursive: true });
await writeFile(
  join(outDir, 'dead-images-report.json'),
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      totals: {
        references: report.length,
        ok: report.filter((item) => item.state === 'ok').length,
        dead: dead.length,
        unknown: unknown.length,
      },
      items: report,
    },
    null,
    2,
  ),
);

const sql = [
  '-- Images mortes (404 / 410). À RELIRE avant exécution : ce fichier n’a jamais été exécuté.',
  '-- Pensez à une sauvegarde de la base avant tout UPDATE.',
  `-- Généré le ${new Date().toISOString()}`,
  '',
];
for (const item of dead) {
  const where = `${quote(item.column)} = ${sqlString(item.url)}`;
  sql.push(`-- ${item.label} : ${item.rows} ligne(s), HTTP ${item.status}`);
  sql.push(
    item.nullable
      ? `UPDATE ${quote(item.table)} SET ${quote(item.column)} = NULL WHERE ${where};`
      : `-- ${item.table}.${item.column} est obligatoire : remplacer l’image à la main (ou supprimer la ligne).\n-- SELECT * FROM ${quote(item.table)} WHERE ${where};`,
  );
  sql.push('');
}
await writeFile(join(outDir, 'dead-images-fix.sql'), sql.join('\n'));

console.log('\nRésultat');
console.log(
  `  OK      : ${report.filter((item) => item.state === 'ok').length}`,
);
console.log(`  MORTES  : ${dead.length}`);
console.log(`  INCERTAIN (délai, 401/403, 5xx…) : ${unknown.length}`);
for (const item of dead) {
  console.log(
    `\n  [${item.status}] ${item.label} — ${item.table}.${item.column} (${item.rows} ligne(s))\n      ${item.url}`,
  );
}
for (const item of unknown.slice(0, 10)) {
  console.log(
    `\n  [?] ${item.label} — ${item.table}.${item.column} : ${item.status ?? item.error}\n      ${item.url}`,
  );
}
console.log(`\nRapport : ${join(outDir, 'dead-images-report.json')}`);
console.log(
  `SQL à relire : ${join(outDir, 'dead-images-fix.sql')} (non exécuté)`,
);
