# Préparer le PDF et partager le devis

L'architecte fige une version de son devis (R1, R2…), télécharge le PDF et crée un lien
privé que son client ouvre sans compte. L'outil refuse le PDF tant que la fiche du
bureau n'a pas forme juridique, IBAN et adresse complète.

## Sub-features

- `pdf-fiche-bureau` : « Préparer le PDF » renvoie à `/app/cabinet` si la fiche est incomplète, puis revient au devis.
- `pdf-version` : la fenêtre « Préparer le PDF » montre l'aperçu et « Créer la version PDF » fige R1.
- `pdf-telecharger` : « Télécharger le PDF » sert le PDF de la version figée.
- `lien-creer` : la région « Proposition en ligne » crée le lien.
- `lien-client` : `/d/<jeton>` montre le devis au client, avec « Accord de principe » ou accord ferme.

## How to get to it (user POV)

- Devis `/app/quotes/<id>`, bouton « Préparer le PDF » dans la barre du devis.
- Même page, après la version : région « Proposition en ligne », bouton « Créer le lien ».
- Le client ouvre le lien reçu ; aucun compte.

## Driving it with Playwright

Preconditions:

- Banc neuf, `docteur` OK, vue architecte. Devis 2 (deux pièces, prix courts).

- **Fiche du bureau exigée.** Avec des données qui n'ont ni forme juridique ni IBAN
  (avant la PR 251, ou après avoir vidé ces champs dans « Mon bureau »), sur `$VERIF_ARCHI/app/quotes/2`, clique
  `getByRole("button", { name: "Préparer le PDF" })`. L'adresse devient
  `/app/cabinet?retour=/app/quotes/2` et un `status` dit « Il manque la forme juridique
  et l'IBAN… À corriger aussi : l'adresse ».
- **Compléter.** `getByRole("combobox", { name: "Forme juridique" }).selectOption({ label: "SRL, société à responsabilité limitée" })`,
  `getByRole("combobox", { name: "Rue et numéro" }).fill("Avenue du Général de Gaulle 39")`
  puis `Escape` (ferme les suggestions), `getByRole("textbox", { name: "IBAN" }).fill("BE68 5390 0754 7034")`,
  premier `getByRole("button", { name: "Enregistrer" })`. Retour sur `/app/quotes/2`.
  Avec la PR 251, la fiche de départ est complète : ces deux étapes sautent et le
  premier clic ouvre la fenêtre ci-dessous.
- **Version R1.** Clique de nouveau « Préparer le PDF ». Fenêtre
  `getByRole("dialog", { name: "Préparer le PDF" })` avec l'aperçu (article, tableau des
  lignes) ; clique son bouton « Créer la version PDF ». Le statut devient
  « Prêt à envoyer · R1 », un `status` dit « Votre PDF est prêt », le bouton
  « Télécharger le PDF » apparaît. Attends quelques secondes : le PDF passe par Chromium.
- **Lien.** `getByRole("region", { name: "Proposition en ligne" }).first()`, bouton
  « Créer le lien », puis `getByRole("textbox", { name: "Lien de la proposition" })`
  donne `http://localhost:3201/d/<jeton>`.
- **Page client.** Ouvre ce lien dans un **nouveau contexte** (sans cookie de
  l'architecte), au format téléphone. 200, titre H1 du projet, H2 par pièce,
  « Conditions » et « Accord de principe ».
- **Seconde lecture.** Vue Mikado Deco `/app/activite` : le fil dit « … a créé le lien
  client de « … » (R1) ».

## Gotchas

- Sans la PR 251, les données de départ n'ont ni forme juridique, ni IBAN, ni numéro de
  rue : le premier clic sur « Préparer le PDF » mène à la fiche du bureau. Remplis-la par
  l'écran, pas en base.
- Sans date de livraison souhaitée, le client ne peut donner qu'un accord de principe ;
  « Compléter » dans la région du lien ouvre le champ.
- L'accord ferme demande un code reçu par e-mail. En local aucun e-mail ne part et le
  code n'est pas lisible : la signature se vérifie par `tests/integration/decision.test.ts`,
  pas par ce banc.
- La région « Proposition en ligne » existe deux fois dans l'arbre (barre et corps) :
  prends `.first()`.
