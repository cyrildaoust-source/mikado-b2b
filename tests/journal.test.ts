import test from "node:test";
import assert from "node:assert/strict";
import { buildJournal, linkState } from "../app/domain/journal";

const at = (h: number) => new Date(Date.UTC(2026, 11, 5, h));
const since = new Date(Date.UTC(2026, 10, 5));
const quote = (id: number, extra: object = {}) => ({
  id,
  title: `Projet ${id}`,
  customer: "Claire Dubois",
  createdAt: at(8),
  owner: { id: 1, name: "Léa Martin" },
  shares: [],
  revisions: [],
  feedbacks: [],
  decisions: [],
  conversion: null,
  ...extra,
});

test("fil d'activité : du plus récent au plus ancien, chaque fait du client", () => {
  const j = buildJournal(
    [
      quote(1, {
        shares: [
          { createdAt: at(9), firstViewedAt: at(10), lastViewedAt: at(12), views: 3, revision: { publishedNumber: 1 } },
        ],
        feedbacks: [{ createdAt: at(13), name: "Claire Dubois", message: "" }],
        decisions: [
          {
            direct: false,
            clientFirstName: "Claire",
            clientLastName: "Dubois",
            acceptedAt: at(14),
            gross: 121000,
            net: 100000,
            architectName: "Léa Martin",
            architectSignedAt: at(15),
            invoicedAt: null,
            paidAt: null,
          },
        ],
      }),
    ],
    [{ id: 1, name: "Léa Martin", createdAt: at(7), house: false }],
    since,
  );
  assert.deepEqual(
    j.map((e) => e.kind),
    ["signed", "accepted", "feedback", "reviewed", "viewed", "link", "quote", "account"],
  );
  // L'admin parle en HTVA (relecture du 14/12/2026, constat 76).
  assert.match(j[1].text, /« Projet 1 » accepté par le client Claire Dubois \(1\s?000,00\s€ prix public HTVA\)/);
  assert.match(j[3].text, /3e fois/);
  assert.match(j[2].text, /ses choix/);
});

test("fil d'activité : devis créés d'affilée regroupés, rien avant la période", () => {
  const j = buildJournal([quote(1), quote(2), quote(3, { createdAt: new Date(Date.UTC(2026, 9, 1)) })], [], since);
  assert.equal(j.length, 1);
  assert.equal(j[0].text, "Léa Martin a créé 2 devis");
  assert.equal(j[0].quoteId, null);
});

test("lien client : le plus récent, ouvert ou non", () => {
  assert.equal(linkState([]), null);
  const s = linkState([
    { createdAt: at(1), views: 5, lastViewedAt: at(2), revokedAt: at(3) },
    { createdAt: at(4), views: 0, lastViewedAt: null, revokedAt: null },
  ]);
  assert.equal(s?.views, 0);
  assert.equal(s?.revoked, false);
});
