import type { ActionFunctionArgs } from "react-router";
import { isStandalone } from "../services/mode.server";
import { assertSameOrigin, currentUser } from "../services/auth.server";
import { readPing, recordPing, tracked } from "../services/activity.server";

/**
 * Signal du suivi d'usage, envoyé par l'onglet d'une architecte : page
 * ouverte, présence (une fois par minute, onglet visible) ou page d'erreur.
 * Toujours 204 : le suivi ne gêne jamais le travail.
 */
export async function loader() {
  return new Response(null, { status: 404 });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!isStandalone() || request.method !== "POST")
    return new Response(null, { status: 204 });
  assertSameOrigin(request);
  const user = await currentUser(request);
  if (!tracked(user)) return new Response(null, { status: 204 });
  const ping = readPing(await request.json().catch(() => null));
  if (ping)
    await recordPing(
      user!.id,
      ping,
      request.headers.get("user-agent") || "",
    ).catch(() => null);
  return new Response(null, { status: 204 });
}
