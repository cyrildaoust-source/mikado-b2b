import { rgbaToDataURL, thumbHashToRGBA } from "thumbhash";

// Décoder sur le serveur. Sept échantillons par axe suffisent pour le fond
// flou de la carte, sans requête d'image ni décodeur sur le téléphone.
const side = 7;

export function inspirationPreview(hash?: string | null) {
  if (!hash || !/^[A-Za-z0-9+/]{18,48}={0,2}$/.test(hash)) return;
  const bytes = Buffer.from(hash, "base64");
  if (bytes.toString("base64") !== hash || !(bytes[3] & 7)) return;
  const { w, h, rgba } = thumbHashToRGBA(bytes);
  const pixels = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++) {
    const row = Math.floor((y + 0.5) * h / side) * w;
    for (let x = 0; x < side; x++) {
      const start = (row + Math.floor((x + 0.5) * w / side)) * 4;
      pixels.set(rgba.subarray(start, start + 4), (y * side + x) * 4);
    }
  }
  return rgbaToDataURL(side, side, pixels);
}
