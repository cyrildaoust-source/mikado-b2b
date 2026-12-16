import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { ensurePrivateBucket, readFile, storeFile } from "../app/services/object-storage.server";
import { checkFile, storageFields } from "../scripts/migrate-storage";

const config = {
  MIKADO_BACKEND: "supabase",
  SUPABASE_URL: "https://testproject.supabase.co",
  SUPABASE_BUCKET: "test-files",
  SUPABASE_SECRET_KEY: "sb_secret_test",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  VERCEL_ENV: "development",
};

const bytes = new Uint8Array([0, 1, 123, 255]);
const mime = "application/pdf";
const hash = createHash("sha256").update(bytes).digest("hex");
const path = `v1/revision/${hash}`;
const api = `${config.SUPABASE_URL}/storage/v1`;

function storage(t: TestContext, object: (request: Request) => Response, isPublic = false) {
  Object.assign(process.env, config);

  return t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);

    if (request.url === `${api}/bucket/test-files`) {
      return Response.json({ id: "test-files", public: isPublic });
    }

    return object(request);
  });
}

test("les octets en base restent lisibles avant et pendant la migration, sans requête réseau", async (t) => {
  const http = storage(t, () => new Response(null, { status: 500 }));
  process.env.MIKADO_BACKEND = "postgres";
  assert.deepEqual(await storeFile("revision", bytes, mime), { bytes, path: null });
  assert.deepEqual(await readFile(bytes, null), bytes);
  assert.equal(await readFile(null, null), null);
  await assert.rejects(readFile(null, path));
  process.env.MIKADO_BACKEND = "supabase";
  assert.deepEqual(await readFile(bytes, null), bytes);
  assert.equal(http.mock.callCount(), 0);
});

test("le fichier est privé et immuable, y compris si un autre envoi a déjà créé l’objet", async (t) => {
  const requests: Request[] = [];
  let posts = 0;
  storage(t, (request) => {
    requests.push(request);

    if (request.method === "GET") return new Response(bytes);
    posts++;

    if (posts === 2) return Response.json({ error: "Duplicate" }, { status: 400 });

    if (posts === 3) return new Response(null, { status: 409 });

    return Response.json({});
  });

  for (let n = 0; n < 3; n++) {
    assert.deepEqual(await storeFile("revision", bytes, mime), { bytes: null, path });
  }

  assert.deepEqual(await readFile(null, path), bytes);
  assert.deepEqual(requests.map((r) => r.method), ["POST", "GET", "POST", "GET", "POST", "GET", "GET"]);

  for (const request of requests) {
    assert.equal(request.headers.get("apikey"), config.SUPABASE_SECRET_KEY);
    assert.equal(request.headers.get("authorization"), null);
    assert.equal(request.redirect, "error");

    if (request.method === "POST") {
      assert.equal(request.url, `${api}/object/test-files/${path}`);
      assert.equal(request.headers.get("x-upsert"), "false");
      assert.equal(request.headers.get("content-type"), mime);
      assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
    } else assert.equal(request.url, `${api}/object/authenticated/test-files/${path}`);
  }
});

test("aucun envoi vers un bucket public, aucun appel vers un chemin libre", async (t) => {
  const http = storage(t, () => new Response(bytes), true);

  for (const invalid of ["", "../logo", `/${path}`, `${path}?q`, `v1/%2e%2e/${hash}`, "https://example.com/"]) {
    await assert.rejects(readFile(null, invalid), /Chemin/);
  }

  await assert.rejects(storeFile("../revision", bytes, mime), /Catégorie/);
  assert.equal(http.mock.callCount(), 0);
  await assert.rejects(storeFile("revision", bytes, mime), /privé/);
  await assert.rejects(readFile(null, path), /privé/);
  assert.equal(http.mock.callCount(), 2);
});

test("seule la préparation crée un bucket manquant et elle contrôle ensuite sa confidentialité", async (t) => {
  Object.assign(process.env, config);
  const requests: Request[] = [];
  let reply = () => Response.json({ statusCode: "404" }, { status: 400 });
  let visibility = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);

    if (request.method === "GET") return reply();
    reply = () => Response.json({ id: "test-files", public: visibility });

    return Response.json({ name: "test-files" });
  });
  await assert.rejects(ensurePrivateBucket(false), /absent/);
  assert.equal(requests.length, 1);
  await ensurePrivateBucket(true);
  await ensurePrivateBucket(true);
  assert.deepEqual(requests.map((r) => r.method), ["GET", "GET", "POST", "GET", "GET"]);
  const create = requests[2];
  assert.equal(create.url, `${api}/bucket`);
  assert.equal(create.headers.get("content-type"), "application/json");
  assert.deepEqual(await create.json(), { id: "test-files", name: "test-files", public: false });
  visibility = true;
  reply = () => new Response(null, { status: 404 });
  await assert.rejects(ensurePrivateBucket(true), /privé/);
  assert.equal(requests.length, 8);
  await assert.rejects(ensurePrivateBucket(true), /privé/);
  reply = () => Response.json({ statusCode: 403 }, { status: 400 });
  await assert.rejects(ensurePrivateBucket(true), /privé/);
  assert.equal(requests.length, 10);
});

test("un fichier différent, absent ou illisible ne remplace jamais le document attendu", async (t) => {
  let response = () => new Response("altéré");
  storage(t, (request) => request.method === "POST" ? new Response(null, { status: 409 }) : response());
  await assert.rejects(storeFile("revision", bytes, mime), /empreinte/);
  await assert.rejects(readFile(null, path), /empreinte/);
  await assert.rejects(readFile(new Uint8Array([1]), path), /empreinte/);
  response = () => new Response(null, { status: 404 });
  await assert.rejects(readFile(null, path), /indisponible/);
  response = () => { throw Error(config.SUPABASE_SECRET_KEY); };

  await assert.rejects(readFile(null, path), { message: "Le stockage privé est indisponible." });
});

test("la migration couvre toutes les colonnes Prisma de type Bytes et leurs clés", () => {
  const fields: string[] = [];

  for (const model of Prisma.dmmf.datamodel.models) {
    for (const column of model.fields) {
      if (column.type !== "Bytes") continue;
      fields.push(`${model.name}.${column.name}`);
      const field = storageFields.find((f) => f.model === model.name && f.bytes === column.name);
      assert.ok(field);
      assert.ok(model.fields.some((f) => f.name === field.key && f.isId));
      assert.ok(model.fields.some((f) => f.name === `${field.bytes}Path` && f.type === "String"));

      if (field.mime) assert.ok(model.fields.some((f) => f.name === field.mime));
    }
  }

  assert.deepEqual(storageFields.map((f) => `${f.model}.${f.bytes}`).sort(), fields.sort());
});

test("la vérification seule ne crée rien et la reprise relit le fichier sans l’écraser", async (t) => {
  let posts = 0;
  storage(t, (request) => {
    if (request.method === "POST") posts++;

    return new Response(bytes);
  });
  const row = { id: 1, bytes, mime, path: null };
  const size = bytes.byteLength;
  assert.deepEqual(await checkFile("revision", row, "--verify"), { path: null, size });
  assert.equal(posts, 0);
  assert.deepEqual(await checkFile("revision", row, "--apply"), { path, size });
  assert.deepEqual(await checkFile("revision", { ...row, path }, "--apply"), { path, size });
  const migrated = { ...row, path, bytes: null };
  assert.deepEqual(await checkFile("revision", migrated, "--apply"), { path, size });
  assert.deepEqual(await checkFile("quotedecision", migrated, "--verify"), { path, size });
  await assert.rejects(checkFile("revision", { ...row, bytes: null }, "--verify"), /absent/);
  assert.equal(posts, 1);
});

test("la commande de migration refuse une URL hors Supabase avant tout accès et masque les identifiants", () => {
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate-storage.ts", "--apply"], {
    encoding: "utf8",
    env: {
      ...process.env,
      ...config,
      DATABASE_URL: "postgresql://postgres:secret-test@db.testproject.supabase.co/postgres?sslmode=require",
      DATABASE_URL_UNPOOLED: "postgresql://postgres:secret-test@source.example.test/postgres?sslmode=require",
    },
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Migration refusée/);
  assert.doesNotMatch(result.stdout + result.stderr, /secret-test|sb_secret_test|source.example/);
});
