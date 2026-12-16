import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { quoteChoices, type QuoteChoice } from "../../domain/add-target";
import { money } from "../../domain/format";
import { tidy } from "../../domain/typography";
import { LIBELLES } from "../../i18n/libelles";
import { useT } from "../../i18n/react";

type Props = {
  quotes: QuoteChoice[];
  current: QuoteChoice | null;
  onChoose: (id: number | null) => void;
} & ({ mode: "dock"; total?: number } | { mode: "product"; canCreate: boolean; variantId: string });

export function QuotePicker(props: Props) {
  const { quotes, current, onChoose } = props;
  const { t } = useT();
  const menu = useRef<HTMLDetailsElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const choices = quoteChoices(quotes, current);
  const searchable = choices.length > 8;
  const value = current?.id ?? "new";
  const create = t(LIBELLES.nouveauDevis);
  const label = (q: QuoteChoice) => [tidy(q.title), q.customer, q.number].filter(Boolean).join(" · ");
  // Sur la fiche, conserver le sélecteur natif pour les listes courtes
  // et pour l'envoi du formulaire sans JavaScript.
  if (props.mode === "product" && (!ready || !searchable)) {
    return (
      <>
        <label>
          {t("Devis")}
          <select
            name="quote"
            value={value}
            onChange={(e) => onChoose(e.target.value === "new" ? null : Number(e.target.value))}
          >
            {quotes
              .filter((q) => ready || q.id === current?.id)
              .map((q) => (
                <option key={q.id} value={q.id}>
                  {label(q)}
                </option>
              ))}
            {props.canCreate && <option value="new">{create}</option>}
          </select>
        </label>
        {!ready && quotes.length > 1 && (
          <noscript>
            <details>
              <summary>{t("Changer de devis")}</summary>
              {quotes
                .filter((q) => q.id !== current?.id)
                .map((q) => (
                  <p key={q.id}>
                    <a
                      href={`?devis=${q.id}&variante=${encodeURIComponent(props.variantId.split("/").at(-1) ?? "")}#product-add`}
                    >
                      {label(q)}
                    </a>
                  </p>
                ))}
            </details>
          </noscript>
        )}
      </>
    );
  }
  const results = searchable && query ? quoteChoices(choices, null, query) : choices;
  const pick = (id: number | null) => {
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus({ preventScroll: true });
    }
    if (id !== current?.id) onChoose(id);
  };
  const dock = props.mode === "dock";
  return (
    <details
      ref={menu}
      className={
        dock ? "action-menu dock-menu dock-pick dock-pick-quote" : "action-menu product-quote-picker"
      }
      onToggle={(e) => {
        if (!e.currentTarget.open) return setQuery("");
        e.currentTarget.querySelector(".quote-choices")?.scrollTo(0, 0);
        if (window.matchMedia("(hover: hover) and (pointer: fine)").matches)
          search.current?.focus({ preventScroll: true });
      }}
    >
      <summary title={t("Changer de devis")}>
        <small>{t("Devis")}</small>
        <strong title={current ? label(current) : undefined} data-coupe-admise="choix du devis">
          {current ? tidy(current.title) : dock ? t("Choisir…") : create}
        </strong>
        {!dock && current && (
          <small data-coupe-admise="choix du devis">{current.number || current.customer}</small>
        )}
      </summary>
      {!dock && <input type="hidden" name="quote" value={value} />}
      <div className="quote-choices">
        {searchable && (
          <div className="quote-find">
            <input
              ref={search}
              type="search"
              className="picker-search"
              aria-label={t("Rechercher un devis")}
              placeholder={t("Projet, client ou numéro")}
              autoComplete="off"
              form=""
              maxLength={150}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                e.target.closest(".quote-choices")?.scrollTo(0, 0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (results.length === 1) pick(results[0].id);
                }
                if ((e.key === "ArrowDown" || e.key === "ArrowUp") && results.length) {
                  e.preventDefault();
                  const buttons = menu.current?.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
                  buttons?.[e.key === "ArrowDown" ? 0 : results.length - 1]?.focus();
                }
              }}
            />
            <span role="status">{t("{n} sur {total}", { n: results.length, total: choices.length })}</span>
          </div>
        )}
        {results.map((q) => {
          const active = q.id === current?.id;
          const amount =
            dock && active && props.total != null ? t("{v1} HTVA", { v1: money(props.total) }) : "";
          return (
            <button
              type="button"
              key={q.id}
              className={active ? "active" : ""}
              aria-pressed={active}
              onClick={() => pick(q.id)}
            >
              <span>
                {tidy(q.title)}
                <small>{[q.customer, q.number, amount].filter(Boolean).join(" · ")}</small>
              </span>
            </button>
          );
        })}
        {!results.length && (
          <p>
            {t("Aucun devis pour « {search} »", { search: query.trim() })}{" "}
            <Link to={`/app/devis?q=${encodeURIComponent(query.trim())}`}>
              {t("Rechercher dans tous les devis")}
            </Link>
          </p>
        )}
        {(dock ? current && !query : props.canCreate) && (
          <button type="button" className="dock-pick-leave" onClick={() => pick(null)}>
            {dock ? t("Ne plus ajouter à ce devis") : create}
          </button>
        )}
      </div>
    </details>
  );
}
