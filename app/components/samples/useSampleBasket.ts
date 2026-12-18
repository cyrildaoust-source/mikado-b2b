import { useCallback, useEffect, useState } from "react";
import { useFetcher } from "react-router";
import type { SampleItemInput } from "../../domain/samples";
import { clearSelection, readSelection } from "../../lib/selection";

// Panier d'échantillons en base (audit architecte, constat 11, 15/12/2026).

export const URL_PANIER = "/app/echantillons/panier";

export type Result = { ok?: boolean; error?: string; sent?: string; added?: string };

export type Basket = { userId: number; items: SampleItemInput[]; version: string };

export const blank = { delivery: "magasin", project: "", before: "", note: "" };

// Le panier est partagé, le texte en cours de saisie reste propre au compte et à l'onglet.
function useSampleDraft(userId: number | undefined) {
  const key = userId ? `mikado-echantillons:${userId}` : null;
  const [savedDraft, setDraft] = useState<{ key: string; value: typeof blank }>();
  const draft = savedDraft?.key === key ? savedDraft.value : undefined;
  // Le serveur ne connaît pas la saisie de cet onglet. La restaurer après
  // l’hydratation pour garder la même remise cochée au premier rendu.
  useEffect(() => {
    if (!key) return;
    try {
      const saved = new URLSearchParams(sessionStorage.getItem(key) ?? "");
      const value = {
        delivery: saved.get("delivery") === "envoi" ? "envoi" : "magasin",
        project: saved.get("project") ?? "",
        before: saved.get("before") ?? "",
        note: saved.get("note") ?? "",
      };
      setDraft({ key, value });
    } catch {
      setDraft({ key, value: blank });
    }
  }, [key]);

  function save(next: typeof blank) {
    if (!key) return;
    setDraft({ key, value: next });
    try {
      if (next === blank) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, new URLSearchParams(next).toString());
    } catch {
      // Si le stockage est bloqué, le brouillon reste en mémoire à la fermeture du panneau.
    }
  }

  return { draft: draft ?? blank, ready: draft !== undefined, save };
}

/** La fiche charge le panier séparément. La page Sélection le reçoit de son loader. */
export function useSampleBasket() {
  const list = useFetcher<Basket>({ key: "panier-echantillons" });
  const refresh = useCallback(() => list.load(URL_PANIER), [list.load]);
  useEffect(() => {
    if (list.state === "idle" && !list.data) refresh();
  }, []);

  return useBasketActions({ current: list.data, loading: list.state !== "idle", refresh });
}

/** Une seule source de données par écran, revalidée par React Router après écriture. */
export function useBasketActions({ current, loading, refresh }: {
  current: Basket | undefined;
  loading: boolean;
  refresh: () => void;
}) {
  const write = useFetcher<Result>();
  // Une reprise tardive ne doit pas annuler un ajout lancé entre-temps.
  const migration = useFetcher<Result>();
  const draft = useSampleDraft(current?.userId);
  const [selectionReady, setSelectionReady] = useState(false);
  const pending = write.state !== "idle" || loading || migration.state !== "idle";
  useEffect(() => {
    if (pending) return;

    const resume = () => {
      if (document.visibilityState === "visible") refresh();
    };

    document.addEventListener("visibilitychange", resume);

    return () => document.removeEventListener("visibilitychange", resume);
  }, [pending, refresh]);
  useEffect(() => {
    let active = true;

    void readSelection().then(async (old) => {
      if (!active) return;
      // Un retrait avant la fin de la reprise réintroduirait la finition.
      if (old.length) {
        await migration.submit(
          { intent: "import", items: JSON.stringify(old) },
          { method: "post", action: URL_PANIER },
        );
      }

      if (active) setSelectionReady(true);
    });

    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (migration.state === "idle" && migration.data?.ok) clearSelection();
  }, [migration.state, migration.data]);

  return {
    ...draft,
    ready: draft.ready && selectionReady,
    current,
    items: current?.items ?? null,
    pending,
    refresh,
    error: write.data?.error,
    add: (item: SampleItemInput) =>
      write.submit({ intent: "add", item: JSON.stringify(item) }, { method: "post", action: URL_PANIER }),
    remove: (variantId: string) =>
      write.submit({ intent: "remove", variant: variantId }, { method: "post", action: URL_PANIER }),
  };
}
