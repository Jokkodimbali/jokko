# Médias privés et migration Cloudinary

Les nouveaux justificatifs KYC, diplômes médicaux, preuves de litige et pièces jointes de conversation sont envoyés avec le type Cloudinary `authenticated`. Les images de portfolio, bannières et avatars restent publiques. La lecture des fichiers privés passe par `GET /api/v1/media/private?url=...`, qui vérifie la référence du fichier en base et les droits du demandeur. Les URL de devis PDF générés par Jokko restent des routes API protégées par JWT et vérifient le participant à la négociation; elles ne sont pas déplacées dans Cloudinary.

Les fichiers déjà envoyés avec le type `upload` restent publics tant qu'ils ne sont pas déplacés dans Cloudinary. Le script `backend/scripts/secure-existing-media.mjs` prépare leur migration. Il couvre les références sensibles en base et les fichiers publics non référencés dans les quatre dossiers gérés. Comme `jokko/professionals` contient aussi des images publiques, le script compare les identifiants Cloudinary des pièces candidates aux bannières, portfolios et avatars en base, puis refuse la migration d'un fichier encore utilisé publiquement.

Depuis `backend/`, avec `DATABASE_URL` et `CLOUDINARY_URL` configurés :

```bash
node scripts/secure-existing-media.mjs --scan-cloudinary
```

Le mode par défaut est une simulation en lecture seule. Il affiche le serveur de base de données, le nom du compte Cloudinary, les nombres de fichiers et les champs/identifiants des références non reconnues, sans afficher les URL ni les documents. Vérifier ces valeurs et sauvegarder la base avant l'application. Le script refuse toute application si `unrecognized` est supérieur à zéro : chaque référence historique doit être identifiée et corrigée avant de déplacer les fichiers. Pour appliquer le lot **après validation de la cible et du nombre exact** :

```bash
node scripts/secure-existing-media.mjs --scan-cloudinary --apply \
  --expected-db-host=<hote-confirme> \
  --expected-cloud=<compte-confirme> \
  --confirm-asset-count=<nombre-confirme>
```

Le script déplace chaque fichier avec `to_type=authenticated` et `invalidate=true`, puis met à jour ses références en base. Une reprise est possible : refaire une simulation et utiliser son nouveau nombre. Si un document sensible est aussi utilisé comme image publique de portfolio, bannière ou avatar, le script s'arrête pour éviter de casser ce parcours ; il faut alors séparer les deux usages avant de reprendre.

Après l'application, refaire la simulation : `publicAssetsToSecure` et `unrecognized` doivent valoir zéro. Vérifier aussi qu'une ancienne URL Cloudinary sans signature est refusée, que le propriétaire et l'administrateur peuvent ouvrir le document via l'API, et qu'un autre compte reçoit `403`. L'invalidation du CDN peut prendre quelques minutes. Déployer ensemble le backend et le frontend qui utilisent la nouvelle route avant d'appliquer la migration.

## Images publiques supprimées (404)

Une photo supprimée de Cloudinary reste enregistrée en base : le navigateur la demande, reçoit un `404` et l'application affiche les initiales à la place. Le script `backend/scripts/find-dead-images.mjs` les repère. Il est en **lecture seule** (transaction `READ ONLY`) et ne vérifie que les images publiques : avatars, bannières, services, portfolio, icônes de catégories et bannières de l'application. Les pièces d'identité, justificatifs médicaux, preuves de litige et médias de conversation sont privés et ne sont pas testés.

```bash
cd backend
node scripts/find-dead-images.mjs --out=./rapports-images
```

Options : `--concurrency=8` (requêtes en parallèle), `--timeout=10000` (délai en millisecondes). Seul un `404` ou `410` est classé « morte ». Un délai dépassé, un `401/403` ou une erreur `5xx` sont classés « incertain » et ne figurent jamais dans le SQL.

Le script écrit deux fichiers dans le dossier `--out` :

- `dead-images-report.json` : chaque adresse vérifiée, avec son statut ;
- `dead-images-fix.sql` : des `UPDATE … SET … = NULL` à **relire** puis à exécuter soi-même, après sauvegarde de la base. Pour une colonne obligatoire (portfolio, bannières de l'application), le fichier ne propose qu'une requête `SELECT` : l'image est à remplacer à la main ou la ligne à supprimer.
