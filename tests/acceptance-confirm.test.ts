import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONFIRM_HOURS,
  CONFIRM_SECRET,
  confirmExpiry,
  maskEmail,
} from "../app/domain/acceptance-confirm";

test("constat 23 : adresse masquée sur la page publique", () => {
  assert.equal(maskEmail("anne.dupont@example.test"), "an•••@example.test");
  assert.equal(maskEmail("a@x.be"), "a•••@x.be");
  assert.equal(maskEmail("ab@x.be"), "a•••@x.be");
  assert.equal(maskEmail("pas-une-adresse"), "");
});

test("constat 23 : le lien de confirmation expire au plus tôt de 72 h ou de la proposition", () => {
  const now = new Date("2026-12-06T10:00:00Z");
  const far = new Date("2027-01-06T10:00:00Z");
  assert.equal(confirmExpiry(now, far).getTime(), now.getTime() + CONFIRM_HOURS * 3600_000);
  const soon = new Date("2026-12-06T12:00:00Z");
  assert.equal(confirmExpiry(now, soon).getTime(), soon.getTime());
});

test("constat 23 : format du secret", () => {
  assert.ok(CONFIRM_SECRET.test("A".repeat(43)));
  assert.ok(!CONFIRM_SECRET.test("A".repeat(42)));
  assert.ok(!CONFIRM_SECRET.test(`${"A".repeat(42)}/`));
});

test("signature par code : 6 chiffres, espaces tolérés, valable 30 minutes au plus", async () => {
  const { CODE_MINUTES, CODE_PATTERN, cleanCode, codeExpiry } = await import(
    "../app/domain/acceptance-confirm"
  );
  assert.ok(CODE_PATTERN.test(cleanCode("123 456")));
  assert.ok(CODE_PATTERN.test(cleanCode(" 123-456 ")));
  assert.ok(!CODE_PATTERN.test(cleanCode("1234567")));
  assert.ok(!CODE_PATTERN.test(cleanCode("12345a")));
  assert.ok(!CODE_PATTERN.test(cleanCode("")));
  const now = new Date("2026-12-14T10:00:00Z");
  assert.equal(
    codeExpiry(now, new Date("2027-01-14T10:00:00Z")).getTime(),
    now.getTime() + CODE_MINUTES * 60_000,
  );
  const soon = new Date("2026-12-14T10:10:00Z");
  assert.equal(codeExpiry(now, soon).getTime(), soon.getTime());
});
