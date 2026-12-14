import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, setDeliveryFee } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { createShare } from "../../app/services/share.server";
import { acceptProposal } from "../../app/services/decision.server";
import { exportProject } from "../../app/services/project-export.server";

// Audit, constat 04 : un projet complet s'exporte avec versions et décisions.
const shop = `export-${Date.now()}.local`;

test("export : révisions PDF et données, PDF signé, décisions sans IP", async () => {
  const u = await db.user.create({ data: { email: `ex-${Date.now()}@test.be`, name: "Archi Export", role: "architect" } });
  await saveFirm(u.id, { name: "Atelier Export", legalForm: "SRL", address: "Rue 1", vat: "BE0123456789", phone: "", email: "", website: "", iban: "BE68539007547034" });
  let s = emptyQuote();
  s.client = "Client fictif";
  s = { ...s, payment: "full", terms: "Comptant", delivery: "Sous 6 semaines", shipping: { ...s.shipping, address1: "Rue 1", city: "Bruxelles", zip: "1000" } };
  s.groups = [{ id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
    items: [lineSchema.parse({ id: "a", name: "Chaise", qty: 2, price: 10000, discount: 0, vatRate: 21, sourcePrice: 10000 })] }];
  s = setDeliveryFee(s, true, "liv", 5);
  const q = await createQuote(shop, s, u.id);
  await publishQuote(shop, q.id, 1, null);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await db.revision.update({ where: { quoteId_version: { quoteId: q.id, version: 1 } }, data: { pdfGeneratedAt: new Date(), pdf: Buffer.from(await pdf.save()) } });
  const { token } = await createShare(shop, q.id, 1, u.id);
  await acceptProposal(token, { firstName: "Anne", lastName: "Fictive", terms: "on", firm: "on", remark: "", choices: "{}" }, { ip: "198.51.100.4", agent: "Navigateur test" });

  const { bytes, name } = await exportProject(shop, q.id);
  assert.match(name, /-export\.zip$/);
  const zip = await JSZip.loadAsync(bytes);
  const files = Object.keys(zip.files).filter((f) => !zip.files[f].dir).map((f) => f.split("/").slice(1).join("/")).sort();
  assert.deepEqual(files, ["LISEZMOI.txt", "decisions.json", "projet.json", "revisions/R1-signe.pdf", "revisions/R1.json", "revisions/R1.pdf"]);
  const folder = Object.keys(zip.files)[0].split("/")[0];
  const decisions = JSON.parse(await zip.file(`${folder}/decisions.json`)!.async("string"));
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].revision, "R1");
  assert.equal(decisions[0].client, "Anne Fictive");
  const raw = await zip.file(`${folder}/decisions.json`)!.async("string");
  assert.doesNotMatch(raw, /198\.51\.100\.4|Navigateur test/);
});
