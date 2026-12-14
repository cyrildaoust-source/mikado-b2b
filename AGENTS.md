# Shopify app development

This app is scaffolded from a Shopify app template. See the README for framework-specific details.

Use the [Shopify AI Toolkit](https://shopify.dev/docs/apps/build/ai-toolkit) for all Shopify API and platform work. If missing, install it in the agent host per that page (or `npx skills add Shopify/shopify-ai-toolkit --list` for skill-compatible hosts) — do not add tooling to this repo.

## Composants : shadcn/ui et Radix

Les composants d'interface sont ceux de shadcn/ui, en natif (`app/components/ui/`, `components.json`), sur Tailwind v4, Radix (`radix-ui`), cmdk (⌘K), Sonner (toasts) et react-resizable-panels (décision de Cyril, 14/12/2026 : « garde le padding en shadcn », « tailwind et radix et whatever need pour le shadcn full natif »). Ajouter un composant : `npx shadcn@latest add <nom>`, puis corriger l'import de `cn` (`~/lib/utils`), remplacer `z-50` par `z-(--z-calque)`, traduire « Close » (`useT`) et passer par `React.forwardRef` un composant qui reçoit `ref` (React 18). Ne pas réécrire à la main un menu, une fenêtre, un toast, une infobulle, un accordéon, une palette de commandes ou des panneaux redimensionnables : prendre le composant ui.

- Dessin shadcn tel quel (hauteurs, marges, rayons, tailles) ; seules les couleurs et la police viennent de l'outil, par le thème de `app/styles/shadcn.css` : règles de /mark (`--bouton-*`) quand elles existent, jetons de la charte sinon. Classes Tailwind admises dans le code ; une couleur s'écrit par un nom du thème (`bg-primary`, `text-muted-foreground`), jamais en dur.
- Boutons, champs et zones de texte simples : `Button`, `Input`, `Textarea` (`tests/shadcn.test.ts` ; `npx tsx scripts/shadcn-codemod.ts` convertit). Variantes : `default` (action principale), `outline`, `secondary`, `ghost`, `link`, `destructive` ; tailles `sm`, `lg`, `icon`.
- Fenêtres : `Modal` (`app/components/quote/Modal.tsx`, sur `Dialog`) ou `Dialog` / `AlertDialog`. Toasts : `import { toast } from "sonner"`, action `{ label, onClick }` pour « Annuler ».
- `app/styles/racine.css` range les feuilles de l'outil dans la couche `mikado`, sous Tailwind ; une remise à zéro limitée aux éléments `[data-slot]` écarte les règles d'éléments de l'outil (button, input…) des composants ui. Une nouvelle feuille de l'outil s'ajoute à `ensemble.css`. Une classe de l'outil ne porte pas le nom d'une classe Tailwind (`tests/shadcn.test.ts`).
