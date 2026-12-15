import test from "node:test";
import assert from "node:assert/strict";
import {
  addWorkingDays,
  arrivalWindow,
  deliveryLabel,
  editingAfterRelease,
  firstName,
  followUpCutoff,
  needsFollowUp,
  longest,
  parseLeadTime,
  quoteLeadTime,
  stage,
  validityLeft,
} from "../app/domain/dashboard";

const rev = (
  version: number,
  n: number | null,
  pdf: boolean,
  sent: boolean,
) => ({
  version,
  publishedNumber: n,
  pdfGeneratedAt: pdf ? new Date() : null,
  sentAt: sent ? new Date() : null,
});

test("étapes d'un devis", () => {
  assert.equal(stage({ status: "draft", version: 1, revisions: [] }), "draft");
  assert.equal(
    stage({
      status: "draft",
      version: 2,
      revisions: [rev(2, 1, false, false)],
    }),
    "draft",
  );
  assert.equal(
    stage({ status: "draft", version: 2, revisions: [rev(2, 1, true, false)] }),
    "ready",
  );
  assert.equal(
    stage({ status: "draft", version: 2, revisions: [rev(2, 1, true, true)] }),
    "sent",
  );
  // R1 envoyée puis modifiée : de nouveau en préparation, comme dans la liste.
  const editing = {
    status: "draft",
    version: 3,
    revisions: [rev(2, 1, true, true)],
  };
  assert.equal(stage(editing), "draft");
  assert.equal(editingAfterRelease(editing), true);
  // R1 prête mais pas envoyée, puis modifiée : en préparation, sans mention d'envoi.
  const unsent = {
    status: "draft",
    version: 3,
    revisions: [rev(2, 1, true, false)],
  };
  assert.equal(stage(unsent), "draft");
  assert.equal(editingAfterRelease(unsent), false);
  // La dernière révision prête décide, pas une plus ancienne envoyée.
  assert.equal(
    stage({
      status: "draft",
      version: 4,
      revisions: [rev(4, 2, true, false), rev(2, 1, true, true)],
    }),
    "ready",
  );
  assert.equal(
    stage({
      status: "converted",
      version: 1,
      conversion: { status: "complete" },
    }),
    "ordered",
  );
  assert.equal(
    stage({
      status: "converted",
      version: 1,
      conversion: { status: "complete", orderStatus: "uncertain" },
    }),
    "check",
  );
  assert.equal(
    stage({ status: "draft", version: 1, conversion: { status: "uncertain" } }),
    "check",
  );
  assert.equal(stage({ status: "archived", version: 1 }), null);
  assert.equal(stage({ status: "deleted", version: 1 }), null);
});

test("lecture des délais", () => {
  assert.deepEqual(parseLeadTime("7-10 jours ouvrés"), {
    kind: "days",
    min: 7,
    max: 10,
    text: "7-10 jours ouvrés",
  });
  assert.deepEqual(parseLeadTime("6-10 semaines"), {
    kind: "days",
    min: 30,
    max: 50,
    text: "6-10 semaines",
  });
  assert.deepEqual(parseLeadTime("3 semaines"), {
    kind: "days",
    min: 15,
    max: 15,
    text: "3 semaines",
  });
  assert.deepEqual(parseLeadTime("1 semaine"), {
    kind: "days",
    min: 5,
    max: 5,
    text: "1 semaine",
  });
  assert.deepEqual(parseLeadTime("sur demande"), {
    kind: "onRequest",
    text: "sur demande",
  });
  assert.equal(parseLeadTime(""), null);
  assert.equal(parseLeadTime(null), null);
  assert.equal(parseLeadTime("bientôt"), null);
  assert.equal(parseLeadTime("10-6 semaines"), null);
});

test("le délai le plus long d'un devis", () => {
  const p = parseLeadTime;
  assert.equal(
    longest([p("7-10 jours ouvrés"), p("3-4 semaines"), null])?.text,
    "3-4 semaines",
  );
  assert.equal(
    longest([p("3-4 semaines"), p("sur demande")])?.text,
    "sur demande",
  );
  assert.equal(longest([null, null]), null);
  const map = new Map([
    ["a", "7-10 jours ouvrés"],
    ["b", "6-10 semaines"],
    ["c", null],
  ]);
  assert.deepEqual(
    { ...quoteLeadTime(["a", "b", "c", "a", "d"], map), longest: undefined },
    { longest: undefined, missing: 2, products: 4 },
  );
  assert.equal(quoteLeadTime(["a", "b"], map).longest?.text, "6-10 semaines");
});

test("arrivée estimée en jours ouvrés", () => {
  // Jeudi 26 novembre 2026 + 2 jours ouvrés = lundi 30 novembre.
  const thu = new Date("2026-11-26T10:00:00Z");
  assert.equal(addWorkingDays(thu, 2).toISOString().slice(0, 10), "2026-11-30");
  assert.equal(addWorkingDays(thu, 0).toISOString().slice(0, 10), "2026-11-26");
  const w = arrivalWindow(thu, parseLeadTime("3-4 semaines"))!;
  assert.equal(w.from.toISOString().slice(0, 10), "2026-12-17");
  // Fermeture de fin d'année (24-31 décembre) et 1er janvier : lundi 4 janvier.
  assert.equal(w.to.toISOString().slice(0, 10), "2027-01-04");
  assert.equal(arrivalWindow(thu, parseLeadTime("sur demande")), null);
  assert.equal(arrivalWindow(thu, null), null);
});

test("validité, prénom et livraison", () => {
  const today = new Date("2026-11-26T15:00:00Z");
  assert.equal(validityLeft("2026-11-30", today), 4);
  assert.equal(validityLeft("2026-11-26", today), 0);
  assert.equal(validityLeft("2026-11-20", today), -6);
  assert.equal(validityLeft("", today), null);
  assert.equal(firstName("Marie Dupont"), "Marie");
  assert.equal(firstName("  Cyril "), "Cyril");
  assert.equal(firstName("archi@exemple.be"), "");
  assert.equal(firstName(""), "");
  assert.equal(deliveryLabel("FULFILLED"), "Livrée");
  assert.equal(deliveryLabel("PARTIALLY_FULFILLED"), "Livrée en partie");
  assert.equal(deliveryLabel("UNFULFILLED"), "En commande");
  assert.equal(deliveryLabel("UNFULFILLED", true), "Commande annulée");
  assert.equal(deliveryLabel(null), null);
});

test("classes d'architectes : remise actuelle et suivante", async () => {
  const { classStatus } = await import("../app/domain/dashboard");
  const classes = [
    { id: 3, name: "Or", discount: 15, threshold: 5000000 },
    { id: 1, name: "Bronze", discount: 5, threshold: 0 },
    { id: 2, name: "Argent", discount: 10, threshold: 2000000 },
  ];
  // Nouveau compte : Bronze par le palier 0, Argent ensuite.
  let s = classStatus(classes, null, 0);
  assert.equal(s.current?.name, "Bronze");
  assert.equal(s.next?.name, "Argent");
  assert.equal(s.remaining, 2000000);
  assert.equal(s.progress, 0);
  // Le chiffre ouvre Argent.
  s = classStatus(classes, null, 2500000);
  assert.equal(s.current?.name, "Argent");
  assert.equal(s.earned, true);
  assert.equal(s.next?.name, "Or");
  assert.equal(s.remaining, 2500000);
  assert.equal(s.progress, 0.5);
  // Mikado Deco a mis Or : un minimum, même sans chiffre.
  s = classStatus(classes, 3, 100);
  assert.equal(s.current?.name, "Or");
  assert.equal(s.earned, false);
  assert.equal(s.next, null);
  assert.equal(s.progress, 1);
  // Choix plus bas que le chiffre : le chiffre l'emporte.
  s = classStatus(classes, 1, 6000000);
  assert.equal(s.current?.name, "Or");
  // Sans classe à palier 0 ni choix : pas de classe, la première à atteindre.
  s = classStatus([classes[0], classes[2]], null, 1000000);
  assert.equal(s.current, null);
  assert.equal(s.next?.name, "Argent");
  assert.equal(s.remaining, 1000000);
  assert.equal(classStatus([], null, 0).current, null);
});

test("fidélité : chiffre et garantie sur 12 mois, premier devis double", async () => {
  const { loyaltyStatus, rollingVolume } = await import(
    "../app/domain/dashboard"
  );
  const classes = [
    { id: 1, name: "Esquisse", discount: 10, threshold: 0 },
    { id: 2, name: "Plan", discount: 12, threshold: 1500000 },
    { id: 3, name: "Projet", discount: 14, threshold: 3500000 },
    { id: 4, name: "Signature", discount: 16, threshold: 7500000 },
  ];
  const d = (s: string) => new Date(`${s}T10:00:00Z`);
  const old = d("2024-01-01");
  // 20 000 € le 1er mars 2026 et 20 000 € le 1er juin 2026 : Projet (40 000).
  const items = [
    { at: d("2026-03-01"), amount: 2000000 },
    { at: d("2026-06-01"), amount: 2000000 },
  ];
  assert.equal(rollingVolume(items, d("2026-11-26")), 4000000);
  // En mars 2027, le devis de mars 2026 est sorti des 12 mois glissants :
  // 20 000 €, mais Projet reste acquis jusqu'au 1er juin 2027.
  assert.equal(rollingVolume(items, d("2027-02-15")), 4000000);
  let s = loyaltyStatus(classes, null, items, old, d("2027-03-15"));
  assert.equal(s.volume, 2000000);
  assert.equal(s.current?.name, "Projet");
  assert.equal(s.next?.name, "Signature");
  assert.equal(s.remaining, 5500000);
  assert.deepEqual(s.guarantee, {
    until: "2027-06-01",
    keep: 1500000,
    soon: false,
  });
  // À 60 jours de la fin, l'accueil prévient.
  s = loyaltyStatus(classes, null, items, old, d("2027-04-10"));
  assert.equal(s.guarantee?.soon, true);
  // Après la fin, retour à la classe du chiffre.
  s = loyaltyStatus(classes, null, items, old, d("2027-06-02"));
  assert.equal(s.current?.name, "Esquisse");
  assert.equal(s.volume, 0);
  assert.equal(s.guarantee, null);
  // Chiffre au-dessus du palier : pas d'échéance à afficher.
  s = loyaltyStatus(classes, null, items, old, d("2026-11-26"));
  assert.equal(s.current?.name, "Projet");
  assert.equal(s.guarantee, null);
  assert.equal(s.welcome, null);
  // Un choix de Mikado Deco plus haut l'emporte, sans garantie à afficher.
  s = loyaltyStatus(classes, 4, items, old, d("2027-03-15"));
  assert.equal(s.current?.name, "Signature");
  assert.equal(s.guarantee, null);

  // Bienvenue : compte ouvert le 1er octobre, premier devis de 10 000 € le
  // 20 novembre, compté 20 000 € : Plan.
  const created = d("2026-10-01");
  const first = [{ at: d("2026-11-20"), amount: 1000000 }];
  s = loyaltyStatus(classes, null, first, created, d("2026-11-26"));
  assert.equal(s.welcome, "counted");
  assert.equal(s.volume, 2000000);
  assert.equal(s.current?.name, "Plan");
  // Après 60 jours, le premier devis compte simple.
  const late = [{ at: d("2026-12-15"), amount: 1000000 }];
  s = loyaltyStatus(classes, null, late, created, d("2026-12-20"));
  assert.equal(s.welcome, null);
  assert.equal(s.volume, 1000000);
  // Pas encore de devis accepté, compte récent : l'offre est ouverte.
  s = loyaltyStatus(classes, null, [], created, d("2026-11-26"));
  assert.equal(s.welcome, "open");
  s = loyaltyStatus(classes, null, [], created, d("2027-01-15"));
  assert.equal(s.welcome, null);
});

test("à relancer : dix jours entiers depuis l'envoi, seuil compris", () => {
  const now = new Date("2026-11-26T15:00:00Z");
  const ago = (d: number, h = 0) =>
    new Date(Date.UTC(2026, 10, 26 - d, h));
  assert.equal(needsFollowUp("sent", ago(2), now), false);
  assert.equal(needsFollowUp("sent", ago(9, 23), now), false);
  assert.equal(needsFollowUp("sent", ago(10, 23), now), true);
  assert.equal(needsFollowUp("sent", ago(11), now), true);
  assert.equal(needsFollowUp("ordered", ago(20), now), false);
  assert.equal(needsFollowUp("sent", null, now), false);
  // La limite de la liste tombe au même endroit que le compteur.
  const cut = followUpCutoff(now);
  for (const d of [ago(9), ago(10, 23), ago(10), ago(11)])
    assert.equal(d < cut, needsFollowUp("sent", d, now));
});

// Audit, constat 34 : un devis accepté a sa propre étape, et le libellé
// distingue accepté, contresigné, facturé et commandé.
test("devis accepté : étape et libellés tirés de la décision", async () => {
  const { commercialStatus } = await import("../app/domain/quote");
  const sentRev = [rev(1, 1, true, true)];
  assert.equal(stage({ status: "accepted", version: 1, revisions: sentRev }), "accepted");
  assert.equal(stage({ status: "accepted", version: 1, revisions: [rev(1, 1, true, false)] }), "accepted");
  const q = (decisions: { direct: boolean; status: string }[]) => ({ status: "accepted", version: 1, revisions: sentRev, decisions });
  assert.equal(commercialStatus(q([{ direct: false, status: "accepted" }])), "Accepté par le client");
  assert.equal(commercialStatus(q([{ direct: false, status: "signed" }])), "Contresigné · à facturer");
  assert.equal(commercialStatus(q([{ direct: false, status: "invoiced" }])), "Facturé · commande à créer");
  assert.equal(commercialStatus(q([{ direct: true, status: "signed" }])), "Commandé directement");
  assert.equal(commercialStatus({ status: "converted", version: 1 }), "Commande créée");
});

test("statut : date limite du bonus et simulation du cumul après commande (constat 15)", async () => {
  const { loyaltyStatus, afterOrder } = await import("../app/domain/dashboard");
  const classes = [
    { id: 1, name: "Lin", discount: 10, threshold: 0 },
    { id: 2, name: "Chêne", discount: 12, threshold: 2000000 },
  ];
  const created = new Date("2026-11-01T10:00:00Z");
  let s = loyaltyStatus(classes, null, [], created, new Date("2026-11-26T10:00:00Z"));
  assert.equal(s.welcome, "open");
  assert.equal(s.welcomeUntil, "2026-12-31");
  // 12 000 € au prix pro, compté double : Chêne atteint.
  let r = afterOrder(s, 1200000);
  assert.deepEqual([r.counted, r.volume, r.reaches?.name, r.remaining], [2400000, 2400000, "Chêne", 0]);
  // Bonus passé : compte simple, il manque 8 000 €.
  s = loyaltyStatus(classes, null, [], created, new Date("2027-01-15T10:00:00Z"));
  assert.equal(s.welcomeUntil, null);
  r = afterOrder(s, 1200000);
  assert.deepEqual([r.counted, r.reaches, r.remaining], [1200000, null, 800000]);
});

test("jours fériés belges et fermeture de fin d'année non comptés", () => {
  // Vendredi 26 mars 2027 + 1 jour ouvré : le lundi de Pâques (29) est férié.
  assert.equal(addWorkingDays(new Date("2027-03-26T00:00:00Z"), 1).toISOString().slice(0, 10), "2027-03-30");
  // Mercredi 23 décembre 2026 + 1 : fermeture jusqu'au 1er janvier inclus.
  assert.equal(addWorkingDays(new Date("2026-12-23T00:00:00Z"), 1).toISOString().slice(0, 10), "2027-01-04");
  // 21 juillet et 15 août 2027 (dimanche) : le 21 juillet est sauté.
  assert.equal(addWorkingDays(new Date("2027-07-20T00:00:00Z"), 1).toISOString().slice(0, 10), "2027-07-22");
});

test("à faire : du plus urgent au moins urgent, huit au plus", async () => {
  const { todos } = await import("../app/domain/dashboard");
  const base = {
    feedbackAt: null,
    validity: null,
    validityLeft: null,
    sentDays: null,
    revision: 2,
    decision: null,
  };
  const list = todos(
    [
      { ...base, id: 1, stage: "ready" as const },
      { ...base, id: 2, stage: "sent" as const, validity: "2026-12-01", validityLeft: -3 },
      { ...base, id: 3, stage: "check" as const },
      { ...base, id: 4, stage: "sent" as const, validityLeft: 0 },
    ],
    (iso) => iso.slice(0, 10),
  );
  assert.deepEqual(
    list.map((t) => [t.q.id, t.text]),
    [
      [3, "Commande à vérifier par Mikado Pro"],
      [2, "Validité dépassée depuis le 2026-12-01  : préparez une nouvelle version PDF, valable un mois"],
      [4, "Dernier jour de validité"],
      [1, "PDF prêt : envoyez la révision R2 au client"],
    ],
  );
});
