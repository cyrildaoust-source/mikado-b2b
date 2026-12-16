import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { signedMoney, type QuoteState } from "../../domain/quote";
import { checkQuote, checkSummary, type QuoteCheck, type Snapshot } from "../../domain/quote-check";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";

type Payload = { snapshot?: Snapshot; checkedAt?: string; error?: string };
const payloadSchema = z.object({
  snapshot: z
    .record(
      z.string(),
      z.object({ sourcePrice: z.number(), sourceIncludesTax: z.boolean(), sourceVatRate: z.number().nullable() }).nullable(),
    )
    .optional(),
  checkedAt: z.string().optional(),
  error: z.string().optional(),
}) satisfies z.ZodType<Payload>;

export function useQuoteCheck(quoteId: number, state: QuoteState, enabled: boolean) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    setLoading(true);
    fetch(`/app/quotes/${quoteId}/verification`, { signal: ctrl.signal })
      .then(async (r) => {
        const parsed = payloadSchema.safeParse(await r.json().catch(() => ({})));
        const d: Payload = parsed.success ? parsed.data : {};
        setData(r.ok ? d : { error: d.error || "La vérification n’a pas pu se faire. Réessayez." });
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          setData({ error: "Connexion interrompue : la vérification n’a pas pu se faire." });
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [enabled, quoteId, tick]);
  const snapshot = data?.snapshot ?? null;
  const demoSkus = useMemo(
    () =>
      new Set(
        Object.keys(snapshot ?? {})
          .filter((k) => k.startsWith("sku:"))
          .map((k) => k.slice(4)),
      ),
    [snapshot],
  );
  const check = useMemo(
    () => (snapshot ? checkQuote(state, snapshot, demoSkus) : null),
    [state, snapshot, demoSkus],
  );
  return {
    check,
    snapshot,
    demoSkus,
    loading,
    error: data?.error ?? null,
    checkedAt: data?.checkedAt ?? null,
    refresh: () => setTick((n) => n + 1),
  };
}
export type QuoteCheckState = ReturnType<typeof useQuoteCheck>;

export function QuoteCheckBanner({
  check,
  onOpen,
}: {
  check: QuoteCheck | null;
  onOpen: () => void;
}) {
  const { t } = useT();
  if (!check || (!check.counts.price && !check.counts.gone)) return null;
  const tone = check.counts.gone ? "is-gone" : "is-price";
  return (
    <section className={`quote-check-banner ${tone}`} aria-label={t("Vérification du devis")}>
      <span className="quote-check-banner-dot" aria-hidden="true" />
      <p>
        <strong>{t("Le catalogue a changé depuis ce devis.")}</strong>{" "}
        <span>
          {capitalize(checkSummary(check))}
          {check.impact !== 0 &&
            t(" · {v1} HTVA sur le total", { v1: signedMoney(check.impact) })}
          .
        </span>
      </p>
      <Button type="button" onClick={onOpen}>
        {t("Vérifier le devis")}
      </Button>
    </section>
  );
}

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
