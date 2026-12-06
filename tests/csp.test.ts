import test from "node:test";
import assert from "node:assert/strict";
import { cspReportOnly } from "../app/lib/csp";

// Audit, constat 98 : politique de scripts avec jeton par réponse, en observation.
test("politique de scripts : jeton de la réponse, aucune source de script ouverte", () => {
  const p = cspReportOnly("abc123==");
  assert.match(p, /script-src 'self' 'nonce-abc123==' 'strict-dynamic'/);
  assert.match(p, /default-src 'self'/);
  assert.match(p, /object-src 'none'/);
  assert.match(p, /report-uri \/csp-report/);
  assert.doesNotMatch(p, /script-src[^;]*'unsafe-inline'/);
  assert.doesNotMatch(p, /script-src[^;]*\*/);
});
