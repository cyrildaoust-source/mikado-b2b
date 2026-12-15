import test from "node:test";
import assert from "node:assert/strict";
import { fetchPdf } from "../app/lib/pdf-download";
import { KeyedError } from "../app/lib/keyed-error";

// Constats 80 et 100 : la demande du PDF, testée hors de l'éditeur.
function fake(replies: (() => Response)[]) {
  const calls: string[] = [];
  // SAFETY: faux fetch : le test n'appelle que la forme (url, init).
  const f = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    return replies.shift()!();
  }) as typeof fetch;
  return { f, calls };
}
const pdf = () => new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
const pending = () => Response.json({ pending: true, state: "rendering" }, { status: 202 });

test("PDF en préparation : attente de l'état, puis document figé", async () => {
  const { f, calls } = fake([pending, () => Response.json({ state: "rendering" }), () => Response.json({ state: "ready" }), pdf]);
  const waits: string[] = [];
  const blob = await fetchPdf(4, 2, { fetch: f, wait: async () => {}, onWait: (m) => waits.push(m) });
  assert.equal(blob.size, 4);
  assert.deepEqual(calls, ["POST /app/quotes/4/pdf", "GET /app/quotes/4/pdf?version=2", "GET /app/quotes/4/pdf?version=2", "POST /app/quotes/4/pdf"]);
  assert.equal(waits.length, 2);
});

test("PDF : message du serveur repris, attente bornée", async () => {
  const { f } = fake([() => Response.json({ message: "Version invalide" }, { status: 400 })]);
  await assert.rejects(fetchPdf(4, 2, { fetch: f, wait: async () => {} }), /Version invalide/);
  // Un échec du rendu garde sa clé et ses variables jusqu'à l'écran.
  const failed = fake([() => Response.json({ message: "Le PDF n'a pas pu être produit : {error}. Réessayez.", vars: { error: "délai" } }, { status: 500 })]);
  await assert.rejects(fetchPdf(4, 2, { fetch: failed.f, wait: async () => {} }), (e) =>
    e instanceof KeyedError && e.key === "Le PDF n'a pas pu être produit : {error}. Réessayez." && e.vars?.error === "délai");
  const html = fake([() => new Response("<html>Internal Server Error</html>", { status: 500 })]);
  await assert.rejects(fetchPdf(4, 2, { fetch: html.f, wait: async () => {} }), /PDF indisponible/);
  const many = fake([pending, ...Array.from({ length: 4 }, () => () => Response.json({ state: "rendering" }))]);
  await assert.rejects(fetchPdf(4, 2, { fetch: many.f, wait: async () => {}, tries: 3 }), /toujours en préparation/);
});
