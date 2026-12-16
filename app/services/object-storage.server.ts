import { createHash } from "node:crypto";
import { z } from "zod";
import { supabaseConfig, supabaseEnabled } from "./supabase-config.server";

type Bytes = Uint8Array<ArrayBuffer>;

const objectPath = /^v1\/[a-z][a-z0-9-]{0,62}\/([a-f0-9]{64})$/;
const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const unavailable = () => Error("Le stockage privé est indisponible.");
const corrupt = () => Error("Le contenu du fichier ne correspond pas à son empreinte.");

async function privateBucket(create = false) {
  const { url, bucket, secretKey } = supabaseConfig();

  async function request(route: string, upload?: { data: Bytes | string; mime: string }) {
    try {
      const headers = new Headers({ apikey: secretKey });

      if (secretKey.startsWith("eyJ")) headers.set("Authorization", `Bearer ${secretKey}`);

      if (upload) {
        headers.set("Content-Type", upload.mime);

        if (route.startsWith("object/")) headers.set("x-upsert", "false");
      }

      return await fetch(`${url}/storage/v1/${route}`, {
        method: upload ? "POST" : "GET",
        headers,
        body: upload?.data,
        signal: AbortSignal.timeout(60_000),
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw unavailable();
    }
  }

  async function inspect() {
    const info = await request(`bucket/${bucket}`);
    const metadata = await info.json().catch(() => null);
    const expected = z.object({ id: z.literal(bucket), public: z.literal(false) });
    const missing = z.object({ statusCode: z.union([z.literal(404), z.literal("404")]) });

    if (info.status === 404 || (info.status === 400 && missing.safeParse(metadata).success))
      return "missing";

    if (info.ok && expected.safeParse(metadata).success) return "private";
    throw Error("Impossible de confirmer que le bucket est privé.");
  }

  if ((await inspect()) === "missing") {
    if (!create) throw Error("Bucket privé absent.");

    const result = await request("bucket", {
      data: JSON.stringify({ id: bucket, name: bucket, public: false }),
      mime: "application/json",
    });

    await result.body?.cancel().catch(() => undefined);

    if (!result.ok && result.status !== 409) throw unavailable();

    if ((await inspect()) !== "private") throw unavailable();
  }

  return {
    async put(path: string, data: Bytes, mime: string) {
      const response = await request(`object/${bucket}/${path}`, { data, mime });

      // Selon la version de Storage, un doublon renvoie HTTP 409 ou 400 avec « Duplicate ».
      if (response.status === 400) {
        const duplicate = z.object({ error: z.literal("Duplicate") });

        if (duplicate.safeParse(await response.json().catch(() => null)).success) return;
      }

      if (!response.bodyUsed) await response.body?.cancel().catch(() => undefined);

      if (!response.ok && response.status !== 409) throw unavailable();
    },
    async get(path: string, expectedDigest: string) {
      const response = await request(`object/authenticated/${bucket}/${path}`);

      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw unavailable();
      }

      const body = await response.arrayBuffer().catch(() => null);

      if (!body) throw unavailable();
      const data = new Uint8Array(body);

      if (digest(data) !== expectedDigest) throw corrupt();

      return data;
    },
  };
}

export async function ensurePrivateBucket(create: boolean): Promise<void> {
  await privateBucket(create);
}

export async function storeFile(
  kind: string,
  data: Uint8Array,
  mime: string,
): Promise<{ bytes: Bytes | null; path: string | null }> {
  const bytes = new Uint8Array(data);

  if (!supabaseEnabled()) return { bytes, path: null };
  const sha = digest(bytes);
  const path = `v1/${kind}/${sha}`;

  if (!objectPath.test(path)) throw Error("Catégorie de fichier invalide.");
  const storage = await privateBucket();
  await storage.put(path, bytes, mime);
  await storage.get(path, sha);

  return { bytes: null, path };
}

export async function readFile(bytes: Uint8Array | null, path: string | null): Promise<Bytes | null> {
  if (path === null) return bytes === null ? null : new Uint8Array(bytes);
  const sha = objectPath.exec(path)?.[1];

  if (!sha) throw Error("Chemin de fichier invalide.");

  if (bytes && digest(bytes) !== sha) throw corrupt();

  if (!supabaseEnabled()) {
    if (bytes) return new Uint8Array(bytes);
    throw unavailable();
  }

  return (await privateBucket()).get(path, sha);
}
