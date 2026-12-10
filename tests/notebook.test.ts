import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptedType,
  byDay,
  contentDisposition,
  contentMatches,
  dayLabel,
  fileKind,
  formatLabel,
  formatSize,
  opensInline,
  safeName,
} from "../app/domain/notebook";
import { pageLabel } from "../app/domain/activity";

test("formats acceptés : par l'extension, pas par le type du navigateur", () => {
  assert.equal(acceptedType("Relevé cuisine.PDF"), "application/pdf");
  assert.equal(acceptedType("plan.dwg"), "application/acad");
  assert.equal(acceptedType("photo.jpeg"), "image/jpeg");
  assert.equal(acceptedType("script.html"), null);
  assert.equal(acceptedType("virus.exe"), null);
  assert.equal(acceptedType("sans-extension"), null);
});

test("photo affichée dans la grille, le reste en document", () => {
  assert.equal(fileKind("image/jpeg"), "photo");
  assert.equal(fileKind("image/webp"), "photo");
  assert.equal(fileKind("image/heic"), "file");
  assert.equal(fileKind("application/pdf"), "file");
});

test("contenu vérifié pour ce que le navigateur ouvre", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const pdf = new TextEncoder().encode("%PDF-1.7");
  const zip = new Uint8Array([0x50, 0x4b, 3, 4]);
  assert.ok(contentMatches(jpeg, "image/jpeg"));
  assert.ok(!contentMatches(pdf, "image/jpeg"));
  assert.ok(contentMatches(pdf, "application/pdf"));
  assert.ok(!contentMatches(new TextEncoder().encode("<html>"), "application/pdf"));
  assert.ok(contentMatches(zip, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"));
  assert.ok(!contentMatches(new Uint8Array(), "application/acad"));
});

test("seuls photos et PDF s'ouvrent dans l'onglet", () => {
  assert.ok(opensInline("image/png"));
  assert.ok(opensInline("application/pdf"));
  assert.ok(!opensInline("text/plain"));
  assert.ok(!opensInline("application/acad"));
});

test("nom gardé sans chemin ni guillemet, en-tête lisible accents compris", () => {
  assert.equal(safeName("C:\\Users\\x\\Relevé.pdf"), "Relevé.pdf");
  assert.equal(safeName('a"b\n.pdf'), "ab.pdf");
  assert.equal(safeName(""), "document");
  const long = safeName(`${"x".repeat(200)}.pdf`);
  assert.equal(long.length, 120);
  assert.ok(long.endsWith(".pdf"));
  assert.equal(
    contentDisposition("Relevé cuisine.pdf", true),
    `inline; filename="Relev_ cuisine.pdf"; filename*=UTF-8''Relev%C3%A9%20cuisine.pdf`,
  );
  assert.ok(contentDisposition("plan.dwg", false).startsWith("attachment;"));
});

test("tailles et libellés de format", () => {
  assert.equal(formatSize(32), "32 o");
  assert.equal(formatSize(820_400), "820 Ko");
  assert.equal(formatSize(1_420_000), "1,4 Mo");
  assert.equal(formatLabel("Plan.dwg"), "DWG");
  assert.equal(formatLabel("x.jpeg"), "JPG");
});

test("jours à l'heure de Bruxelles", () => {
  const now = new Date("2026-12-10T08:00:00Z");
  assert.equal(dayLabel(new Date("2026-12-10T06:00:00Z"), now), "Aujourd'hui");
  // 23 h 30 UTC le 9 : déjà le 10 à Bruxelles.
  assert.equal(dayLabel(new Date("2026-12-09T23:30:00Z"), now), "Aujourd'hui");
  assert.equal(dayLabel(new Date("2026-12-09T12:00:00Z"), now), "Hier");
  assert.equal(dayLabel(new Date("2026-12-07T12:00:00Z"), now), "Lundi 7 décembre");
  assert.equal(dayLabel(new Date("2025-12-07T12:00:00Z"), now), "Dimanche 7 décembre 2025");
});

test("notes rangées par jour, la plus récente en tête", () => {
  const now = new Date("2026-12-10T08:00:00Z");
  const days = byDay(
    [
      { id: "a", createdAt: "2026-12-09T10:00:00Z" },
      { id: "b", createdAt: "2026-12-10T07:00:00Z" },
      { id: "c", createdAt: "2026-12-09T15:00:00Z" },
    ],
    now,
  );
  assert.deepEqual(
    days.map((d) => [d.label, d.notes.map((n) => n.id)]),
    [
      ["Aujourd'hui", ["b"]],
      ["Hier", ["c", "a"]],
    ],
  );
});

test("le suivi d'activité nomme la page", () => {
  assert.equal(pageLabel("/app/quotes/4/carnet"), "Carnet");
});
