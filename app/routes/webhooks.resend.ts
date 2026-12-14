import type { ActionFunctionArgs } from "react-router";
import { applyMailEvent, verifyResendSignature } from "../services/mail-events.server";

/** Événements de remise Resend (constat 91). Signature obligatoire. */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const body = await request.text();
  if (body.length > 100_000) return new Response(null, { status: 413 });
  if (!verifyResendSignature(request.headers, body)) return new Response(null, { status: 401 });
  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  // SAFETY: la signature Svix vient d'être vérifiée : l'événement suit le format de Resend.
  const result = await applyMailEvent(event as Parameters<typeof applyMailEvent>[0]);
  return Response.json({ result });
}

export const loader = () => new Response(null, { status: 405 });
