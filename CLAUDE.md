# CLAUDE.md — mikado-b2b (Mikado Pro)

Outil pro de Mikado Deco pour les architectes, en ligne sur `pro.mikadodeco.be` :
catalogue visuel, devis, mood board, échantillons, parrainage, accès. Le même code
tourne aussi comme app intégrée à l'admin Shopify quand `APP_MODE` n'est pas posé.

Une règle qu'un script peut vérifier se vérifie par un test ou un contrôle, pas par une
phrase dans un document. Les tests (`tests/`) décrivent le comportement voulu.

## Pile

React Router, SDK Shopify officiel, Prisma sur PostgreSQL (Neon via Vercel), PDF par
`@sparticuz/chromium` sur Vercel et le Chromium de Playwright ailleurs, e-mails par
Resend. Node 22.

## Composants : shadcn/ui et Radix

Les composants d'interface sont ceux de shadcn/ui, en natif (`app/components/ui/`, `components.json`), sur Tailwind v4, Radix (`radix-ui`), cmdk (⌘K), Sonner (toasts) et react-resizable-panels (décision de Cyril, 14/12/2026 : « garde le padding en shadcn », « tailwind et radix et whatever need pour le shadcn full natif »). Ajouter un composant : `npx shadcn@latest add <nom>`, puis corriger l'import de `cn` (`~/lib/utils`), remplacer `z-50` par `z-(--z-calque)`, traduire « Close » (`useT`) et passer par `React.forwardRef` un composant qui reçoit `ref` (React 18). Ne pas réécrire à la main un menu, une fenêtre, un toast, une infobulle, un accordéon, une palette de commandes ou des panneaux redimensionnables : prendre le composant ui.

- Dessin shadcn tel quel (hauteurs, marges, rayons, tailles) ; seules les couleurs et la police viennent de l'outil, par le thème de `app/styles/shadcn.css` : règles de /mark (`--bouton-*`) quand elles existent, jetons de la charte sinon. Classes Tailwind admises dans le code ; une couleur s'écrit par un nom du thème (`bg-primary`, `text-muted-foreground`), jamais en dur.
- Boutons, champs et zones de texte simples : `Button`, `Input`, `Textarea` (`tests/shadcn.test.ts` ; `npx tsx scripts/shadcn-codemod.ts` convertit). Variantes : `default` (action principale), `outline`, `secondary`, `ghost`, `link`, `destructive` ; tailles `sm`, `lg`, `icon`.
- Fenêtres : `Modal` (`app/components/quote/Modal.tsx`, sur `Dialog`) ou `Dialog` / `AlertDialog`. Toasts : `import { toast } from "sonner"`, action `{ label, onClick }` pour « Annuler ».
- `app/styles/racine.css` range les feuilles de l'outil dans la couche `mikado`, sous Tailwind ; une remise à zéro limitée aux éléments `[data-slot]` écarte les règles d'éléments de l'outil (button, input…) des composants ui. Une nouvelle feuille de l'outil s'ajoute à `ensemble.css`. Une classe de l'outil ne porte pas le nom d'une classe Tailwind (`tests/shadcn.test.ts`).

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
