import { screenIntl } from "../../i18n/core";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { z } from "zod";
import { money, signedMoney, totals, type QuoteState } from "../../domain/quote";
import {
  applyCheck,
  checkQuote,
  checkSummary,
  type CheckChoice,
  type CheckItem,
  type QuoteCheck,
  type Snapshot,
} from "../../domain/quote-check";
import { safeImage } from "../LegacyQuoteDocument";
import { sized } from "../catalog/image";
import { Modal } from "./Modal";
import { useT } from "../../i18n/react";

/**
 * Vérification du devis (Cyril, 10/12/2026, d'après l'audit d'OSC Pro) : ce
 * qui a changé au catalogue depuis que les articles sont entrés dans le devis.
 * Les prix sont relus à l'ouverture du devis ; le bandeau ne paraît que s'il y
 * a quelque chose à décider. La fenêtre montre les articles à jour, les prix
 * modifiés, les articles qui ne sont plus au catalogue et l'effet sur le total
 * HTVA ; le vendeur choisit pour chaque ligne, puis applique en un geste.
 */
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
  // Une lecture simple, hors des chargements de la page : un enregistrement
  // du devis ne relit pas le catalogue. Lecture à l'ouverture, puis sur
  // « Relire le catalogue » ou « Vérifier le devis ».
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

/** Bandeau au-dessus du devis : seulement quand un prix ou un article a changé. */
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
      <button type="button" className="primary" onClick={onOpen}>
        {t("Vérifier le devis")}
      </button>
    </section>
  );
}

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const roleLabel: Record<CheckItem["role"], string> = {
  retenu: "",
  alternative: "Alternative",
  option: "Option",
  "option-non-cochee": "Option non cochée",
};

export function QuoteCheckDialog({
  state,
  checker,
  locked,
  frozen,
  onApply,
  onReplace,
  onClose,
}: {
  state: QuoteState;
  checker: QuoteCheckState;
  /** Devis en lecture seule : la fenêtre montre, sans rien appliquer. */
  locked: boolean;
  /** Une version figée existe : appliquer prépare la suivante. */
  frozen: boolean;
  onApply: (next: QuoteState, summary: string) => void;
  /** Remplacer un article retiré : le catalogue s'ouvre en mode alternative. */
  onReplace?: (item: CheckItem) => void;
  onClose: () => void;
}) {
  const { t, tx } = useT();
  const { check, snapshot, demoSkus, loading, error } = checker;
  const [choices, setChoices] = useState<Record<string, CheckChoice>>({});
  const choose = (id: string, c: CheckChoice) =>
    setChoices((all) => ({ ...all, [id]: c }));
  const changed = check?.items.filter((i) => i.status === "price") ?? [];
  const gone = check?.items.filter((i) => i.status === "gone") ?? [];
  const ok = check?.items.filter((i) => i.status === "ok") ?? [];
  // Total après les choix du vendeur (remise qui garde le prix, retrait).
  const after = useMemo(
    () =>
      snapshot && check
        ? applyCheck(state, snapshot, choices, demoSkus)
        : null,
    [state, snapshot, check, choices, demoSkus],
  );
  const afterTotal = after && check ? totals(after).total : null;
  const impact = check && afterTotal !== null ? afterTotal - check.totalBefore : 0;
  const pending = changed.length + gone.length;
  const apply = () => {
    if (!after) return;
    const updated = changed.filter((i) => (choices[i.id] ?? "update") === "update").length;
    const kept = changed.filter((i) => choices[i.id] === "absorb").length;
    const removed = gone.filter((i) => choices[i.id] === "remove").length;
    const parts = [
      updated && `${updated} prix mis à jour`,
      kept && `${kept} prix client gardé${kept > 1 ? "s" : ""} par une remise`,
      removed && `${removed} article${removed > 1 ? "s" : ""} retiré${removed > 1 ? "s" : ""}`,
    ].filter(Boolean);
    onApply(after, parts.length ? `Devis révisé : ${parts.join(", ")}.` : "Devis révisé.");
  };
  return (
    <Modal title={t("Vérification du devis")} wide onClose={onClose}>
      <div className="quote-check">
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {!check && !error && (
          <p className="muted quote-check-loading" role="status">
            {t("Lecture des prix du catalogue…")}
          </p>
        )}
        {check && (
          <>
            <div className="quote-check-tiles" role="list">
              <Tile tone="ok" count={ok.length} label={ok.length > 1 ? t("articles à jour") : t("article à jour")} />
              <Tile tone="price" count={changed.length} label={changed.length > 1 ? t("prix modifiés") : t("prix modifié")} />
              <Tile tone="gone" count={gone.length} label={t("plus au catalogue")} />
              <div className="quote-check-impact" role="listitem">
                <span>{t("Effet sur le total")}</span>
                <strong className={impact > 0 ? "is-up" : impact < 0 ? "is-down" : ""}>
                  {impact === 0 ? t("Aucun") : `${signedMoney(impact)}`}
                </strong>
                <small>
                  {tx("{v1} → {v2} HTVA", { v1: money(check.totalBefore), v2: money(afterTotal ?? check.totalBefore) })}
                </small>
              </div>
            </div>
            {!pending && (
              <p className="quote-check-clear" role="status">
                {t("Tous les articles du devis sont au prix du catalogue.")}
              </p>
            )}
            {changed.length > 0 && (
              <section className="quote-check-group" aria-label={t("Prix modifiés")}>
                <h3>{t("Prix modifiés")}</h3>
                <ul>
                  {changed.map((i) => (
                    <Row key={i.id} item={i}>
                      <div className="quote-check-prices">
                        <span className="quote-check-old">{money(i.before)}</span>
                        <span aria-hidden="true">→</span>
                        <strong>{money(i.after ?? i.before)}</strong>
                        <small>{t("HTVA l’unité")}</small>
                      </div>
                      <div className={`quote-check-delta${!i.counted || i.manual || choices[i.id] === "absorb" ? "" : i.delta > 0 ? " is-up" : i.delta < 0 ? " is-down" : ""}`}>
                        {i.manual
                          ? t("Prix saisi gardé")
                          : i.counted
                            ? `${signedMoney(choices[i.id] === "absorb" ? 0 : i.delta)}`
                            : t("Hors total")}
                      </div>
                      {!locked && i.canAbsorb && (
                        <Choice
                          name={`check-${i.id}`}
                          value={choices[i.id] ?? "update"}
                          onChange={(c) => choose(i.id, c)}
                          options={[
                            { value: "update", label: "Nouveau prix" },
                            {
                              value: "absorb",
                              label: `Garder le prix client (remise ${percent(i.absorbDiscount!)})`,
                            },
                          ]}
                        />
                      )}
                    </Row>
                  ))}
                </ul>
              </section>
            )}
            {gone.length > 0 && (
              <section className="quote-check-group" aria-label={t("Plus au catalogue")}>
                <h3>{t("Plus au catalogue")}</h3>
                <p className="muted">
                  {t("Cette finition ou ce produit a été retiré du catalogue. Le PDF ne pourra pas être préparé tant que l’article reste dans le devis.")}
                </p>
                <ul>
                  {gone.map((i) => (
                    <Row key={i.id} item={i}>
                      <div className="quote-check-prices">
                        <strong>{money(i.before)}</strong>
                        <small>{t("HTVA l’unité")}</small>
                      </div>
                      <div className="quote-check-delta is-gone">{t("Indisponible")}</div>
                      {!locked && (
                        <Choice
                          name={`check-${i.id}`}
                          value={choices[i.id] ?? "keep"}
                          onChange={(c) => choose(i.id, c)}
                          options={[
                            { value: "keep", label: "Décider plus tard" },
                            { value: "remove", label: "Retirer du devis" },
                          ]}
                        />
                      )}
                      {!locked && onReplace && i.groupId && !i.lot && i.role !== "option" && i.role !== "option-non-cochee" && (
                        <button
                          type="button"
                          className="text-button quote-check-replace"
                          onClick={() => onReplace(i)}
                        >
                          {t("Proposer un remplaçant")}
                        </button>
                      )}
                    </Row>
                  ))}
                </ul>
              </section>
            )}
            {ok.length > 0 && (
              <details className="quote-check-ok">
                <summary>
                  {ok.length} {ok.length > 1 ? t("articles à jour") : t("article à jour")}
                </summary>
                <ul>
                  {ok.map((i) => (
                    <li key={i.id}>
                      <span>{i.name}</span>
                      <span className="muted">{tx("{v1} HTVA", { v1: money(i.before) })}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        <footer className="modal-actions">
          {check && pending > 0 && !locked && (
            <span className="muted">
              {frozen
                ? t("Appliquer prépare une nouvelle version ; la révision envoyée ne change pas.")
                : t("Appliquer met le brouillon à jour ; « Annuler » le rétablit.")}
            </span>
          )}
          <button
            type="button"
            onClick={checker.refresh}
            disabled={loading}
          >
            {loading ? t("Lecture…") : t("Relire le catalogue")}
          </button>
          {check && pending > 0 && !locked ? (
            <button type="button" className="primary" onClick={apply}>
              {t("Appliquer au devis")}
            </button>
          ) : (
            <button type="button" className="primary" onClick={onClose}>
              {t("Fermer")}
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}


const percent = (d: number) =>
  `${new Intl.NumberFormat(screenIntl(), { maximumFractionDigits: 2 }).format(d)} %`;

function Tile({ tone, count, label }: { tone: "ok" | "price" | "gone"; count: number; label: string }) {
  return (
    <div className={`quote-check-tile is-${tone}${count ? "" : " is-zero"}`} role="listitem">
      <span className="quote-check-tile-dot" aria-hidden="true" />
      <strong>{count}</strong>
      <span>{label}</span>
    </div>
  );
}

function Row({ item, children }: { item: CheckItem; children: ReactNode }) {
  const role = roleLabel[item.role];
  return (
    <li className="quote-check-row">
      {safeImage(item.image) ? (
        <img className="quote-check-thumb" src={sized(safeImage(item.image), 160)} alt="" />
      ) : (
        <span className="quote-check-thumb is-empty" aria-hidden="true">
          ◇
        </span>
      )}
      <div className="quote-check-name">
        <strong>{item.name}</strong>
        <span className="muted">
          {[item.room, item.lot && `Lot « ${item.lot} »`, role, `Qté ${item.qty}`]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      {children}
    </li>
  );
}

function Choice({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: CheckChoice;
  options: { value: CheckChoice; label: string }[];
  onChange: (c: CheckChoice) => void;
}) {
  return (
    <div className="quote-check-choice" role="radiogroup">
      {options.map((o) => (
        <label key={o.value} className={value === o.value ? "is-on" : ""}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}
