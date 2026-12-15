import { promises as dns } from "node:dns";
import { errorFields } from "../domain/fields";

export async function mailDomainExists(email: string, timeoutMs = 3000): Promise<boolean> {
  const domain = email.split("@")[1]?.trim().toLowerCase();
  if (!domain) return false;
  const missing = (cause: unknown) =>
    ["ENOTFOUND", "ENODATA"].includes(errorFields(cause).code);
  const check = async () => {
    try {
      const mx = await dns.resolveMx(domain);
      if (mx.some((r) => r.exchange && r.exchange !== ".")) return true;
    } catch (e) {
      if (!missing(e)) return true;
    }
    // Sans MX, le courrier va à l'adresse du domaine (RFC 5321).
    try {
      return (await dns.resolve(domain)).length > 0;
    } catch (e) {
      return !missing(e);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((ok) => {
    timer = setTimeout(() => ok(true), timeoutMs);
  });
  try {
    return await Promise.race([check(), late]);
  } finally {
    clearTimeout(timer);
  }
}
