import { thumbHashToRGBA } from "thumbhash";

export function inspirationColor(hash?: string | null) {
  if (!hash || !/^[A-Za-z0-9+/]{18,48}={0,2}$/.test(hash)) return;
  const bytes = Buffer.from(hash, "base64");
  if (bytes.toString("base64") !== hash || !(bytes[3] & 7)) return;
  // Le bit alpha du ThumbHash indique une image avec transparence. Garder
  // le fond neutre pour ne pas teinter les zones transparentes après chargement.
  if (bytes[2] & 0x80) return;

  // Regrouper les pixels proches (quatre niveaux par canal) et ne moyenner
  // que la famille majoritaire pour conserver la teinte dominante de la scène.
  const { rgba } = thumbHashToRGBA(bytes);
  const groups = new Map<number, { count: number; r: number; g: number; b: number }>();
  let dominant;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const key = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6);
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, r: 0, g: 0, b: 0 };
      groups.set(key, group);
    }
    group.count++;
    group.r += r;
    group.g += g;
    group.b += b;
    if (!dominant || group.count > dominant.count) dominant = group;
  }
  if (!dominant) return;
  const { count, r, g, b } = dominant;
  return "#" + [r, g, b].map((sum) => Math.round(sum / count).toString(16).padStart(2, "0")).join("");
}
