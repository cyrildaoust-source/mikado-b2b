import test from "node:test";
import assert from "node:assert/strict";
import { isNetworkError, keepFormOnNetworkError, CONNECTION_LOST } from "../app/lib/offline";

const form = (intent: string) => {
  const body = new FormData();
  body.set("intent", intent);
  return new Request("http://x/d/abc", { method: "POST", body });
};

test("coupure réseau : message et intention rendus, la page ne tombe pas", async () => {
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  const r = await keepFormOnNetworkError({
    request: form("feedback"),
    serverAction: async () => {
      throw new TypeError("Failed to fetch");
    },
  } as never);
  assert.deepEqual(r, { ok: false, error: CONNECTION_LOST, offline: true, intent: "feedback" });
});

test("réponse du serveur et autres erreurs : passent telles quelles", async () => {
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  const ok = await keepFormOnNetworkError({
    request: form("accept"),
    serverAction: async () => ({ ok: false, error: "Cochez les deux cases." }),
  } as never);
  assert.deepEqual(ok, { ok: false, error: "Cochez les deux cases." });
  await assert.rejects(
    () =>
      // SAFETY: fixture partielle : le test n'exerce que ces champs.
      keepFormOnNetworkError({
        request: form("accept"),
        serverAction: async () => {
          throw new Error("bug");
        },
      } as never),
    /bug/,
  );
  assert.equal(isNetworkError(new Error("Load failed")), true);
  assert.equal(isNetworkError(new Error("Validation")), false);
});
