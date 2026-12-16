import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import db from "../../app/db.server";
import {
  acceptInvite,
  changePassword,
  completePasswordReset,
  createInvite,
  currentUser,
  findInvite,
  hashPassword,
  login,
  requestPasswordReset,
  RESET,
  startSession,
  switchToAdmin,
  switchToArchitect,
} from "../../app/services/auth.server";
import {
  CommitRefused,
  IdentityPending,
  requireCommitRight,
  requireVerifiedIdentity,
} from "../../app/services/identity.server";
import { setMailTransport } from "../../app/services/mail.server";

process.env.SESSION_SECRET ||= "s".repeat(40);
process.env.SHOPIFY_APP_URL = "https://pro.example";
process.env.SUPABASE_URL = "https://testproject.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
RESET.minResponseMs = 0;

const request = (cookie = "") => new Request("https://pro.example/app", { headers: { cookie } });
const session = (response: Response | null) => {
  assert.ok(response);
  assert.equal(response.status, 302);
  return request(response.headers.get("set-cookie")!.split(";")[0]);
};

function goTrue(t: TestContext, email: string) {
  process.env.MIKADO_BACKEND = "supabase";
  const user = { id: randomUUID(), email, user_metadata: { role: "admin" } };
  const auth = { user, password: "mot-de-passe-distant", offline: false, creates: 0, updates: 0 };
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    assert.equal(url.origin, process.env.SUPABASE_URL);
    if (auth.offline) return new Response(null, { status: 503 });
    if (req.method === "POST" && url.pathname === "/auth/v1/token") {
      assert.equal(url.searchParams.get("grant_type"), "password");
      const body = await req.json();
      if (body.email !== email || body.password !== auth.password)
        return Response.json({ error_code: "invalid_credentials" }, { status: 400 });
      return Response.json({ user, access_token: "access-test", refresh_token: "refresh-test" });
    }
    if (req.method === "POST" && url.pathname === "/auth/v1/admin/users") {
      const body = await req.json();
      assert.equal(body.email, email);
      assert.equal(body.email_confirm, true);
      auth.password = body.password;
      auth.creates++;
    } else {
      assert.equal(url.pathname, `/auth/v1/admin/users/${user.id}`);
      if (req.method === "PUT") {
        auth.password = (await req.json()).password;
        auth.updates++;
      } else assert.equal(req.method, "GET");
    }
    return Response.json(user);
  });
  return auth;
}

test("Supabase refuse les anciens cookies et mots de passe locaux, même en cas de panne", async (t) => {
  delete process.env.MIKADO_BACKEND;
  const email = "bascule@auth.test";
  const old = "ancien-mot-de-passe";
  const u = await db.user.create({ data: { email, name: "Ana", passwordHash: await hashPassword(old) } });
  const local = session(await startSession(request(), u.id, "/app"));
  assert.equal((await currentUser(local))?.id, u.id);
  const auth = goTrue(t, email);
  assert.equal(await login(request(), email, old, "/app"), null);
  assert.equal(await login(request(), email, auth.password, "/app"), null);
  await db.user.update({ where: { id: u.id }, data: { supabaseId: auth.user.id } });
  assert.equal(await currentUser(local), null);
  assert.equal(await login(request(), email, old, "/app"), null);
  auth.offline = true;
  await assert.rejects(login(request(), email, old, "/app"), /indisponible/);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: u.id } })).lastLoginAt, null);
});

test("la connexion exige le bon UUID et le bon e-mail et conserve les droits Mikado", async (t) => {
  const email = "droits@auth.test";
  const auth = goTrue(t, email);
  const supabaseId = auth.user.id;
  const u = await db.user.create({
    data: { email, name: "Léa", supabaseId, canCommit: false, identityVerifiedAt: null },
  });
  const connect = () => login(request(), email, auth.password, "/app");
  auth.user.id = randomUUID();
  assert.equal(await connect(), null);
  auth.user.id = supabaseId;
  auth.user.email = "autre@auth.test";
  assert.equal(await connect(), null);
  auth.user.email = email;
  const signedIn = session(await connect());
  const me = await currentUser(signedIn);
  assert.equal(me?.id, u.id);
  assert.equal(me?.role, "architect");
  await assert.rejects(requireCommitRight(u.id), CommitRefused);
  await assert.rejects(requireVerifiedIdentity(u.id), IdentityPending);
  await db.user.update({ where: { id: u.id }, data: { supabaseId: randomUUID() } });
  assert.equal(await currentUser(signedIn), null);
});

test("invitation puis récupération Supabase à usage unique et révocation des sessions", async (t) => {
  const email = "invitation@auth.test";
  const auth = goTrue(t, email);
  const u = await db.user.create({ data: { email, name: "Noé" } });
  const invite = await createInvite(u.id);
  const first = "premier-mot-de-passe";
  assert.equal(await acceptInvite(invite, first), u.id);
  await assert.rejects(acceptInvite(invite, "deuxieme-tentative"), /plus valable/);
  assert.equal(auth.creates, 1);
  const linked = await db.user.findUniqueOrThrow({ where: { id: u.id } });
  assert.equal(linked.supabaseId, auth.user.id);
  assert.equal(linked.passwordHash, null);
  const initial = session(await login(request(), email, first, "/app"));
  let token = "";
  setMailTransport(async (mail) => {
    assert.deepEqual(mail.to, [email]);
    token = mail.text.match(/nouveau-mot-de-passe\/(\S+)/)![1];
    return { sent: true, id: "reset-test" };
  });
  t.after(() => setMailTransport(null));
  await requestPasswordReset(request(), email);
  const next = "apres-recuperation";
  assert.equal(await completePasswordReset(token, next), u.id);
  await assert.rejects(completePasswordReset(token, "deuxieme-tentative"), /plus valable/);
  assert.equal(auth.updates, 1);
  assert.equal(await currentUser(initial), null);
  const afterReset = session(await login(request(), email, next, "/app"));
  const fresh = session(await changePassword(afterReset, u.id, next, "mot-de-passe-modifie"));
  assert.equal(auth.updates, 2);
  assert.equal(await currentUser(afterReset), null);
  assert.equal((await currentUser(fresh))?.id, u.id);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash, null);
});

test("après une panne Auth, l'invitation reste utilisable une seule fois même en parallèle", async (t) => {
  const email = "reprise@auth.test";
  const auth = goTrue(t, email);
  const u = await db.user.create({ data: { email, name: "Chloé" } });
  const invite = await createInvite(u.id);
  auth.offline = true;
  await assert.rejects(acceptInvite(invite, "premier-mot-de-passe"), /indisponible/);
  assert.ok(await findInvite(invite));
  auth.offline = false;
  const attempts = await Promise.allSettled([
    acceptInvite(invite, "nouveau-mot-de-passe"),
    acceptInvite(invite, "autre-mot-de-passe"),
  ]);
  assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
  assert.equal(auth.creates, 1);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: u.id } })).sessionVersion, 1);
});

test("la vue architecte de l'administrateur reste liée aux deux identités Supabase", async (t) => {
  const email = "chef@auth.test";
  process.env.ADMIN_EMAIL = email;
  const auth = goTrue(t, email);
  const admin = await db.user.create({
    data: { email, name: "Mikado", role: "admin", supabaseId: auth.user.id },
  });
  const architect = await db.user.create({
    data: { email: "chef+architecte@auth.test", name: "Mikado", supabaseId: randomUUID() },
  });
  const original = session(await login(request(), email, auth.password, "/app"));
  const asArchitect = session(await switchToArchitect(original, admin.id));
  assert.equal((await currentUser(asArchitect))?.id, architect.id);
  const restored = session(await switchToAdmin(asArchitect));
  assert.equal((await currentUser(restored))?.id, admin.id);
  await db.user.update({ where: { id: admin.id }, data: { supabaseId: randomUUID() } });
  assert.equal(await currentUser(asArchitect), null);
  assert.equal(await currentUser(restored), null);
});

test("une activation ne peut remplacer une identité ni reprendre un UUID déjà rattaché", async (t) => {
  const email = "collision@auth.test";
  const auth = goTrue(t, email);
  const existing = await db.user.create({
    data: { email: "existant@auth.test", name: "Lien initial", supabaseId: auth.user.id },
  });
  const invited = await db.user.create({ data: { email, name: "Nouvelle invitation" } });
  const token = await createInvite(invited.id);
  await assert.rejects(acceptInvite(token, "mot-de-passe-valable"));
  const first = await db.user.findUniqueOrThrow({ where: { id: existing.id } });
  assert.equal(first.supabaseId, auth.user.id);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: invited.id } })).supabaseId, null);

  const anotherId = randomUUID();
  await db.user.update({ where: { id: invited.id }, data: { supabaseId: anotherId } });
  await assert.rejects(acceptInvite(token, "autre-mot-de-passe"), /plus valable/);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: invited.id } })).supabaseId, anotherId);
  assert.equal(auth.updates, 0);
  assert.equal(auth.creates, 1);
});
