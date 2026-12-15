import { z } from "zod";
import type { ClientActionFunctionArgs, ShouldRevalidateFunctionArgs } from "react-router";

export const CONNECTION_LOST =
  "La connexion a été interrompue. Votre saisie est conservée : réessayez.";

/** Erreur du navigateur quand la requête ne part pas ou ne revient pas. */
export function isNetworkError(cause: unknown) {
  return (
    cause instanceof TypeError ||
    (cause instanceof Error &&
      /failed to fetch|network|load failed|fetch failed/i.test(cause.message))
  );
}

export async function keepFormOnNetworkError<T>({
  request,
  serverAction,
}: ClientActionFunctionArgs): Promise<
  T | { ok: false; error: string; offline: true; intent: string }
> {
  const intent = String(
    (await request.clone().formData().catch(() => null))?.get("intent") ?? "",
  );
  try {
    // SAFETY: serverAction est l'action typée T passée par l'appelant.
    return (await serverAction()) as T;
  } catch (e) {
    if (isNetworkError(e))
      return { ok: false, error: CONNECTION_LOST, offline: true, intent };
    throw e;
  }
}

/**
 * Constat 59 : après un envoi coupé par le réseau, ne pas relire la page
 * (la relecture échouerait aussi et ferait tomber l'éditeur sur l'écran
 * d'erreur). La saisie reste, avec sa copie locale.
 */
/** Réponse rendue par keepFormOnNetworkError quand l'envoi n'est pas parti. */
const offlineResult = z.object({ offline: z.literal(true) });

export function skipRevalidateWhenOffline({
  actionResult,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (offlineResult.safeParse(actionResult).success) return false;
  return defaultShouldRevalidate;
}
