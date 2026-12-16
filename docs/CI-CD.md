# CI/CD de Jokko Dimbali

## Flux

- Chaque push sur `dev` ou `main` et chaque pull request vers ces branches lance les contrôles backend et frontend.
- Le backend est linté et formaté, compilé, testé avec une base PostgreSQL 16 et PostGIS temporaire, migré, puis assemblé dans l’image Docker de production.
- Le frontend passe le contrôle qualité, ses tests unitaires et un build Angular de production.
- Le déploiement ne passe pas par GitHub Actions : Render (API) et Vercel (frontend) suivent eux-mêmes la branche `main`. Aucune clé de déploiement n'est à enregistrer dans GitHub.

## Déploiement

- Render : `render.yaml` demande `autoDeployTrigger: checksPass`, pour ne déployer qu'après la réussite de la CI. Vérifier ce réglage dans **Settings → Auto-Deploy → After CI Checks Pass** du service.
- Vercel : la production est déployée à chaque push sur `main`, sans attendre la CI. Les variables de build et les secrets applicatifs restent dans les réglages Vercel.
- Dans GitHub, **Settings → Rules → Rulesets** permet d'exiger les contrôles `Backend quality, tests, and Docker build` et `Frontend quality, tests, and production build` avant toute fusion vers `main`.

## Utilisation

Pousser d'abord sur `dev` et attendre que la CI soit verte, puis fusionner vers `main`, qui déclenche la mise en production.

Les tests navigateur Playwright ne sont pas inclus dans le contrôle bloquant : plusieurs scénarios actuels utilisent des comptes et des données partagés de l’API distante. Les tests unitaires Angular, le build de production et les tests API backend avec PostgreSQL isolé sont exécutés par la CI.
