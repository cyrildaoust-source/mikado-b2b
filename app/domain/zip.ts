import { LIBRARY_MAX_BYTES } from "./library";

export function isZipImage(name: string) {
  const base = name.split("/").pop() || "";
  return /\.(jpe?g|png|webp)$/i.test(base) && !base.startsWith(".") && !name.includes("__MACOSX");
}

// Les photos prévisualisées restent en mémoire jusqu'à l'envoi. Borner
// l'ensemble avant de décompresser, même si les photos sont réduites ensuite.
export async function zipImages(buffer: ArrayBuffer) {
  const { unzip } = await import("fflate");
  const names: string[] = [];
  let total = 0;
  return new Promise<{ name: string; data: Uint8Array<ArrayBuffer> }[]>((resolve, reject) => {
    unzip(new Uint8Array(buffer), {
      filter({ name, size, originalSize }) {
        if (!isZipImage(name) || !originalSize || names.length >= 300) return false;
        total += Math.max(size, originalSize);
        if (total > 300 * LIBRARY_MAX_BYTES) throw Error("Archive trop lourde.");
        names.push(name);
        return true;
      },
    }, (error, files) => {
      if (error) return reject(Error("Cette archive zip est illisible ou trop volumineuse."));
      resolve(names.map(name => ({ name, data: files[name] })));
    });
  });
}

export function mimeOf(name: string) {
  return /\.png$/i.test(name) ? "image/png" : /\.webp$/i.test(name) ? "image/webp" : "image/jpeg";
}
