// Constats 80 et 100 : demande du PDF d'une version, sortie de l'éditeur pour
// être testée seule. Un 202 veut dire « en préparation » : on attend l'état
// du rendu, puis on redemande le document figé.
import { KeyedError } from "./keyed-error";

type Deps = {
  fetch: typeof fetch;
  wait: (ms: number) => Promise<void>;
  onWait?: (message: string) => void;
  tries?: number;
  every?: number;
};

export async function fetchPdf(quoteId: number, version: number, d: Deps): Promise<Blob> {
  // Le navigateur refuse d’appeler window.fetch avec d comme valeur de this.
  const { fetch } = d;
  const ask = () =>
    fetch(`/app/quotes/${quoteId}/pdf`, {
      method: "POST",
      body: new URLSearchParams({ version: String(version) }),
    });
  let r = await ask();
  for (let n = 0; r.status === 202 && n < (d.tries ?? 30); n++) {
    d.onWait?.("Le PDF est en préparation…");
    await d.wait(d.every ?? 3000);
    const st = await fetch(`/app/quotes/${quoteId}/pdf?version=${version}`)
      .then((x) => x.json())
      .catch(() => null);
    if (st?.state === "rendering") continue;
    r = await ask();
  }
  if (r.status === 202) throw Error("Le PDF est toujours en préparation. Réessayez dans une minute.");
  if (!r.ok) {
    const body = await r.json().catch(() => null);
    throw new KeyedError(body?.message || "PDF indisponible", body?.vars);
  }
  return r.blob();
}
