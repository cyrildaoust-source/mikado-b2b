import assert from "node:assert/strict";
import type { TestContext } from "node:test";

export function storage(t: TestContext) {
  const settings = {
    MIKADO_BACKEND: "supabase",
    SUPABASE_URL: "https://testproject.supabase.co",
    SUPABASE_SECRET_KEY: "sb_secret_test",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_BUCKET: "test-files",
  };

  for (const [key, value] of Object.entries(settings)) {
    const initial = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (initial === undefined) delete process.env[key];
      else process.env[key] = initial;
    });
  }

  const objects = new Map<string, ArrayBuffer>();

  return t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    assert.equal(url.origin, settings.SUPABASE_URL);
    assert.equal(req.headers.get("apikey"), settings.SUPABASE_SECRET_KEY);

    if (url.pathname === "/storage/v1/bucket/test-files")
      return Response.json({ id: settings.SUPABASE_BUCKET, public: false });

    if (req.method === "POST") {
      assert.match(url.pathname, /^\/storage\/v1\/object\/test-files\//);
      const path = url.pathname.slice("/storage/v1/object/test-files/".length);
      assert.equal(req.headers.get("x-upsert"), "false");

      if (objects.has(path)) return new Response(null, { status: 409 });
      objects.set(path, await req.arrayBuffer());

      return Response.json({});
    }

    assert.equal(req.method, "GET");
    assert.match(url.pathname, /^\/storage\/v1\/object\/authenticated\/test-files\//);
    const data = objects.get(url.pathname.slice("/storage/v1/object/authenticated/test-files/".length));

    return data ? new Response(data) : new Response(null, { status: 404 });
  });
}
