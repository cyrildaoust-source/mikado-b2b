# Shopify app development

This app is scaffolded from a Shopify app template. See the README for framework-specific details.

Use the [Shopify AI Toolkit](https://shopify.dev/docs/apps/build/ai-toolkit) for all Shopify API and platform work. If missing, install it in the agent host per that page (or `npx skills add Shopify/shopify-ai-toolkit --list` for skill-compatible hosts) — do not add tooling to this repo.

## Composants : shadcn/ui et Radix

Les composants d'interface viennent de shadcn/ui (`app/components/ui/`, `components.json`), sur les primitives Radix (`radix-ui`), cmdk (⌘K), Sonner (toasts) et react-resizable-panels. Ajouter un composant : `npx shadcn@latest add <nom>`, puis remplacer `z-50` par `z-(--z-calque)` et les couleurs par les jetons du thème (`bg-primary`, `text-muted-foreground`…). Ne pas réécrire à la main un menu, une fenêtre, un toast, une infobulle, un accordéon, une palette de commandes ou des panneaux redimensionnables : prendre le composant ui.

- Boutons, champs, zones de texte : `Button`, `Input`, `Textarea`, jamais `<button>`, `<input>`, `<textarea>` (`tests/shadcn.test.ts` le vérifie ; `npx tsx scripts/shadcn-codemod.ts` convertit). Les variantes posent les classes de la charte : `variant="primary"`, `"destructive"`, `"link"`, `size="sm"`, `"icon"`.
- Fenêtres : `Modal` (`app/components/quote/Modal.tsx`) ou `Dialog` / `AlertDialog`, rendus dans un `<dialog open>` pour garder la charte. Toasts : `import { toast } from "sonner"`, action `{ label, onClick }` pour « Annuler ».
- Tailwind v4 sans preflight. `app/styles/racine.css` range les feuilles de l'outil dans la couche `mikado`, sous les classes Tailwind ; le thème shadcn est lu depuis les jetons dans `app/styles/shadcn.css`. Une nouvelle feuille de l'outil s'ajoute à `ensemble.css`. Une classe de l'outil ne porte pas le nom d'une classe Tailwind (`tests/shadcn.test.ts`).
- React 18 : un composant ui qui reçoit `ref` passe par `React.forwardRef`.
