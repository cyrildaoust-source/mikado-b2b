// Cyril, 14/12/2026 : « le logo Mikado Pro, un mot en capitales avec de
// l'espacement entre les lettres, c'est gaz ». Le logo est le vrai « Mikado. »
// en vecteur (components/Logo.tsx). Ces tests refusent le retour d'un logo
// simulé par du texte, où que ce soit dans l'outil.
import test from "node:test";
import assert from "node:assert/strict";
import { fichiers } from "./_fichiers";

const code = fichiers("app", /\.(ts|tsx)$/);
const css = fichiers("app/styles", /\.css$/);

test("logo : aucun nom de l'outil mis en capitales pour faire un logo", () => {
  const fautifs = code
    .filter(({ path }) => !path.endsWith("mail-layout.server.ts"))
    .filter(({ text }) => /APP_NAME\.toLocale?UpperCase|WORDMARK|mk-wordmark/.test(text))
    .map(({ path }) => path);
  assert.deepEqual(fautifs, []);
});

test("logo : chaque emplacement du logo affiche le composant Logo", () => {
  const fautifs = code
    .filter(({ text }) => /className="(auth-brand|pro-brand)"/.test(text))
    .filter(({ text }) => !/<Logo\b/.test(text))
    .map(({ path }) => path);
  assert.deepEqual(fautifs, []);
});

test("logo : aucun carré « M » dessiné en CSS à la place du logo", () => {
  const fautifs = css
    .filter(({ text }) => /content:\s*"M"/.test(text))
    .map(({ path }) => path);
  assert.deepEqual(fautifs, []);
});
