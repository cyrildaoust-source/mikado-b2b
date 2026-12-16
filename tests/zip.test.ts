import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipImages } from "../app/domain/zip";

test("zip : liste les photos et les décompresse", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  mkdirSync(join(dir, "Hallingdal 65"));
  mkdirSync(join(dir, "__MACOSX"));
  const photo = Buffer.alloc(5000, 7);
  writeFileSync(join(dir, "Hallingdal 65", "1000_0130.jpg"), photo);
  writeFileSync(join(dir, "Hallingdal 65", "lisez-moi.txt"), "x");
  writeFileSync(join(dir, "__MACOSX", "._1000_0130.jpg"), "x");
  execFileSync("python3", ["-c", `import shutil; shutil.make_archive(${JSON.stringify(join(dir, "pack"))}, "zip", ${JSON.stringify(dir)})`]);
  const b = readFileSync(join(dir, "pack.zip"));
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const images = await zipImages(buf);
  assert.deepEqual(images.map((e) => e.name), ["Hallingdal 65/1000_0130.jpg"]);
  const data = images[0].data;
  assert.equal(data.length, 5000);
  assert.ok(Buffer.from(data).equals(photo));
});

test("zip : un fichier qui n'est pas une archive est refusé", async () => {
  await assert.rejects(zipImages(new ArrayBuffer(100)), /archive zip/);
});

// Constat 31 (15/12/2026) : le dossier complet d'un projet porte un tableur
// lisible, montants en euros, et plus de JSON en centimes.
test("dossier complet : tableur des versions et accords, en euros", async () => {
  const { projectCsv } = await import("../app/domain/project-export");
  const { emptyQuote, lineSchema } = await import("../app/domain/quote");
  const s = emptyQuote();
  s.client = "Client fictif";
  s.project = "Salon";
  s.groups = [{ id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
    items: [lineSchema.parse({ id: "a", name: "Chaise - Chêne", sku: "CH-1", qty: 2, price: 12345, discount: 0, vatRate: 21 })] }];
  const csv = projectCsv(
    { number: "AAI-2026-0001", title: "Salon", customer: "Client fictif", status: "accepted", createdAt: new Date("2026-12-01") },
    [{ name: "R1", issuedAt: new Date("2026-12-02"), state: s }],
    [{
      revision: "R1", status: "signed", direct: false, client: "Anne Fictive", acceptedAt: new Date("2026-12-03"),
      remark: "=SOMME(A1)", net: 24690, tax: 5185, gross: 29875, architectName: "Archi", architectSignedAt: new Date("2026-12-04"),
      billing: { net: 20000, tax: 4200, gross: 24200 }, invoicedAt: null, dueDate: null,
    }],
  );
  assert.ok(csv.startsWith("﻿Type;Version;"));
  const lines = csv.trim().split("\r\n");
  assert.ok(lines.some((l) => l.startsWith("Ligne;R1;;Salon;Chaise - Chêne;CH-1;2;246,90;")));
  assert.ok(lines.some((l) => l.startsWith("Accord du client;R1;") && l.includes(";246,90;51,85;298,75;'=SOMME(A1)")));
  assert.ok(lines.some((l) => l.startsWith("Facture Mikado Deco;R1;") && l.includes("200,00;42,00;242,00;Pas encore facturé")));
  assert.doesNotMatch(csv, /24690|"htva"/);
});

test("zip : filtre les fichiers cachés et limite les aperçus à 300 photos", async () => {
  const { default: JSZip } = await import("jszip");
  const archive = new JSZip();
  archive.file("a/.b.jpg", "cachée").file("vide.webp", "").file("note.txt", "texte");
  for (let i = 0; i < 305; i++) archive.file("Étoffe/" + i + ".jpg", String(i));
  const images = await zipImages(await archive.generateAsync({ type: "arraybuffer", compression:"DEFLATE" }));
  assert.equal(images.length, 300);
  assert.equal(images[0].name, "Étoffe/0.jpg");
  assert.equal(images[299].name, "Étoffe/299.jpg");
});
