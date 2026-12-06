import test from "node:test";
import assert from "node:assert/strict";
import { notAnOpening } from "../app/services/share-views.server";

// Audit, constat 22 : seule une ouverture plausible du client compte.
const req = (headers: Record<string, string>, method = "GET", path = "/d/abc") =>
  new Request(`https://pro.test${path}`, { method, headers });
const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

test("navigateur du client : compté", () => {
  assert.equal(notAnOpening(req({ "user-agent": SAFARI })), false);
});

test("aperçus, préchargements, relectures : non comptés", () => {
  for (const ua of [
    "WhatsApp/2.23.20.0 A",
    "facebookexternalhit/1.1",
    "Slackbot-LinkExpanding 1.0",
    "TelegramBot (like TwitterBot)",
    "Mozilla/5.0 (compatible; Googlebot/2.1)",
    "Microsoft Office/16.0 (Windows NT 10.0; Microsoft Outlook 16.0)",
    "Mozilla/5.0 HeadlessChrome/120.0",
    "python-requests/2.31",
    "",
  ])
    assert.equal(notAnOpening(req({ "user-agent": ua })), true, ua);
  assert.equal(notAnOpening(req({ "user-agent": SAFARI }, "HEAD")), true);
  assert.equal(notAnOpening(req({ "user-agent": SAFARI, "sec-purpose": "prefetch;prerender" })), true);
  assert.equal(notAnOpening(req({ "user-agent": SAFARI, purpose: "prefetch" })), true);
  assert.equal(notAnOpening(req({ "user-agent": SAFARI }, "GET", "/d/abc.data")), true);
});
