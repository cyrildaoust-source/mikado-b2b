import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { getMarginAlert, saveMarginAlert } from "../../app/services/firm.server";

// Constat 14 : seuil privé d'alerte de marge, un par bureau.
test("seuil de marge : enregistré, lu, retiré ; valeurs hors bornes refusées", async () => {
  const u = await db.user.create({
    data: { email: `marge-${Date.now()}@test.be`, name: "Ana Marge", role: "architect" },
  });
  assert.equal(await getMarginAlert(u.id), null);
  assert.equal(await saveMarginAlert(u.id, "15"), 15);
  assert.equal(await getMarginAlert(u.id), 15);
  await assert.rejects(saveMarginAlert(u.id, "-1"));
  await assert.rejects(saveMarginAlert(u.id, "12,5"));
  await assert.rejects(saveMarginAlert(u.id, "abc"));
  assert.equal(await getMarginAlert(u.id), 15);
  assert.equal(await saveMarginAlert(u.id, ""), null);
  assert.equal(await getMarginAlert(u.id), null);
});
