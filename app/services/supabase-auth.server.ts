import { z } from "zod";
import { supabaseConfig } from "./supabase-config.server";

const identity = z.object({ id: z.uuid(), email: z.string().min(1) });
const grant = z.object({ user: identity, access_token: z.string().min(1) });
const unavailable = () => Error("Le service de connexion est momentanément indisponible.");
const canonical = (email: string) => email.trim().toLowerCase();
const passwordGrant = "/token?grant_type=password";
type AuthBody = {
  email?: string;
  password: string;
  email_confirm?: true;
  app_metadata?: { mikado_import: string };
};

async function authRequest(
  path: string,
  method: "GET" | "POST" | "PUT",
  body?: AuthBody,
) {
  const { url, publishableKey, secretKey } = supabaseConfig();
  const login = path === passwordGrant;
  const key = login ? publishableKey : secretKey;
  const headers = new Headers({ apikey: key, "Content-Type": "application/json" });
  if (key.startsWith("eyJ")) headers.set("Authorization", `Bearer ${key}`);
  try {
    const options: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(6000),
      redirect: "error",
      cache: "no-store",
    };
    if (body) options.body = JSON.stringify(body);
    const response = await fetch(`${url}/auth/v1${path}`, options);
    if (login && [400, 401, 403, 422].includes(response.status)) return null;
    if (!response.ok) throw unavailable();
    return await response.json();
  } catch {
    throw unavailable();
  }
}

export async function createSupabaseIdentity(
  email: string,
  password: string,
  migrationId?: string,
): Promise<string> {
  const address = canonical(email);
  const created = identity.safeParse(await authRequest("/admin/users", "POST", {
    email: address,
    password,
    email_confirm: true,
    app_metadata: migrationId ? { mikado_import: migrationId } : undefined,
  }));
  if (!created.success || canonical(created.data.email) !== address) throw unavailable();
  return created.data.id;
}

type Account = { supabaseId: string; email: string };

function matches(account: Account, user: z.infer<typeof identity>) {
  return account.supabaseId === user.id && canonical(account.email) === canonical(user.email);
}

export async function verifySupabasePassword(account: Account, password: string) {
  const result = await authRequest(passwordGrant, "POST", {
    email: canonical(account.email),
    password,
  });
  if (result === null) return false;
  const parsed = grant.safeParse(result);
  if (!parsed.success) throw unavailable();
  return matches(account, parsed.data.user);
}

export async function updateSupabasePassword(account: Account, password: string) {
  if (!z.uuid().safeParse(account.supabaseId).success) throw unavailable();
  const path = `/admin/users/${account.supabaseId}`;
  const before = identity.safeParse(await authRequest(path, "GET"));
  if (!before.success || !matches(account, before.data)) throw unavailable();
  const after = identity.safeParse(await authRequest(path, "PUT", { password }));
  if (!after.success || !matches(account, after.data)) throw unavailable();
}
