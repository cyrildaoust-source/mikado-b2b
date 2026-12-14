# Shopify app development

This app is scaffolded from a Shopify app template. See the README for framework-specific details.

Use the [Shopify AI Toolkit](https://shopify.dev/docs/apps/build/ai-toolkit) for all Shopify API and platform work. If missing, install it in the agent host per that page (or `npx skills add Shopify/shopify-ai-toolkit --list` for skill-compatible hosts) — do not add tooling to this repo.

## Design system

Toute valeur de design (couleur, espacement, taille, rayon, ombre, police, graisse, durée, z-index…) s'écrit `var(--jeton)` dans le CSS, ou `jeton("--…")` dans le code, depuis `app/design/jetons.json`, la source unique (page /mark). Pas de police mono, pas de surtitre, pas de titre en deux couleurs, pas de classe qui n'existe dans aucune feuille. `npm run design:controle` refuse la moindre violation, sur chaque PR (`.github/workflows/design-system.yml`) ; `npm run design:corriger` réécrit les valeurs CSS en jetons. Lint : `npm run lint:ox` (oxlint).

shadcn (Tailwind, Radix) : `app/components/ui/**` est livré tel quel par shadcn. Les classes Tailwind sont admises dans `className` partout, avec les seules couleurs du thème (`bg-primary`, `text-muted-foreground`, `border-input`…) et le voile `bg-black/50` ; une couleur arbitraire (`bg-[#…]`) ou de palette brute (`bg-blue-500`, `text-white`) est refusée. Une longueur arbitraire (`w-[2rem]`) hors de `ui/` reste une valeur en dur. Le texte s'arrête à `--mesure` (60 signes) ; le contrôle visuel refuse une ligne plus longue (« ligne-longue »).
