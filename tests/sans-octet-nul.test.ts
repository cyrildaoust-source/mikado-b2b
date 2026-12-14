import test from "node:test";
import assert from "node:assert/strict";
import { sansOctetNul } from "../app/lib/sans-octet-nul";

// React 18.3 laissait un « \0 » au milieu d'un mot accentué tombé sur la fin
// de son tampon de 4 096 octets (« réf�érence » sur la liste des devis).
test("flux HTML : l'octet nul laissé par React disparaît, le reste passe intact", async () => {
  const flux = sansOctetNul();
  const morceaux: Buffer[] = [];
  flux.on("data", (m: Buffer) => morceaux.push(m));
  const fin = new Promise((ok) => flux.on("end", ok));
  flux.write(Buffer.concat([Buffer.from("réf"), Buffer.from([0])]));
  flux.write(Buffer.from("érence"));
  flux.end();
  await fin;
  assert.equal(Buffer.concat(morceaux).toString("utf8"), "référence");
});
