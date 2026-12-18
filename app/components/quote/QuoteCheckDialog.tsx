import { Disclosure } from "../Disclosure";
import { INTL, type Lang } from "../../i18n/core";
import { useMemo, useState, type ReactNode } from "react";
import type { QuoteCheckState } from "./QuoteCheck";
import { totals, type QuoteState } from "../../domain/quote";
import {
  applyCheck,
  type CheckChoice,
  type CheckItem,
} from "../../domain/quote-check";
import { onShopifyCdn, sized } from "../catalog/image";
import { Modal } from "./Modal";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Button } from "~/components/ui/button";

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
  locked: boolean;
  frozen: boolean;
  onApply: (next: QuoteState, summary: string) => void;
  onReplace?: (item: CheckItem) => void;
  onClose: () => void;
}) {
  const { t, tx, lang, money, signedMoney } = useT();
  const { check, snapshot, demoSkus, loading, error } = checker;
  const [choices, setChoices] = useState<Record<string, CheckChoice>>({});

  const choose = (id: string, c: CheckChoice) =>
    setChoices((all) => ({ ...all, [id]: c }));

  const changed = check?.items.filter((i) => i.status === "price") ?? [];
  const gone = check?.items.filter((i) => i.status === "gone") ?? [];
  const ok = check?.items.filter((i) => i.status === "ok") ?? [];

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
    <Modal
      title={t("Vérification du devis")}
      wide
      stable="md"
      onClose={onClose}
      footer={(
        <footer className="modal-actions check-actions">
          <Button variant="secondary"
            type="button"
            onClick={checker.refresh}
            disabled={loading}
          >
            {loading ? t("Lecture…") : t("Relire le catalogue")}
          </Button>
          {check && pending > 0 && !locked ? (
            <Button type="button" onClick={apply}>
              {t("Appliquer au devis")}
            </Button>
          ) : (
            <Button type="button" onClick={onClose}>
              {t(LIBELLES.fermer)}
            </Button>
          )}
        </footer>
      )}
    >
      <div className="quote-check">
        {error && (
          <p role="alert" className="error">
            {t(error)}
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
                {t("Prix à jour.")}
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
                          label={i.name}
                          value={choices[i.id] ?? "update"}
                          onChange={(c) => choose(i.id, c)}
                          options={[
                            { value: "update", label: "Nouveau prix" },
                            {
                              value: "absorb",
                              label: `Garder le prix client (remise ${percent(lang, i.absorbDiscount!)})`,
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
                  {t("Retiré du catalogue. Retirez-le du devis pour figer la version.")}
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
                          label={i.name}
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
              <Disclosure
                className="quote-check-ok"
                title={<>{ok.length} {ok.length > 1 ? t("articles à jour") : t("article à jour")}</>}
              >
                <ul>
                  {ok.map((i) => (
                    <li key={i.id}>
                      <span>{i.name}</span>
                      <span className="muted">{tx("{v1} HTVA", { v1: money(i.before) })}</span>
                    </li>
                  ))}
                </ul>
              </Disclosure>
            )}
          </>
        )}
        {check && pending > 0 && !locked && (
          <p className="muted">
            {frozen
              ? t("Crée une nouvelle version, l’envoyée ne change pas.")
              : t("« Annuler » rétablit le brouillon.")}
          </p>
        )}
      </div>
    </Modal>
  );
}


const percent = (lang: Lang, d: number) =>
  `${new Intl.NumberFormat(INTL[lang], { maximumFractionDigits: 2 }).format(d)} %`;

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
      {item.image && onShopifyCdn(item.image) ? (
        <img className="quote-check-thumb" src={sized(item.image, 160)} alt="" />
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
  label,
  value,
  options,
  onChange,
}: {
  name: string;
  label: string;
  value: CheckChoice;
  options: { value: CheckChoice; label: string }[];
  onChange: (c: CheckChoice) => void;
}) {
  return (
    <RadioGroup
      className="quote-check-choice flex flex-wrap gap-1.5"
      aria-label={label}
      name={name}
      value={value}
      onValueChange={(next) => {
        const option = options.find((o) => o.value === next);

        if (option) onChange(option.value);
      }}
    >
      {options.map((o) => (
        <label key={o.value} className={value === o.value ? "is-on" : ""}>
          <RadioGroupItem value={o.value} />
          {o.label}
        </label>
      ))}
    </RadioGroup>
  );
}
