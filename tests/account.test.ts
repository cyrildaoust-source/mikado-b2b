import { test } from "node:test";
import assert from "node:assert/strict";
import { accountFeed, byDay, initials, type FeedQuote } from "../app/domain/account";

const quote = (over: Partial<FeedQuote> = {}): FeedQuote => ({
  id: 1,
  title: "Villa",
  customer: "Famille Martin",
  number: "MD-2026-0001",
  deliveredAt: null,
  revisions: [],
  shares: [],
  feedbacks: [],
  decisions: [],
  brandOrders: [],
  ...over,
});
const d = (s: string) => new Date(s);
const since = d("2026-11-01T00:00:00Z");

test("le journal trie les événements du plus récent au plus ancien", () => {
  const feed = accountFeed(
    [
      quote({
        revisions: [{ sentAt: d("2026-12-01T09:00:00Z"), publishedNumber: 1 }],
        shares: [{ firstViewedAt: d("2026-12-02T10:00:00Z") }],
        decisions: [
          {
            acceptedAt: d("2026-12-03T08:00:00Z"),
            clientFirstName: "Claire",
            clientLastName: "Martin",
            architectSignedAt: null,
            invoicedAt: null,
          },
        ],
      }),
    ],
    since,
  );
  assert.deepEqual(
    feed.map((e) => [e.kind, e.text]),
    [
      ["accepted", "Claire Martin a accepté le devis"],
      ["viewed", "Lien de la proposition pour Famille Martin ouvert (lecteur non vérifié)"],
      ["sent", "Version R1 envoyée à Famille Martin"],
    ],
  );
});

test("le journal laisse de côté ce qui précède la fenêtre et ce qui n'a pas eu lieu", () => {
  const feed = accountFeed(
    [
      quote({
        revisions: [
          { sentAt: d("2026-10-01T09:00:00Z"), publishedNumber: 1 },
          { sentAt: null, publishedNumber: null },
        ],
        brandOrders: [{ vendor: "Kvadrat", orderedAt: d("2026-11-20T09:00:00Z"), arrivedAt: null }],
      }),
    ],
    since,
  );
  assert.deepEqual(feed.map((e) => e.text), ["Commandé chez Kvadrat"]);
});

test("les événements se rangent par jour de Bruxelles", () => {
  const days = byDay([
    { at: "2026-12-02T23:30:00Z", kind: "sent", quoteId: 1, quote: "A", number: null, text: "" },
    { at: "2026-12-02T22:30:00Z", kind: "sent", quoteId: 1, quote: "A", number: null, text: "" },
    { at: "2026-12-02T08:00:00Z", kind: "sent", quoteId: 1, quote: "A", number: null, text: "" },
  ]);
  assert.deepEqual(days.map((g) => [g.day, g.events.length]), [
    ["2026-12-03", 1],
    ["2026-12-02", 2],
  ]);
});

test("initiales d'un compte", () => {
  assert.equal(initials("Atelier Lune"), "AL");
  assert.equal(initials("Mikado"), "M");
  assert.equal(initials("Démonstration"), "D");
  assert.equal(initials("  "), "?");
  assert.equal(initials("Studio d'Arc"), "SD");
});

test("commande directe : une seule ligne, sans acceptation du client", () => {
  const feed = accountFeed(
    [
      quote({
        decisions: [
          {
            acceptedAt: d("2026-12-03T08:00:00Z"),
            direct: true,
            clientFirstName: "Anne",
            clientLastName: "Lambert",
            architectSignedAt: d("2026-12-03T08:00:00Z"),
            invoicedAt: null,
          },
        ],
      }),
    ],
    since,
  );
  assert.deepEqual(
    feed.map((e) => [e.kind, e.text]),
    [["signed", "Commandé directement, transmis à Mikado Pro"]],
  );
});
