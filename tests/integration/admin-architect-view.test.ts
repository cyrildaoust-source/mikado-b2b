import test from "node:test";
import assert from "node:assert/strict";
import { createCookie, RouterContextProvider } from "react-router";
import db from "../../app/db.server";
import { loader as connexion } from "../../app/routes/connexion";
import { currentUser, hashPassword, login, requireUser } from "../../app/services/auth.server";
import { requireAdmin } from "../../app/services/context.server";

process.env.SESSION_SECRET ||= "s".repeat(40);

process.env.ADMIN_EMAIL = "chef@vue.test";

const password = "mot-de-passe-long";

const req = (cookie = "") =>
  new Request("https://pro.example/app", {
    headers: { "x-real-ip": "10.9.0.1", cookie },
  });

const cookieOf = (r: Response) => r.headers.get("set-cookie")!.split(";")[0];

const redirectTo = (path: string) => (e: Response) =>
  e instanceof Response && e.status === 302 && e.headers.get("location") === path;

async function alreadyConnected(cookie: string, next?: string) {
  const url = new URL("https://pro.example/connexion");

  if (next) url.searchParams.set("suite", next);
  const request = new Request(url, { headers: { cookie } });

  return connexion({ request, url, pattern: "/connexion", params: {}, context: new RouterContextProvider() });
}

test("la connexion ouvre l’administration pour son titulaire et respecte les liens directs", async () => {
  const admin = await db.user.create({
    data: { email: "chef@vue.test", name: "Mikado Deco", role: "admin", passwordHash: await hashPassword(password) },
  });

  const welcome = await login(req(), admin.email, password);
  assert.ok(welcome);
  assert.equal(welcome.headers.get("location"), "/app/admin");
  const cookie = cookieOf(welcome);
  assert.equal((await currentUser(req(cookie)))?.id, admin.id);
  await assert.rejects(alreadyConnected(cookie), redirectTo("/app/admin"));
  await assert.rejects(alreadyConnected(cookie, "/app"), redirectTo("/app/admin"));

  const path = "/app/utilisateurs?compte=42#compte-42";
  const direct = await login(req(), admin.email, password, path);
  assert.equal(direct?.headers.get("location"), path);
  await assert.rejects(alreadyConnected(cookie, path), redirectTo(path));
  assert.equal(await db.user.count({ where: { email: { startsWith: "chef+", endsWith: "@vue.test" } } }), 0);
});

test("une ancienne vue architecte ou studio impose une connexion indépendante", async () => {
  process.env.ADMIN_EMAIL = "ancien@vue.test";
  const legacy = createCookie("__mikado_pro", { secrets: [process.env.SESSION_SECRET!] });
  const passwordHash = await hashPassword(password);

  const admin = await db.user.create({
    data: { email: "ancien@vue.test", name: "Ancien", role: "admin", passwordHash },
  });

  const shop = await db.user.create({
    data: { email: "shop@vue.test", name: "Boutique", house: true, passwordHash },
  });

  for (const house of [false, true]) {
    const account = await db.user.create({
      data: { email: `ancien+${house ? "studio" : "architecte"}@vue.test`, name: "Mikado", house, passwordHash },
    });

    const ordinary = { userId: account.id, v: account.sessionVersion, auth: "local" };

    const previous = await legacy.serialize({
      ...ordinary, admin: admin.id, av: admin.sessionVersion, adminAuth: "local",
    });

    assert.equal((await currentUser(req(await legacy.serialize(ordinary))))?.id, account.id);
    assert.equal(await currentUser(req(previous)), null);
    await assert.rejects(requireUser(req(previous)), redirectTo("/connexion?suite=%2Fapp"));

    const response = await login(req(previous), account.email, password, "/app");
    assert.ok(response);
    assert.equal(response.headers.get("location"), "/app");
    const me = await currentUser(req(cookieOf(response)));
    assert.ok(me);
    assert.equal(me.role, "architect");
    assert.equal(me.id, account.id);
    assert.equal(!!me.team?.includes(shop.id), house);
    assert.throws(() => requireAdmin({ user: me, demo: false, admin: null, actor: null, shop: "vue.test" }), { status: 403 });
  }

  const loginShop = await login(req(), shop.email, password);
  assert.ok(loginShop);
  assert.equal(loginShop.headers.get("location"), "/app");
  await assert.rejects(alreadyConnected(cookieOf(loginShop)), redirectTo("/app"));
});
