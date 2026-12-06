import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { RENDER_LEASE, claimRender, pdfStatus, releaseRender } from "../../app/services/pdf-lease.server";

// Constat 80 : sept demandes, deux « instances », une seule réserve le rendu.
async function revision() {
  const q = await db.quote.create({ data: { shop: `pdf-${Date.now()}.local`, title: "P", customer: "", state: "{}" } });
  return db.revision.create({ data: { quoteId: q.id, version: 1, state: "{}" } });
}

test("rendu réservé une fois par révision, repris après expiration ou échec", async () => {
  const r = await revision();
  const claims = await Promise.all(Array.from({ length: 7 }, () => claimRender(r.id)));
  assert.equal(claims.filter(Boolean).length, 1);
  let st = await pdfStatus(r.id);
  assert.equal(st.state, "rendering");
  assert.equal(st.attempts, 1);

  // Instance tombée : au-delà du bail, une autre reprend.
  const later = new Date(Date.now() + RENDER_LEASE + 1000);
  assert.equal((await pdfStatus(r.id, later)).state, "idle");
  assert.equal(await claimRender(r.id, later), true);

  await releaseRender(r.id, new Error("Chromium absent"));
  st = await pdfStatus(r.id);
  assert.deepEqual([st.state, st.error, st.attempts], ["failed", "Chromium absent", 2]);
  // Reprise : l'échec n'empêche pas un nouvel essai.
  assert.equal(await claimRender(r.id), true);

  // Document figé : plus de rendu, état prêt.
  await db.revision.update({ where: { id: r.id }, data: { pdf: new Uint8Array([37, 80, 68, 70]), pdfGeneratedAt: new Date(), pdfRenderStartedAt: null } });
  assert.equal(await claimRender(r.id), false);
  assert.equal((await pdfStatus(r.id)).state, "ready");
});
