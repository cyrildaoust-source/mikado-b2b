import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import db from "../../app/db.server";
import { emptyQuote, lineSchema } from "../../app/domain/quote";
import { getBrandLogo, saveBrandLogo } from "../../app/services/brand-logo.server";
import { brandRules } from "../../app/services/catalog.server";
import { acceptProposal } from "../../app/services/decision.server";
import { getFirm, getLogo, getTermsPdf, saveLogo, saveTermsPdf } from "../../app/services/firm.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import { storeFile } from "../../app/services/object-storage.server";
import { claimRender, pdfStatus } from "../../app/services/pdf-lease.server";
import { exportProject } from "../../app/services/project-export.server";
import { backupPro } from "../../app/services/purge.server";
import { createShare, hasShareTerms, revokeShares, sharePdf, shareTerms } from "../../app/services/share.server";
import { storage } from "../supabase-storage";

test("les logos privés restent accessibles par le bureau ou la marque, sans exposer leur chemin", async (t) => {
  storage(t);
  const owner = await db.user.create({ data: { email: "logo@bureau.test", name: "Anne" } });
  const member = await db.user.create({
    data: { email: "logo@collegue.test", name: "Marc", officeId: owner.id },
  });
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const logo = new File([png], "logo.png", { type: "image/png" });
  await saveLogo(owner.id, logo);
  await saveBrandLogo("Marque test", logo);
  assert.deepEqual((await getLogo(member.id))?.data, png);
  assert.deepEqual((await getBrandLogo("Marque test"))?.data, png);
  assert.ok(!("logoPath" in await getFirm(member.id)));
  assert.ok((await brandRules()).every((b) => !("logoPath" in b)));
  const profile = await db.firmProfile.findUniqueOrThrow({ where: { userId: owner.id } });
  const brand = await db.brandSetting.findUniqueOrThrow({ where: { vendor: "Marque test" } });
  assert.equal(profile.logo, null);
  assert.equal(brand.logo, null);
  assert.match(profile.logoPath ?? "", /^v1\/firmprofile\//);
  assert.match(brand.logoPath ?? "", /^v1\/brandsetting\//);

  await saveLogo(owner.id, null);
  await saveBrandLogo("Marque test", null);
  assert.equal(await getLogo(member.id), null);
  assert.equal(await getBrandLogo("Marque test"), null);
});

async function pdf(pages: number) {
  const file = await PDFDocument.create();
  for (let i = 0; i < pages; i++) file.addPage();
  return new Uint8Array(await file.save());
}

test("les PDF du devis et des CGV restent figés après la signature et dans la sauvegarde", async (t) => {
  const http = storage(t);
  const messages: Mail[] = [];
  setMailTransport(async (mail) => {
    messages.push(mail);
    return { sent: true, id: "simulated" };
  });
  t.after(() => setMailTransport(null));
  const owner = await db.user.create({ data: { email: "cgv@bureau.test", name: "Emma" } });
  const terms = await pdf(2);
  await saveTermsPdf(owner.id, new File([terms], "cgv.pdf"));
  const revision = await pdf(1);
  const stored = await storeFile("revision", revision, "application/pdf");
  const shop = "documents.test";
  const line = lineSchema.parse({
    id: "a", name: "Service", qty: 1, price: 10000, discount: 0, vatRate: 21, requiresShipping: false,
  });
  const state = JSON.stringify({
    ...emptyQuote(), payment: "full", delivery: "Une semaine", email: "client@projet.test",
    groups: [{ id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true, items: [line] }],
  });
  const quote = await db.quote.create({
    data: {
      shop, ownerId: owner.id, title: "Test", customer: "Anne", state,
      revisions: { create: { state, version: 1, publishedNumber: 1, pdfGeneratedAt: new Date(), pdfPath: stored.path } },
    },
    include: { revisions: { select: { id: true } } },
  });
  const revisionId = quote.revisions[0].id;
  assert.equal(await claimRender(revisionId), false);
  assert.equal((await pdfStatus(revisionId)).state, "ready");
  const { token } = await createShare(shop, quote.id, 1, owner.id);
  assert.deepEqual((await sharePdf(token))?.bytes, Buffer.from(revision));
  assert.equal(await hasShareTerms(quote.id, revisionId), true);
  assert.deepEqual(await shareTerms(quote.id, revisionId), terms);
  const decision = await acceptProposal(token, {
    firstName: "Anne", lastName: "Client", terms: "on", firm: "on", remark: "", choices: "{}",
  });
  assert.ok(!("termsPdfPath" in decision));
  await saveTermsPdf(owner.id, null);
  assert.equal(await getTermsPdf(owner.id), null);
  assert.equal(await hasShareTerms(quote.id, revisionId), true);
  assert.deepEqual(await shareTerms(quote.id, revisionId), terms);
  const signed = await sharePdf(token);
  assert.ok(signed);
  assert.match(signed.name, /-signe\.pdf$/);
  assert.ok((await PDFDocument.load(signed.bytes)).getPageCount() >= 4);
  assert.ok(messages.some((m) => m.attachments?.some((a) => a.filename === signed.name)));
  const zip = await JSZip.loadAsync((await exportProject(shop, quote.id)).bytes);
  assert.deepEqual(await zip.file(/versions\/R1\.pdf$/)[0].async("uint8array"), revision);
  const backup = await backupPro(shop);
  assert.deepEqual(backup.revisions[0].pdf, revision);
  assert.deepEqual(backup.decisions[0].termsPdf, terms);
  assert.doesNotMatch(JSON.stringify(backup), /"((salesTermsPdf|termsPdf|pdf|logo)Path|supabaseId)"/);

  await revokeShares(shop, quote.id);
  const calls = http.mock.callCount();
  assert.equal(await sharePdf(token), null);
  assert.equal(http.mock.callCount(), calls);
});
