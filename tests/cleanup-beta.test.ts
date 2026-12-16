import test from "node:test";
import assert from "node:assert/strict";
import { cleanupStage, confirmSnapshot } from "../scripts/cleanup-beta";

test("le nettoyage ponctuel ne peut se lancer que sur la version autorisée de production", () => {
  const sha = "a".repeat(40);
  const env = {
    VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: sha,
    MIKADO_BACKEND: "supabase", SUPABASE_PROJECT_REF: "production", MIKADO_MIGRATION: "off",
  };
  assert.throws(() => cleanupStage(env));
  for (const stage of ["check", "apply", "verify"]) {
    const active = { ...env, MIKADO_BETA_CLEANUP: stage + "/" + sha };
    assert.equal(cleanupStage(active), stage);
    for (const diff of [
      { VERCEL_ENV: "preview" }, { VERCEL_GIT_COMMIT_REF: "autre" }, { VERCEL_GIT_COMMIT_SHA: "b".repeat(40) },
      { MIKADO_MIGRATION: "copy" }, { MIKADO_BACKEND: "postgres" }, { APP_DEMO_MODE: "true" },
      { MIKADO_BETA_CLEANUP: stage + "/" + sha + "/autre" }, { MIKADO_BETA_CLEANUP: "tout/" + sha },
    ]) assert.throws(() => cleanupStage({ ...active, ...diff }));
  }
});

test("l’empreinte des deux devis conservés doit correspondre à chaque contrôle", () => {
  const kept = [
    { id: 11, n: 68, digest: "4f8ff6c9bc7426e35cd4f92eb353cee04ecc8d69abbb5985c4f6d872df0e4295" },
    { id: 12, n: 107, digest: "77d69b5aaf871566d53180791cefc31aa886fddde290f6ff8689d6feea012105" },
  ];
  assert.equal(confirmSnapshot(kept, true), 175);
  assert.throws(() => confirmSnapshot(kept, false));
  assert.throws(() => confirmSnapshot(kept.slice(0, 1), true));
  assert.throws(() => confirmSnapshot([{ ...kept[0], digest: "modifié" }, kept[1]], true));
  assert.throws(() => confirmSnapshot([kept[0], { ...kept[1], id: 19 }], true));
});
