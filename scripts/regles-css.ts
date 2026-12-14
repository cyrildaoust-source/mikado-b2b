// Génère app/styles/regles.css (variables des boutons) depuis app/design/composants.json.
//   npm run regles:css          écrit le fichier
//   npm run regles:css -- --check   échoue si le fichier n'est pas à jour
import { readFileSync, writeFileSync } from "node:fs";
import { feuilleRegles } from "../app/domain/regles";

const cible = new URL("../app/styles/regles.css", import.meta.url);
const attendu = feuilleRegles();
if (process.argv.includes("--check")) {
  const actuel = readFileSync(cible, "utf8");
  if (actuel !== attendu) {
    console.error(
      "app/styles/regles.css n'est pas à jour : lancer npm run regles:css",
    );
    process.exit(1);
  }
} else writeFileSync(cible, attendu);
