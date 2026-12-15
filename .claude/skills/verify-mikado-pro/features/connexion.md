# Connexion et invitation

Une architecte reçoit une invitation, choisit son mot de passe, puis se connecte par
`/connexion`. Le banc démo saute cette étape ; elle se vérifie sur un serveur sans démo.

## Sub-features

- `cx-invitation` : `/invitation/<jeton>` accueille la personne par son nom et fixe le mot de passe.
- `cx-connexion` : `/connexion` ouvre `/app` avec e-mail et mot de passe justes.
- `cx-refus` : un mauvais mot de passe reste sur `/connexion` avec un `alert`.
- `cx-garde` : `/app` sans session renvoie à `/connexion?suite=%2Fapp`.

## How to get to it (user POV)

- Lien d'invitation reçu par e-mail (créé par Mikado Deco dans « Accès », ou `npm run user:invite`).
- `pro.mikadodeco.be/connexion`, ou toute page de `/app` sans être connecté.

## Driving it with Playwright

Preconditions:

- Banc lancé (sa base sert aussi ici), `eval "$(… verif.sh env)"`.
- Un troisième serveur, sans démo, lancé et arrêté par toi :

```sh
export DATABASE_URL_UNPOOLED=$DATABASE_URL SHOPIFY_APP_URL=http://localhost:3202
L=$(npx tsx scripts/invite-user.ts --email archi.verif@local --name "Archi Vérif" | grep -o 'http[^ ]*')
PORT=3202 APP_MODE=standalone NODE_ENV=development SHOPIFY_SHOP=demo.myshopify.com \
  SESSION_SECRET=verif-mikado-local-0123456789abcdef SHOPIFY_API_KEY=x SHOPIFY_API_SECRET=x \
  nohup node node_modules/.bin/react-router-serve ./build/server/index.js > /tmp/mikado-verif/connexion.log 2>&1 &
echo $! > /tmp/mikado-verif/connexion.pid
```

- **Garde.** `curl -s -o /dev/null -w "%{http_code} %{redirect_url}" localhost:3202/app` donne
  `302 http://localhost:3202/connexion?suite=%2Fapp`.
- **Invitation.** Ouvre `$L`. H1 « Bienvenue Archi Vérif ». Remplis
  `getByRole("textbox", { name: /^Mot de passe/ })` et
  `getByRole("textbox", { name: /^Confirmer le mot de passe/ })`, clique
  « Ouvrir mon accès ». `waitForURL` hors de `/invitation` : `/app/pratique?bienvenue=1`.
- **Connexion.** Nouveau contexte, `/connexion` : `getByRole("textbox", { name: "E-mail" })`,
  `getByRole("textbox", { name: /^Mot de passe/ })`, bouton « Se connecter ».
  `waitForURL(/\/app/)` : `/app`.
- **Seconde lecture.** Vue Mikado Deco `/app/utilisateurs` : la ligne « Archi Vérif »
  dit « Connecté le <date> » ; `/app/activite` la liste dans « Par architecte ».
- **Arrêt.** `kill $(cat /tmp/mikado-verif/connexion.pid)`.

## Gotchas

- Sur ce serveur, tout ce qui lit Shopify (catalogue, fiches, prix) échoue : ne vérifie
  ici que la connexion, les comptes et les pages sans catalogue.
- Le hachage du mot de passe prend environ une seconde ; `networkidle` revient avant la
  redirection.
- Cinq échecs d'affilée bloquent l'adresse un quart d'heure (`login-throttle`) : relance
  le banc plutôt que d'attendre.
- Un administrateur n'est accepté que pour l'adresse `ADMIN_EMAIL` : invite un
  architecte, pas un admin.
