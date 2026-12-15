---
name: verify-mikado-pro
description: "Vérifier Mikado Pro (mikado-b2b) comme une architecte ou Mikado Deco s'en servent : tests, typecheck, oxlint et design system, contrôle visuel et vitesse, puis lancement local sur une base Postgres jetable, connexion architecte ou admin, parcours Playwright et preuves (captures, arbre ARIA, base). À prendre avant de dire qu'un changement de l'outil pro marche."
---

# Vérifier Mikado Pro

Mikado Pro est l'outil des architectes de Mikado Deco (catalogue, devis, page client,
mood board, accès). Ce dépôt le sert de deux façons : application autonome
(`APP_MODE=standalone`, `pro.mikadodeco.be`) et app intégrée à l'admin Shopify. On
vérifie la première, en démo locale : base Postgres jetable, catalogue de démonstration,
aucun appel à Shopify, aucun e-mail envoyé.

Tout ce qui suit a tourné le 14/12/2026 sur Linux (Node 22, Postgres 16 local).
Les chemins sont relatifs à la racine du dépôt. `S=.claude/skills/verify-mikado-pro/scripts`.

## 1. Contrôles sans serveur

Dans cet ordre ; chacun s'arrête au premier échec. Temps mesurés le 14/12/2026.

```sh
npm ci                     # postinstall : prisma generate
npm test                   # 434 tests unitaires, ~12 s
npm run typecheck          # react-router typegen + tsc, ~18 s
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/mikado_test \
  npm run test:integration # 161 tests, ~75 s, schéma jetable supprimé à la fin
npm run build              # react-router build, ~10 s
```

- `test:integration` crée un schéma `test_xxxx` dans `TEST_DATABASE_URL` et le supprime.
  La base `mikado_test` doit exister (`createdb mikado_test`). `decision.test.ts` lit
  un PDF avec `pdftotext` (paquet `poppler-utils`).
- Un test ciblé : `node --import tsx --test tests/pricing.test.ts`.
- Lint et design system arrivent avec la PR 238. Lance-les si `package.json` les a :
  `npm run lint:ox` (oxlint `--deny-warnings` sur `app scripts tests`) et
  `npm run design:controle` (aucune valeur de design en dur : couleurs, longueurs,
  durées passent par `var(--jeton)` de `app/design/jetons.json`). `npm run design:corriger`
  propose les remplacements ; relis-les avant de commiter.
- Vitesse, avec la PR 239 : `npm run vitesse` (Lighthouse et temps serveur de chaque
  page, plafonds `scripts/vitesse-budgets.json`) et `npm run build && npm run poids:js`.
  `npm run vitesse` lance ses propres serveurs sur 3000 et 3001 : arrête d'abord ceux
  du banc s'ils occupent ces ports (ils ne le font pas par défaut).
- Contrôle visuel de la CI (`.github/workflows/controle-visuel.yml`) :
  `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/mikado_controle npm run controle:visuel:complet`.
  Huit largeurs, toutes les pages, rapport `controle-visuel.txt`. Il prend les ports 3000
  et 3001 et laisse ses serveurs tourner jusqu'à sa fin. Une PR qui touche un écran
  ou une feuille de style joint ce rapport.

## 2. Lancer (`verif.sh lancer`)

Prérequis : les binaires Postgres (sur Mac, `brew install postgresql@16` ou Postgres.app ;
le PATH n'a pas besoin de les connaître) et le Chromium de Playwright
(`npx playwright install chromium`). `lancer` vérifie les deux et dit quoi installer.

Postgres : le banc crée **son propre serveur jetable** (`initdb` dans
`/tmp/mikado-verif/<run>/pg`, port 54329, aucun mot de passe), qu'`arreter` éteint et
efface. Le Postgres de la machine n'est ni lu ni touché. Deux exceptions :
- `VERIF_PG=postgresql://<utilisateur>:<mot de passe>@127.0.0.1:5432` force un serveur
  existant ; le banc y crée puis supprime la base `mikado_verif_<run>` ;
- en root (conteneur cloud), `initdb` refuse de tourner : le banc prend
  `postgres:postgres@127.0.0.1:5432`. Dans un conteneur Ubuntu : `sudo service postgresql start`
  puis, une fois, `sudo -u postgres psql -c "alter user postgres password 'postgres'"`.

```sh
$S/verif.sh lancer                 # ~15 s après npm ci
```

Il crée la base `mikado_verif_<run>` (effacée puis recréée), applique les migrations,
remplit les données aux noms longs (`scripts/demo-donnees-longues.ts` : architecte
`demo-long@local`, son bureau, devis 1 à 3), construit, puis démarre deux serveurs
`react-router-serve` :

| Vue | Adresse | Qui est connecté |
|---|---|---|
| Architecte | `http://localhost:3201` | `demo-long@local` (`APP_DEMO_AS`), rôle architect, `APP_MODE=standalone` |
| Mikado Deco | `http://localhost:3200` | utilisateur de démo `demo@local`, rôle admin |

Prêt veut dire : `/health` répond `{"status":"ok"}` (la base répond) et `/app` répond 200
sur les deux ports. Le script attend jusqu'à 90 s et affiche la fin du journal sinon.

Variables : `VERIF_RUN` (nom, défaut `verif`), `VERIF_PORT_ARCHI`, `VERIF_PORT_ADMIN`,
`VERIF_PORT_PG`, `VERIF_PG`, `VERIF_PREUVES`. `--sans-build` garde `build/` s'il existe ; ne l'utilise
que si tu n'as rien changé dans `app/` depuis la dernière construction.

**Isolation.** Deux bancs peuvent tourner côte à côte avec un autre `VERIF_RUN` et
d'autres ports, mais ils partagent `build/` dans le même checkout : un second
`lancer` reconstruit sous les pieds du premier. Pour deux versions du code, prends deux
worktrees. Ne pilote jamais un serveur que tu n'as pas lancé (celui de Cyril sur 3000 avec
`npm run dev:local`, ou celui du contrôle visuel) : `docteur` le refuse.

Pour itérer vite sur un écran sans reconstruire : `npm run dev:local` (Vite, port 3000,
utilisateur admin de démo, base de `.env`). Pas pour une preuve : c'est le banc qui
reproduit la CI.

## 3. Docteur (`verif.sh docteur`)

Lecture seule. À lancer avant chaque parcours et dès que quelque chose cloche.

```
OK archi : pid 1508, http://localhost:3201, base mikado_verif_mac (Postgres du banc, port 54329)
OK admin : pid 1509, http://localhost:3200, base mikado_verif_mac (Postgres du banc, port 54329)
OK architecte : l'outil est vu par demo-long@local
OK construction : a51576f e69de29bb2d1 (commit, empreinte des modifications)
```

Il vérifie que les serveurs sont ceux de `verif.sh` (pid enregistré, port tenu par ce
pid), que la base répond, que la vue architecte montre bien le compte `demo-long@local`,
et que le code n'a pas changé depuis la construction (commit et empreinte de
`app/` et `prisma/`). Un `KO construction` veut dire : `verif.sh arreter && verif.sh lancer`.

## 4. Piloter

Playwright, rôles ARIA et noms accessibles français (`getByRole("button", { name: "Préparer le PDF" })`),
jamais de coordonnées. Les noms exacts sont dans `features/`. Pour tes scripts :

```sh
eval "$($S/verif.sh env)"   # VERIF_ARCHI, VERIF_ADMIN, VERIF_PREUVES, DATABASE_URL
```

- Une page : `node $S/capture.mjs "$VERIF_ARCHI/app/devis" devis-liste [--format tel] [--clic ".pro-nav-toggle"]`.
  Écrit `<nom>.png`, `<nom>.aria.txt` (arbre ARIA de `<main>`) et `<nom>.json` (statut,
  adresse finale, erreurs JS). Code 1 si la page est en erreur, redirigée ou lève une
  erreur JS. Formats : `ordi` 1440, `ipad` 820, `tel` iPhone 13, `tel-320`. `--nette`
  passe en deviceScaleFactor 2 pour une capture que Cyril regardera.
- Un parcours : `node $S/parcours/catalogue-ajout.mjs` est le modèle. Il agit comme une
  architecte (recherche, bouton Ajouter, fenêtre de finition), capture chaque étape,
  puis relit le résultat ailleurs : page du devis et ligne en base. Copie-le pour un
  autre parcours ; garde la seconde lecture.
- Lire l'arbre ARIA avant d'écrire un sélecteur :
  `node $S/capture.mjs "$VERIF_ARCHI/app/quotes/3" q3 && sed -n 1,80p "$VERIF_PREUVES/q3.aria.txt"`.
- Une écriture (POST) en démo exige l'en-tête `Origin` du même hôte : passe par le
  navigateur, pas par `curl`, sinon « Origine refusée » (403).
- La base : `psql "$DATABASE_URL"`. Tables utiles : `"Quote"` (état du devis en JSON dans
  `state`, `status`), `"User"`, `"FirmProfile"`, `"MailOutbox"`.

### Connexion réelle (mot de passe)

Le banc démo ne passe pas par `/connexion`. Pour vérifier la connexion elle-même,
la page d'invitation ou le mot de passe oublié, lance un troisième serveur **sans démo**
sur la même base (voir `features/connexion.md`) : `/connexion`, `/invitation/…` et `/app`
y marchent ; le catalogue et tout ce qui lit Shopify y échouent, faute de boutique.

## 5. Preuves

Dans `$VERIF_PREUVES` (défaut `/tmp/mikado-preuves/<run>`), jamais effacé par `arreter`.

- Montre l'action et l'état qui en résulte : capture avant, capture après, puis une
  seconde lecture (autre page, rechargement, ou `psql`). Un message « Enregistré » seul
  ne prouve rien.
- Vérifie les effets de bord : ligne en base, PDF conservé, lien créé. Un e-mail ne part
  jamais en local (pas de `RESEND_API_KEY`) : le journal du serveur
  (`/tmp/mikado-verif/<run>/archi.log`) écrit `[mail] non envoyé (Resend non configuré)`
  avec le sujet ; c'est la preuve qu'il aurait été envoyé.
- Passe par le chemin de l'utilisateur, pas par un `fetch` sur une action ni par une
  écriture en base pour préparer un état qu'un écran sait préparer.
- Pour Cyril : copie les captures utiles dans `/mnt/project-files/<sujet>-<jj-mm>/` et
  joins-les à ta réponse ; une PR qui touche un écran les met dans sa description.
- Dis ce qui n'a pas été vérifié et pourquoi (précondition absente, Shopify requis).

## 6. Arrêter (`verif.sh arreter`)

```sh
$S/verif.sh arreter
```

Tue les deux pid enregistrés (jamais par nom de processus), arrête le Postgres du banc
(ou supprime la base `mikado_verif_<run>` sur un serveur existant), efface
`/tmp/mikado-verif/<run>`, garde `$VERIF_PREUVES` et en donne le
nombre de fichiers. À lancer aussi après un essai raté, avant de relancer. Un serveur
supplémentaire que tu as lancé toi-même (connexion réelle) s'arrête par son propre pid.

## Où cette skill a été prouvée

Dans un conteneur Linux du cloud (Ubuntu 24.04, Node 22.23, Postgres 16, Chromium de
Playwright préinstallé), séquence `lancer`, `docteur`, `parcours/catalogue-ajout.mjs`,
`arreter`, avec les preuves relues après l'arrêt :
- 14/12/2026, en root, sur le Postgres du système ;
- 15/12/2026, en utilisateur ordinaire, Postgres du système **arrêté**, `initdb` hors du
  PATH : le banc a trouvé les binaires, créé, utilisé puis effacé son propre serveur.
  C'est la situation du Mac.

Les fiches `devis-pdf-lien.md`, `connexion.md` et `admin-suivi.md` ont été suivies pas à
pas le 14/12/2026. Ce qui reste propre au Mac et n'a pas tourné ici : les chemins Homebrew
et Postgres.app de `pg_bin`, et `npx playwright install chromium`.

## Carte des fonctions

`features/README.md` liste les parcours et leurs préconditions. Avant de dire qu'une
fonction marche, suis sa fiche, sur chaque entrée qu'elle liste. Quand un écran
change, mets la fiche à jour dans la même PR (voir `/maintain-verification-skill` si la
skill pstack est installée).
