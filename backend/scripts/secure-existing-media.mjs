import 'dotenv/config';
import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { v2 as cloudinary } from 'cloudinary';

const databaseUrl = process.env.DATABASE_URL;
const cloudinaryUrl = process.env.CLOUDINARY_URL;
if (!databaseUrl || !cloudinaryUrl) {
  throw new Error('DATABASE_URL et CLOUDINARY_URL sont obligatoires.');
}

const parsedDatabaseUrl = new URL(databaseUrl);
const databaseHost = parsedDatabaseUrl.hostname;
if (
  databaseHost.endsWith('.neon.tech') &&
  ['prefer', 'require', 'verify-ca'].includes(
    parsedDatabaseUrl.searchParams.get('sslmode'),
  )
) {
  parsedDatabaseUrl.searchParams.set('sslmode', 'verify-full');
}
const cloudinaryConfig = new URL(cloudinaryUrl);
const cloudName = cloudinaryConfig.hostname;
const apply = process.argv.includes('--apply');
const argument = (name) =>
  process.argv
    .find((value) => value.startsWith(`${name}=`))
    ?.slice(name.length + 1);

cloudinary.config({
  cloud_name: cloudName,
  api_key: decodeURIComponent(cloudinaryConfig.username),
  api_secret: decodeURIComponent(cloudinaryConfig.password),
  secure: true,
});

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: parsedDatabaseUrl.toString() }),
});
const folders = [
  'jokko/professionals/',
  'jokko/medical-credentials/',
  'jokko/dispute-evidence/',
  'jokko/conversation-media/',
];
const inventoryFolders = folders;

function parsePublicUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'res.cloudinary.com' ||
    url.username ||
    url.password
  )
    return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (
    parts[0] !== cloudName ||
    !['image', 'video', 'raw'].includes(parts[1]) ||
    parts[2] !== 'upload'
  )
    return null;
  const uploadPath = parts.slice(3);
  const versionIndex = uploadPath.findIndex((part) => /^v\d+$/.test(part));
  const path = (versionIndex >= 0
    ? uploadPath.slice(versionIndex + 1)
    : uploadPath
  ).join('/');
  if (!folders.some((folder) => path.startsWith(folder))) return null;
  const extension = extname(path);
  if (!extension) return null;
  const publicId = parts[1] === 'raw' ? path : path.slice(0, -extension.length);
  return { oldUrl: value, resourceType: parts[1], publicId };
}

function isProtectedApplicationMediaUrl(value) {
  return /^\/api\/v1\/negotiations\/[0-9a-f-]{36}\/material-quotes\.pdf$/i.test(
    value,
  );
}

async function sourceMediaReferences() {
  const [profiles, credentials, evidence, messages] = await Promise.all([
    prisma.profilProfessionnel.findMany({
      select: {
        id: true,
        urlPieceIdentiteRecto: true,
        urlPieceIdentiteVerso: true,
      },
    }),
    prisma.diplomeMedical.findMany({
      select: { id: true, urlDocument: true },
    }),
    prisma.preuveLitige.findMany({
      select: { id: true, urlFichier: true },
    }),
    prisma.message.findMany({
      where: { urlMedia: { not: null } },
      select: { id: true, urlMedia: true },
    }),
  ]);
  return [
    ...profiles.flatMap((item) => [
      item.urlPieceIdentiteRecto
        ? {
            location: `profilProfessionnel.urlPieceIdentiteRecto:${item.id}`,
            value: item.urlPieceIdentiteRecto,
          }
        : null,
      item.urlPieceIdentiteVerso
        ? {
            location: `profilProfessionnel.urlPieceIdentiteVerso:${item.id}`,
            value: item.urlPieceIdentiteVerso,
          }
        : null,
    ]),
    ...credentials.map((item) => ({
      location: `diplomeMedical.urlDocument:${item.id}`,
      value: item.urlDocument,
    })),
    ...evidence.map((item) => ({
      location: `preuveLitige.urlFichier:${item.id}`,
      value: item.urlFichier,
    })),
    ...messages.map((item) => ({
      location: `message.urlMedia:${item.id}`,
      value: item.urlMedia,
    })),
  ].filter((item) => item?.value);
}

async function publicMediaReferences() {
  const [profiles, portfolio, users] = await Promise.all([
    prisma.profilProfessionnel.findMany({
      select: { urlBanniere: true },
    }),
    prisma.elementPortfolio.findMany({
      select: { urlImage: true },
    }),
    prisma.utilisateur.findMany({
      select: { urlAvatar: true },
    }),
  ]);
  return [
    ...profiles.map((item) => item.urlBanniere),
    ...portfolio.map((item) => item.urlImage),
    ...users.map((item) => item.urlAvatar),
  ].filter(Boolean);
}

async function orphanedPublicAssets(referencedAssets) {
  const known = new Set(
    referencedAssets.map((asset) => `${asset.resourceType}:${asset.publicId}`),
  );
  const orphaned = [];
  for (const folder of inventoryFolders) {
    for (const resourceType of ['image', 'video', 'raw']) {
      let nextCursor;
      do {
        const page = await cloudinary.api.resources({
          resource_type: resourceType,
          type: 'upload',
          prefix: folder,
          max_results: 500,
          ...(nextCursor ? { next_cursor: nextCursor } : {}),
        });
        for (const resource of page.resources ?? []) {
          const key = `${resourceType}:${resource.public_id}`;
          if (!known.has(key) && resource.public_id.startsWith(folder)) {
            orphaned.push({
              oldUrl: resource.secure_url,
              resourceType,
              publicId: resource.public_id,
            });
            known.add(key);
          }
        }
        nextCursor = page.next_cursor;
      } while (nextCursor);
    }
  }
  return orphaned;
}

async function migrateAsset(asset) {
  let newUrl;
  try {
    const renamed = await cloudinary.uploader.rename(
      asset.publicId,
      asset.publicId,
      {
        resource_type: asset.resourceType,
        type: 'upload',
        to_type: 'authenticated',
        invalidate: true,
        overwrite: false,
      },
    );
    newUrl = renamed.secure_url;
  } catch (error) {
    // A previous run may have moved the asset before a database write failed.
    try {
      const existing = await cloudinary.api.resource(asset.publicId, {
        resource_type: asset.resourceType,
        type: 'authenticated',
      });
      newUrl = existing.secure_url;
    } catch {
      throw error;
    }
  }
  if (
    !newUrl ||
    !newUrl.startsWith(
      `https://res.cloudinary.com/${cloudName}/${asset.resourceType}/authenticated/`,
    )
  ) {
    throw new Error('Cloudinary a renvoyé une URL non authentifiée.');
  }

  await prisma.$transaction([
    prisma.profilProfessionnel.updateMany({
      where: { urlPieceIdentiteRecto: asset.oldUrl },
      data: { urlPieceIdentiteRecto: newUrl },
    }),
    prisma.profilProfessionnel.updateMany({
      where: { urlPieceIdentiteVerso: asset.oldUrl },
      data: { urlPieceIdentiteVerso: newUrl },
    }),
    prisma.diplomeMedical.updateMany({
      where: { urlDocument: asset.oldUrl },
      data: { urlDocument: newUrl },
    }),
    prisma.preuveLitige.updateMany({
      where: { urlFichier: asset.oldUrl },
      data: { urlFichier: newUrl },
    }),
    prisma.message.updateMany({
      where: { urlMedia: asset.oldUrl },
      data: { urlMedia: newUrl },
    }),
  ]);
}

try {
  const references = await sourceMediaReferences();
  const urls = [...new Set(references.map((reference) => reference.value))];
  const referencedAssets = urls.map(parsePublicUrl).filter(Boolean);
  const orphanedAssets = process.argv.includes('--scan-cloudinary')
    ? await orphanedPublicAssets(referencedAssets)
    : [];
  const assets = [...referencedAssets, ...orphanedAssets];
  const alreadyAuthenticated = urls.filter((value) => {
    try {
      const url = new URL(value);
      return (
        url.hostname === 'res.cloudinary.com' &&
        url.pathname.startsWith(`/${cloudName}/`) &&
        url.pathname.includes('/authenticated/')
      );
    } catch {
      return false;
    }
  }).length;
  const alreadyProtectedApplicationMedia = urls.filter(
    isProtectedApplicationMediaUrl,
  ).length;
  const unrecognized =
    urls.length -
    referencedAssets.length -
    alreadyAuthenticated -
    alreadyProtectedApplicationMedia;
  const unexpectedKinds = urls
    .filter((value) => !parsePublicUrl(value))
    .filter((value) => !isProtectedApplicationMediaUrl(value))
    .filter((value) => {
      try {
        const url = new URL(value);
        return !(
          url.hostname === 'res.cloudinary.com' &&
          url.pathname.startsWith(`/${cloudName}/`) &&
          url.pathname.includes('/authenticated/')
        );
      } catch {
        return true;
      }
    })
    .map((value) => {
      try {
        const url = new URL(value);
        return url.hostname === 'res.cloudinary.com'
          ? 'cloudinary-other-path'
          : 'external-host';
      } catch {
        return 'invalid-url';
      }
    });
  const unrecognizedValues = new Set(
    urls.filter((value) => {
      if (parsePublicUrl(value)) return false;
      if (isProtectedApplicationMediaUrl(value)) return false;
      try {
        const url = new URL(value);
        return !(
          url.hostname === 'res.cloudinary.com' &&
          url.pathname.startsWith(`/${cloudName}/`) &&
          url.pathname.includes('/authenticated/')
        );
      } catch {
        return true;
      }
    }),
  );
  const unrecognizedLocations = [
    ...new Set(
      references
        .filter((reference) => unrecognizedValues.has(reference.value))
        .map((reference) => reference.location),
    ),
  ];
  console.log(
    JSON.stringify({
      databaseHost,
      cloudName,
      publicAssetsToSecure: assets.length,
      orphanedPublicAssets: orphanedAssets.length,
      alreadyAuthenticated,
      alreadyProtectedApplicationMedia,
      unrecognized,
      unexpectedKinds,
      unrecognizedLocations,
      mode: apply ? 'apply' : 'dry-run',
    }),
  );
  if (apply) {
    if (!process.argv.includes('--scan-cloudinary')) {
      throw new Error(
        'Le scan Cloudinary est obligatoire avant toute application.',
      );
    }
    if (
      argument('--expected-db-host') !== databaseHost ||
      argument('--expected-cloud') !== cloudName ||
      Number(argument('--confirm-asset-count')) !== assets.length
    ) {
      throw new Error(
        'Cible ou nombre de fichiers différent du dry-run. Aucune modification effectuée.',
      );
    }
    if (unrecognized > 0) {
      throw new Error(
        `${unrecognized} référence(s) média non reconnue(s). Examiner et corriger ces références avant toute migration.`,
      );
    }
    const publicAssetKeys = new Set(
      (await publicMediaReferences())
        .map(parsePublicUrl)
        .filter(Boolean)
        .map((asset) => `${asset.resourceType}:${asset.publicId}`),
    );
    for (const asset of assets) {
      const [portfolio, banner, avatar] = await Promise.all([
        prisma.elementPortfolio.findFirst({
          where: { urlImage: asset.oldUrl },
          select: { id: true },
        }),
        prisma.profilProfessionnel.findFirst({
          where: { urlBanniere: asset.oldUrl },
          select: { id: true },
        }),
        prisma.utilisateur.findFirst({
          where: { urlAvatar: asset.oldUrl },
          select: { id: true },
        }),
      ]);
      if (
        portfolio ||
        banner ||
        avatar ||
        publicAssetKeys.has(`${asset.resourceType}:${asset.publicId}`)
      ) {
        throw new Error(
          'Un fichier sensible est aussi utilisé comme image publique. Migration manuelle requise.',
        );
      }
      await migrateAsset(asset);
      console.log(
        `Sécurisé ${createHash('sha256').update(asset.oldUrl).digest('hex').slice(0, 12)}`,
      );
    }
    console.log(`Migration terminée : ${assets.length} fichiers.`);
  }
} finally {
  await prisma.$disconnect();
}
