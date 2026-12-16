# Jokko Backend

Ne placez aucun identifiant ni mot de passe dans cette documentation. Utilisez un fichier `.env.local` ignoré par Git pour le développement et les secrets GitHub pour les déploiements.

Backend NestJS du projet Jokko, une marketplace de services qui relie clients, prestataires verifies et administration de plateforme autour d'un cycle complet :

- authentification
- profils utilisateurs et professionnels
- recherche geolocalisee
- reservation
- negociation
- messagerie temps reel
- live tracking
- paiement avec escrow
- notifications
- avis
- litiges
- gouvernance admin

## Vue d'ensemble

Le backend est organise par modules metier et suit une separation claire entre :

- `presentation`
- `application`
- `domain`
- `infrastructure`

Le projet utilise :

- NestJS
- TypeScript
- Prisma 7
- PostgreSQL
- Socket.IO
- Swagger

## Modules actuellement implementes

- `auth`
- `users`
- `professionals`
- `categories`
- `search`
- `negotiations`
- `reservations`
- `messaging`
- `live-tracking`
- `calls`
- `payments`
- `notifications`
- `disputes`
- `admin`
- `sante`

Modules encore hors scope backend actuel :

- upload media reel
- documents / factures
- parrainage

## Structure du projet

```text
backend/
  src/
    admin/
    auth/
    categories/
    core/
    disputes/
    live-tracking/
    messaging/
    negotiations/
    notifications/
    payments/
    prisma/
    professionals/
    reservations/
    sante/
    search/
    shared/
    users/
    app.module.ts
    main.ts
  prisma/
    schema.prisma
    migrations/
    seed.ts
  test/
    *.e2e-spec.ts
  docs/
```

## URLs locales

- API : `http://localhost:3000/api/v1`
- Swagger : `http://localhost:3000/api/docs`
- Sante : `http://localhost:3000/api/v1/sante`

## URLs production Render

- API : `https://jokko-dimbali.onrender.com/api/v1`
- Swagger : `https://jokko-dimbali.onrender.com/api/docs`
- Sante : `https://jokko-dimbali.onrender.com/api/v1/sante`

Swagger contient maintenant deux serveurs de test : local et production Render. Le guide dedie se trouve dans `docs/SWAGGER_TESTS.md`.

## Installation

```bash
cd backend
npm install
```

En PowerShell sur Windows, prefere :

```bash
npm.cmd install
```

## Variables d'environnement

Les fichiers de reference existants sont :

- `.env.example`
- `.env.local`

Variables importantes :

- `DATABASE_URL`
- `JWT_ACCESS_SECRET`
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` pour les appels audio/video. Les secrets restent uniquement sur le backend.
- `JWT_REFRESH_SECRET`
- `CORS_ORIGINS`
- `REDIS_ENABLED`
- `REDIS_HOST`
- `REDIS_PORT`
- `REDIS_PASSWORD`
- `PAYMENT_WEBHOOK_SECRET`

Pour un deploiement de **test** dont les paiements restent simules, definir
`PAYMENT_GATEWAY_MODE=mock` et `ALLOW_MOCK_PAYMENTS_IN_PRODUCTION=true` dans
les variables d'environnement du service backend (par exemple sur Render),
puis redeployer. Ce second parametre est obligatoire uniquement si
`NODE_ENV=production`. L'API annonce alors les moyens de paiement comme
simules et autorise la confirmation simulee des reservations, des medicaments
et du materiel. Aucun argent n'est debite ni rembourse par Wave ou Orange
Money dans ce mode. Pour les vrais paiements, remettre
`PAYMENT_GATEWAY_MODE=external`, retirer l'autorisation de simulation et
configurer les identifiants marchands et `PAYMENT_WEBHOOK_SECRET`.

### Reglages du module paiements

Variables optionnelles (valeurs par defaut entre parentheses) :

- `ESCROW_RELEASE_DELAY_HOURS` (`0`) : par defaut les fonds sont liberes
  directement a la fin de la prestation. Avec une valeur positive, la fin de
  prestation ouvre un delai de contestation : le client peut liberer les fonds
  a tout moment pour confirmer, le prestataire seulement une fois ce delai
  ecoule, et sans litige la liberation est automatique a l'issue du delai. Si
  la liberation immediate echoue, la tache de fond la retente.
- `PAYMENTS_MAINTENANCE_ENABLED` (`true`) : active la tache de fond du module
  (expiration des tentatives bloquees, reparation des reservations dont le
  paiement est capture, remboursement des paiements orphelins, liberation des
  fonds echus, purge des cles d'idempotence). Toujours desactivee sous
  `NODE_ENV=test`.
- `PAYMENTS_MAINTENANCE_INTERVAL_MS` (`60000`, minimum `1000`) : periode de la
  tache de fond.

Webhook de paiement (`POST /api/v1/payments/webhook`) : la signature HMAC-SHA256
porte sur `<horodatage>.<corps brut>` et est lue dans les en-tetes
`x-webhook-signature` et `x-webhook-timestamp` (fenetre de 5 minutes). Sans
cle de signature configuree, seul le mode `mock` accepte des appels non signes.

Retraits : montant entier en FCFA, entre 2 000 et 500 000. Hors mode `mock`,
un retrait est refuse tant qu'aucun operateur de versement n'est branche.

Seed : en production, `SEED_ADMIN_PASSWORD` (12 caracteres minimum) est
obligatoire ; seul le compte admin est cree et un compte existant n'est jamais
modifie.

Providers optionnels selon environnement :

- Resend
- Twilio
- FCM
- Wave
- Orange Money
- carte bancaire

## Demarrage en local

### Mode developpement

```bash
npm.cmd run start:dev
```

### Build

```bash
npm.cmd run build
```

### Production locale

```bash
npm.cmd run start:prod
```

## Prisma

Le projet utilise Prisma 7 avec `prisma.config.ts`.

Commandes utiles :

```bash
npm.cmd run prisma:generate
npm.cmd run prisma:migrate:deploy
npm.cmd run prisma:seed
```

Point important : sur certains environnements Windows, `prisma migrate deploy` peut rencontrer un blocage `EPERM` sur le binaire Prisma. Dans ce cas, il faut traiter le point proprement selon l'environnement courant avant de considerer la migration comme appliquee.

## Tests

### Lint

```bash
npm.cmd run lint
```

### Tests unitaires

```bash
npm.cmd run test -- --runInBand
```

### Tests E2E

```bash
npm.cmd run test:e2e -- --runInBand
```

### Suites E2E disponibles

- `admin.e2e-spec.ts`
- `app.e2e-spec.ts`
- `auth.e2e-spec.ts`
- `categories.e2e-spec.ts`
- `disputes.e2e-spec.ts`
- `live-tracking.e2e-spec.ts`
- `messaging.e2e-spec.ts`
- `negotiations.e2e-spec.ts`
- `notifications.e2e-spec.ts`
- `payments.e2e-spec.ts`
- `professionals.e2e-spec.ts`
- `reservations.e2e-spec.ts`
- `search.e2e-spec.ts`
- `users.e2e-spec.ts`

## Docker

Le projet fournit :

- `Dockerfile`
- `docker-compose.dev.yml`
- `docker-compose.prod.yml`
- `docker-compose.yml`

Commandes utiles :

```bash
npm run docker:dev
npm run docker:dev:down
npm run docker:dev:logs
npm run docker:up
npm run docker:up:d
npm run docker:down
npm run docker:logs
npm run docker:build
```

L'entrypoint Docker applique automatiquement :

```bash
prisma migrate deploy
```

sauf si `PRISMA_SKIP_MIGRATIONS=true`.

Sur Render avec Neon, il suffit de definir `DATABASE_URL`. L'entrypoint Docker et
`prisma.config.ts` detectent automatiquement le pooler Neon et derivent l'URL
directe pour les migrations. Si `DATABASE_URL` contient `-pooler.`, l'entrypoint
affiche un avertissement puis extrait l'URL directe avant d'executer
`prisma migrate deploy`. Les URLs sans SSL strict sont normalisees avec
`sslmode=verify-full` automatiquement.

## Temps reel

Trois modules temps reel existent deja :

- `messaging`
- `live-tracking`
- `calls`

Gateways exposes :

- `src/messaging/presentation/gateways/messaging.gateway.ts`
- `src/live-tracking/presentation/gateways/live-tracking.gateway.ts`
- `src/calls/presentation/calls.gateway.ts`

Swagger documente les endpoints HTTP, mais les evenements Socket.IO doivent etre verifies avec les tests E2E et un client temps reel.

### Catalogue public (`/public-catalog`)

Le socket est ouvert aux visiteurs anonymes, mais ils ne recoivent que la
presence des professionnels verifies et actifs. Pour recevoir le reste (autres
comptes, adresses et positions), le client envoie le JWT d'acces dans
`auth: { token }` a la connexion, et se reconnecte quand il se connecte ou se
deconnecte. Un jeton invalide est traite comme un visiteur anonyme.

## Notifications push et appareils

Un compte peut avoir jusqu'a 10 appareils (table `device_tokens`, migration
`20261215120000_device_tokens`, qui reprend l'ancien `users.fcm_token`).

- `POST /notifications/device-token` : `{ fcmToken, platform? }` avec `platform`
  parmi `ANDROID`, `IOS`, `WEB`. Un jeton deja connu passe au compte connecte
  (telephone partage). Au-dela de 10 jetons, les plus anciens sont supprimes.
- `DELETE /notifications/device-token` : `{ fcmToken }`. L'application doit
  l'appeler **avant la deconnexion**, sinon le telephone continue de recevoir
  les notifications du compte precedent.
- Une notification est envoyee a tous les appareils du compte. Les jetons que
  FCM declare invalides (appli desinstallee, jeton renouvele) sont oublies
  automatiquement ; une erreur passagere (timeout, quota) les conserve.
- Les jetons sont supprimes quand le compte est bloque ou anonymise.

## Donnees personnelles

- Profil medical (`PUT /users/me/medical-profile`) : mise a jour partielle. Un
  champ absent est conserve, `null` ou `[]` l'efface. Les listes
  (`allergies`, `conditions`) sont limitees a 30 elements ; au-dela, la requete
  est refusee au lieu d'etre tronquee.
- A l'anonymisation d'un compte, la fiche medicale, les jetons d'appareil et
  les pieces d'identite KYC sont supprimes.
- Les pieces KYC doivent etre des fichiers envoyes via l'API (dossier
  `jokko/professionals` de Cloudinary) ; toute autre URL est refusee.
- `DELETE /users/me` (anonymisation) est refusee (`409
USERS_ACCOUNT_DELETION_BLOCKED`) tant qu'une reservation n'est pas reglee
  (confirmee, payee en sequestre, en cours ou en litige, comme client ou comme
  prestataire), qu'un solde reste a retirer ou qu'un retrait est en attente.
  Un compte administrateur ne peut pas etre anonymise depuis l'application.

## Sessions et comptes bloques

- Le changement de mot de passe (`PATCH /users/me/password`) revoque toutes les
  sessions de rafraichissement du compte, dans la meme transaction. Les
  appareils doivent se reconnecter ; un jeton d'acces deja emis reste valable
  jusqu'a son expiration (`JWT_ACCESS_TTL`, 15 minutes par defaut).
- Un jeton d'acces valide ne suffit plus : `JwtAuthGuard` verifie que le compte
  est toujours actif (`AUTH_ACCOUNT_INACTIVE`, 403). Le resultat est mis en
  cache 10 secondes par instance et vide des qu'un blocage ou une
  anonymisation est applique sur cette instance. Avec plusieurs instances, un
  blocage est effectif partout en 10 secondes au plus.
- Les passerelles Socket.IO de suivi, negociations, reservations et messagerie
  refusent la connexion d'un compte bloque et coupent ses sockets ouverts au
  moment du blocage. Les appels (`/calls`) coupent aussi les sockets ouverts.
- Un administrateur ne peut bloquer ni son propre compte
  (`USERS_ADMIN_CANNOT_BLOCK_SELF`) ni celui d'un autre administrateur
  (`USERS_ADMIN_CANNOT_BLOCK_ADMIN`).
- Limites de debit par route : utiliser `@StrictRateLimit(limite, ttlMs)`
  ([strict-rate-limit.ts](src/core/http/strict-rate-limit.ts)). Les limiteurs
  globaux s'appellent `short`, `medium` et `long` ; l'ancien
  `@Throttle({ default })` ciblait un limiteur inexistant et n'avait aucun
  effet. Routes protegees aujourd'hui : envoi d'OTP (5/min), verification
  d'OTP (10/min) et changement de mot de passe (5/min).

## Documentation du projet

Les documents structurants du backend sont dans `backend/docs/`.

Principaux fichiers :

- `ARCHITECTURE_PROFESSIONNELLE.md`
- `APPELS_LIVEKIT_WEBRTC.md`
- `STANDARDS_MODULES_BACKEND.md`
- `TABLEAU_MESSAGES_HTTP.md`
- `POSTMAN_TESTS.md`
- `SWAGGER_TESTS.md`
- `docker-README.md`
- `cahier_des_charges_jokko.md`

## Standards du projet

Le backend impose :

- messages centralises
- DTOs valides et documentes
- faible couplage inter-modules
- architecture modulaire
- separation claire des couches
- Swagger coherent avec le runtime
- tests des flux critiques

## Surface fonctionnelle actuelle

Le backend couvre deja les flux principaux suivants :

- auth -> profil -> professionnel
- recherche -> reservation
- negotiation -> reservation
- reservation -> discussion
- reservation -> paiement -> notification
- reservation -> suivi prestataire
- reservation -> avis
- reservation/paiement -> litige -> administration

## Ce qui reste a faire cote backend

Le coeur metier principal est en place. Les prochaines briques backend naturelles sont :

- upload media reel
- documents / factures
- parrainage

## Diagnostic des connexions PostgreSQL

Le backend execute `SELECT 1` avant d'accepter les requetes HTTP. Si PostgreSQL
est inaccessible, le demarrage echoue avec `Connexion PostgreSQL impossible au
demarrage` et conserve l'erreur d'origine comme cause. Il faut retablir la
connexion puis redemarrer le backend.

Une erreur `AuditLoggerMiddleware` contenant `Connection terminated due to
connection timeout` indique un delai de connexion depasse. Verifier la
disponibilite de la base, le reseau et `DATABASE_URL`. Le message Prisma
`Invalid ... invocation` ne suffit pas a conclure que la requete est incorrecte.
Une panne survenant apres le demarrage reste possible : la verification initiale
ne garantit pas les ecritures d'audit suivantes.

La configuration charge `.env` avant `.env.local` (avec les variantes sous
`backend/` depuis la racine) ; une variable deja definie dans le processus est
prioritaire. Verifier le fichier effectivement utilise avant de modifier l'URL.

## Contribution

Avant toute modification importante :

1. verifier le module cible et ses dependances
2. respecter les standards de `docs/STANDARDS_MODULES_BACKEND.md`
3. maintenir Swagger et la documentation si une convention change
4. relancer au minimum `build`, `lint` et les tests critiques du perimetre

## Resume

Ce backend n'est plus un squelette NestJS de depart. C'est deja une base metier riche, modulaire et exploitable pour une vraie application mobile de marketplace de services.
