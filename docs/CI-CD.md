# CI/CD de Jokko Dimbali

## Flux

- Chaque push sur `dev` ou `main` et chaque pull request vers ces branches lance les contrôles backend et frontend.
- Le backend est linté et formaté, compilé, testé avec une base PostgreSQL 16 et PostGIS temporaire, migré, puis assemblé dans l’image Docker de production.
- Le frontend passe le contrôle qualité, ses tests unitaires et un build Angular de production.
- Un push sur `main` déploie l’API après le succès des deux jobs CI, puis le frontend seulement si Render termine correctement et que l’API ainsi que PostgreSQL sont sains. Les pull requests et la branche `dev` ne déploient jamais en production.
- Le déploiement Render cible le SHA exact contrôlé par la CI, attend la fin du déploiement et vérifie l’état de l’API ainsi que la connexion PostgreSQL.
- Le déploiement Vercel utilise les paramètres de production du projet et publie un artefact construit avec la CLI Vercel épinglée à la version `69.2.0`.

## Configuration GitHub requise

Dans **Settings → Environments**, créer un environnement `production`. Y ajouter les éléments suivants :

| Type     | Nom                 | Valeur                                                   |
| -------- | ------------------- | -------------------------------------------------------- |
| Secret   | `RENDER_API_KEY`    | Clé API Render limitée à l’autorisation **Deploys: Run** |
| Variable | `RENDER_SERVICE_ID` | Identifiant du service Render `jokko-backend`            |
| Secret   | `VERCEL_TOKEN`      | Jeton Vercel autorisé à déployer le projet               |
| Variable | `VERCEL_ORG_ID`     | Identifiant de l’équipe ou du compte Vercel propriétaire |
| Variable | `VERCEL_PROJECT_ID` | Identifiant du projet Vercel du frontend                 |

Protéger l’environnement `production` avec les règles de revue souhaitées pour l’équipe. Aucun identifiant ou secret de production n’est nécessaire pour exécuter les contrôles des pull requests.

Dans **Settings → Rules → Rulesets**, protéger `main` et exiger les contrôles `Backend quality, tests, and Docker build` et `Frontend quality, tests, and production build` avant la fusion. Exiger une pull request et désactiver les contournements non nécessaires.

Dans Render, synchroniser `render.yaml` et vérifier que le service utilise `autoDeployTrigger: off`. La GitHub Action déclenche alors un seul déploiement après les contrôles et suit son résultat avec l’API Render.

Dans Vercel, désactiver les déploiements automatiques Git en production pour le projet relié à ce dépôt. La GitHub Action publie la production après succès de la CI. Conserver les variables de build et les secrets applicatifs dans les réglages Vercel.

## Utilisation

Les pull requests vers `dev` et `main` lancent les contrôles CI. La fusion vers `main` déclenche le déploiement de production. Un lancement manuel du workflow est possible depuis `main` dans l’onglet **Actions**.

Les tests navigateur Playwright ne sont pas inclus dans le contrôle bloquant : plusieurs scénarios actuels utilisent des comptes et des données partagés de l’API distante. Les tests unitaires Angular, le build de production et les tests API backend avec PostgreSQL isolé sont exécutés par la CI.
