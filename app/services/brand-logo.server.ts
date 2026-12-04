import db from "../db.server";
import { LOGO_MAX, sniffImage } from "./firm.server";

/** Type du logo d'une marque, lu dans le contenu : PNG, JPEG, WebP ou SVG. */
export function sniffBrandLogo(b: Uint8Array): string | null {
  const image = sniffImage(b);
  if (image) return image;
  const head = new TextDecoder().decode(b.subarray(0, 1024)).replace(/^﻿/, "").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head))
    return "image/svg+xml";
  return null;
}

/** Pose ou retire (file null) le logo d'une marque. */
export async function saveBrandLogo(vendor: string, file: File | null) {
  if (!file) {
    await db.brandSetting.updateMany({ where: { vendor }, data: { logo: null, logoMime: null } });
    return;
  }
  if (file.size > LOGO_MAX) throw Error("Logo de 1 Mo au plus.");
  const logo = Buffer.from(await file.arrayBuffer());
  const logoMime = sniffBrandLogo(logo);
  if (!logoMime) throw Error("Logo en SVG, PNG, JPEG ou WebP.");
  await db.brandSetting.upsert({
    where: { vendor },
    create: { vendor, visible: true, logo, logoMime },
    update: { logo, logoMime },
  });
}

export async function getBrandLogo(vendor: string) {
  const b = await db.brandSetting.findUnique({
    where: { vendor },
    select: { logo: true, logoMime: true },
  });
  return b?.logo && b.logoMime ? { data: b.logo, mime: b.logoMime } : null;
}
