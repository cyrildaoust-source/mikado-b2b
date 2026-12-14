import { Transform } from "node:stream";

/**
 * Flux HTML sans octet nul. React 18.3 (react-dom/server, Node) envoie un
 * tampon de 4 096 octets entier quand une lettre accentuée tombe à cheval sur
 * sa fin : l'octet resté vide part en « \0 » au milieu du mot, et le
 * navigateur affiche « réf�érence ». Un octet nul n'a jamais sa place dans
 * une page HTML : on le retire au passage. Corrigé dans React 19.
 */
export function sansOctetNul(): Transform {
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      done(null, chunk.includes(0) ? chunk.filter((octet) => octet !== 0) : chunk);
    },
  });
}
