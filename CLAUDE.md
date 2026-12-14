# CLAUDE.md — mikado-b2b (Mikado Pro)

Outil pro de Mikado Deco pour les architectes, en ligne sur `pro.mikadodeco.be` :
catalogue visuel, devis, mood board, échantillons, parrainage, accès. Le même code
tourne aussi comme app intégrée à l'admin Shopify quand `APP_MODE` n'est pas posé.

Le comportement voulu, avec les décisions datées de Cyril, est dans
`docs/outil-pro.md`. Une règle qu'un script peut vérifier se vérifie par un test ou
un contrôle, pas par une phrase dans un document.

## Pile

React Router, SDK Shopify officiel, Prisma sur PostgreSQL (Neon via Vercel), PDF par
`@sparticuz/chromium` sur Vercel et le Chromium de Playwright ailleurs, e-mails par
Resend. Node 22.

## Commandes

```sh
npm ci
npm run dev:local            # démo locale, catalogue fictif, Postgres local (.env)
npm test                     # tests unitaires
TEST_DATABASE_URL=postgresql://… npm run test:integration
npm run typecheck
npm run controle:visuel:complet   # contrôle visuel, huit largeurs, noms longs
```

`APP_DEMO_CATALOGUE=reel` sert 34 fiches relevées sur la boutique au lieu des huit
fictives. `APP_DEMO_AS=<adresse>` montre l'outil avec ce compte.

## Contrôles qui bloquent une PR

`.github/workflows/controle-visuel.yml` lance sur chaque PR `npm test`, les tests
d'intégration et le contrôle visuel complet. Une PR qui laisse un défaut est en échec.
Toute PR qui touche une feuille de style ou un écran joint le rapport du contrôle
visuel à sa description.

- `tests/css-collisions.test.ts` refuse une classe de mise en page posée par deux
  écrans ; les partages admis sont dans `tests/css-collisions.baseline.json`.
- `tests/contrast.test.ts` fige les contrastes des jetons de couleur.
- `tests/mouvement.test.ts` vérifie que chaque animation s'arrête avec « réduire les
  animations ».

## Mise en ligne

- Vercel, offre Pro, fonctions à Francfort (`vercel.json`). Le build
  (`scripts/vercel-build.sh`) construit puis applique les migrations, seulement si
  `VERCEL_ENV` est posé. Une préversion ne migre jamais et reçoit la base de
  production ; les branches `claude/**` et `codex/**` ne sont pas déployées.
- Variables d'environnement : `.env.production.example`.
- Sauvegarde et restauration de la base : `scripts/backup-pg.mjs` (usage en tête du
  fichier). La restauration refuse une base qui a déjà des tables.
- Tâche quotidienne Vercel : `/internal/decisions` (rappels, reprise des e-mails,
  purge, moteur PDF). `/internal/etat` répond 503 si une tâche n'a pas réussi depuis
  26 h ; aucune surveillance externe n'y est encore branchée.
- La facturation Odoo (`scripts/billing-worker.mjs`, pont Python) ne tourne pas sur
  Vercel : elle est désactivée.

## Ne jamais

- Afficher un prix d'achat ou une marge à un architecte.
- Mettre un secret, une base ou une archive de sauvegarde dans Git.
