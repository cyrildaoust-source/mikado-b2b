import db from "../db.server";
import { LOGO_MAX, sniffImage } from "./firm.server";
import { readFile, storeFile } from "./object-storage.server";

export function sniffBrandLogo(b: Uint8Array): string | null {
  const image = sniffImage(b);
  if (image) return image;
  const head = new TextDecoder().decode(b.subarray(0, 1024)).replace(/^﻿/, "").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head))
    return "image/svg+xml";
  return null;
}

export async function saveBrandLogo(vendor: string, file: File | null) {
  if (!file) {
    await db.brandSetting.updateMany({ where: { vendor }, data: { logo: null, logoPath: null, logoMime: null } });
    return;
  }
  if (file.size > LOGO_MAX) throw Error("Logo de 1 Mo au plus.");
  const logo = Buffer.from(await file.arrayBuffer());
  const logoMime = sniffBrandLogo(logo);
  if (!logoMime) throw Error("Logo en SVG, PNG, JPEG ou WebP.");
  const { bytes, path } = await storeFile("brandsetting", logo, logoMime);
  const data = { logo: bytes, logoPath: path, logoMime };
  await db.brandSetting.upsert({
    where: { vendor },
    create: { vendor, visible: true, ...data },
    update: data,
  });
}

export async function getBrandLogo(vendor: string) {
  const b = await db.brandSetting.findUnique({
    where: { vendor },
    select: { logo: true, logoPath: true, logoMime: true },
  });
  if (!b?.logoMime) return null;
  const data = await readFile(b.logo, b.logoPath);
  return data ? { data, mime: b.logoMime } : null;
}
