import type { ClientActionFunctionArgs, ShouldRevalidateFunctionArgs } from "react-router";

export const CONNECTION_LOST =
  "La connexion a été interrompue. Votre saisie est conservée : réessayez.";

export function isNetworkError(e: unknown) {
  return (
    e instanceof TypeError ||
    (e instanceof Error &&
      /failed to fetch|network|load failed|fetch failed/i.test(e.message))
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
    return (await serverAction()) as T;
  } catch (e) {
    if (isNetworkError(e))
      return { ok: false, error: CONNECTION_LOST, offline: true, intent };
    throw e;
  }
}

export function skipRevalidateWhenOffline({
  actionResult,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (actionResult && typeof actionResult === "object" && "offline" in actionResult) return false;
  return defaultShouldRevalidate;
}
