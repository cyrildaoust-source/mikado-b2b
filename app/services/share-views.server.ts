import { currentUser } from "./auth.server";

/**
 * Constat 22 : une ouverture comptée est une ouverture du lien, pas une lecture
 * identifiée. On écarte ce qui n'est sûrement pas le client : un aperçu de lien
 * (messagerie, réseau social, antivirus de messagerie), un préchargement du
 * navigateur, une requête HEAD, et l'ouverture par un compte Mikado Pro
 * connecté (aperçu interne). Seul le chargement de la page compte : une
 * relecture des données après l'accord (requête « .data ») n'est pas une
 * nouvelle ouverture. Le reste est compté sans savoir qui lit.
 */
const BOT =
  /bot\b|crawler|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype|linkedin|twitter|pinterest|embedly|outlook|microsoft office|ms-office|safelinks|proofpoint|mimecast|barracuda|headless|python-requests|curl\/|wget|go-http-client|okhttp|axios|node-fetch|undici/i;

export function notAnOpening(request: Request) {
  if (request.method !== "GET") return true;
  if (new URL(request.url).pathname.endsWith(".data")) return true;
  const purpose = `${request.headers.get("sec-purpose") ?? ""} ${request.headers.get("purpose") ?? ""} ${request.headers.get("x-moz") ?? ""}`;
  if (/prefetch|prerender/i.test(purpose)) return true;
  const ua = request.headers.get("user-agent") ?? "";
  return !ua || BOT.test(ua);
}

export async function countsAsOpening(request: Request) {
  if (notAnOpening(request)) return false;
  return !(await currentUser(request));
}
