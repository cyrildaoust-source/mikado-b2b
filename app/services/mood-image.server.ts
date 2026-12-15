import db from "../db.server";
import { MAX_UPLOADS } from "../domain/moodboard";
import { KeyedError } from "../lib/keyed-error";
import { sniffImage } from "./firm.server";
import { imageSize } from "./image-size";
import { readFile, storeFile } from "./object-storage.server";

/** Taille maximale d'une photo ajoutée, après redimensionnement dans le navigateur. */
export const MAX_UPLOAD = 3_000_000;
const MIMES = ["image/jpeg", "image/png", "image/webp"];

export async function addUpload(quoteId: number, file: File) {
  if (!MIMES.includes(file.type)) throw Error("Format accepté : JPEG, PNG ou WebP.");

  if (file.size > MAX_UPLOAD) throw Error("Photo trop lourde (3 Mo au plus).");

  if ((await db.moodImage.count({ where: { quoteId } })) >= MAX_UPLOADS)
    throw new KeyedError("{n} photos ajoutées au plus par devis.", { n: MAX_UPLOADS });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(bytes);
  const size = mime && MIMES.includes(mime) ? imageSize(bytes, mime) : null;

  if (!mime || !size) throw Error("Photo illisible.");

  return saveMoodImage(quoteId, bytes, { mime, ...size, name: file.name.slice(0, 200) });
}

export async function saveMoodImage(
  quoteId: number,
  bytes: Uint8Array,
  image: { mime: string; width: number; height: number; name: string },
) {
  const stored = await storeFile("moodimage", bytes, image.mime);

  return db.moodImage.create({
    data: { quoteId, ...image, data: stored.bytes, dataPath: stored.path },
    select: { id: true, name: true, width: true, height: true },
  });
}

export async function getUpload(quoteId: number, id: string) {
  const image = await db.moodImage.findFirst({
    where: { quoteId, id },
    select: { data: true, dataPath: true, mime: true },
  });

  if (!image) return null;
  const data = await readFile(image.data, image.dataPath);

  return data ? { data, mime: image.mime } : null;
}
