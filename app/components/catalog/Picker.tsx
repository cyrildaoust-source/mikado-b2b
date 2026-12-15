import { useEffect, useRef, useState } from "react";
import { keywordMatch } from "../../domain/categories";
import { useT } from "../../i18n/react";

export function Picker({
  className,
  name,
  all,
  plural,
  options,
  selected,
  onChange,
  disabled = false,
  hint,
}: {
  className?: string;
  name: string;
  all: string;
  plural: string;
  options: { value: string; count: number; group?: string; keywords?: string[] }[];
  selected: string[];
  onChange: (form: HTMLFormElement) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const { t, tx } = useT();
  const ref = useRef<HTMLDetailsElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [find, setFind] = useState("");
  const label = selected.length
    ? selected.length === 1
      ? selected[0]
      : `${selected.length} ${t(plural)}`
    : t(all);
  const f = find.trim().toLowerCase();
  // Une réponse tardive peut réduire les choix pendant la saisie.
  // Garder le champ et sa commande d'effacement jusqu'à la fermeture.
  const [keepSearch, setKeepSearch] = useState(false);
  const searchable = options.length > 8 || keepSearch;
  useEffect(() => {
    if (disabled && ref.current?.open) ref.current.open = false;
  }, [disabled]);
  const clearAll = (from: Element) => {
    const form = from.closest("form")!;
    ref.current
      ?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)
      .forEach((c) => (c.checked = false));
    onChange(form);
  };
  return (
    <details
      className={["brand-picker", className, disabled && "is-disabled"]
        .filter(Boolean)
        .join(" ")}
      ref={ref}
      onToggle={(e) => {
        setKeepSearch(e.currentTarget.open && !!search.current);
        if (!e.currentTarget.open) {
          setFind("");
        } else if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
          search.current?.focus({ preventScroll: true });
        }
      }}
    >
      <summary
        title={disabled && hint ? hint : label}
        aria-disabled={disabled || undefined}
        onClick={disabled ? (e) => e.preventDefault() : undefined}
      >
        <span className="picker-label">
          <span>{label}</span>
          <span className="picker-label-ghost" aria-hidden="true">
            {t(all)}
          </span>
        </span>
      </summary>
      {!disabled && (
        <div className="brand-picker-list">
          {searchable && (
            <div className="picker-find">
              <input
                ref={search}
                type="search"
                className="picker-search"
                aria-label={t("Chercher dans les {plural}", { plural })}
                placeholder={t("Chercher…")}
                value={find}
                onChange={(e) => setFind(e.target.value)}
                form=""
              />
              {find ? (
                <button
                  type="button"
                  className="picker-clear"
                  aria-label={t("Effacer la recherche")}
                  title={t("Effacer la recherche")}
                  onClick={() => {
                    setFind("");
                    search.current?.focus({ preventScroll: true });
                  }}
                >
                  <span aria-hidden="true">×</span>
                </button>
              ) : (
                selected.length > 0 && (
                  <button
                    type="button"
                    className="picker-clear picker-clear-all"
                    aria-label={t("Décocher les {length} {v2}", {
                      length: selected.length,
                      v2:
                        selected.length > 1 ? plural : plural.replace(/s$/, ""),
                    })}
                    title={t("Décocher {v1}", {
                      v1:
                        selected.length > 1
                          ? t("les {n} {plural}", {
                              n: selected.length,
                              plural,
                            })
                          : selected[0],
                    })}
                    onClick={(e) => {
                      clearAll(e.currentTarget);
                      search.current?.focus({ preventScroll: true });
                    }}
                  >
                    {tx("Effacer ({length}) {el}", {
                      length: selected.length,
                      el: <span aria-hidden="true">×</span>,
                    })}
                  </button>
                )
              )}
            </div>
          )}
          {options.map((o, i) => [
            o.group && o.group !== options[i - 1]?.group && !f ? (
              <p
                key={`g-${o.group}`}
                className="picker-group"
                aria-hidden="true"
              >
                {o.group}
              </p>
            ) : null,
            <label
              key={o.value}
              hidden={!!f && keywordMatch(o.value, o.keywords, find) === null}
            >
              <input
                type="checkbox"
                name={name}
                value={o.value}
                defaultChecked={selected.includes(o.value)}
                onChange={(e) => onChange(e.currentTarget.form!)}
              />
              <span>
                {o.value}
                {f && keywordMatch(o.value, o.keywords, find) ? (
                  <em className="picker-hint">
                    {keywordMatch(o.value, o.keywords, find)}
                  </em>
                ) : null}
              </span>
              {o.count > 0 && <small>{o.count}</small>}
            </label>,
          ])}
          {f && !options.some((o) => keywordMatch(o.value, o.keywords, find) !== null) && (
            <p className="picker-group" role="status">{t("Aucun résultat pour « {q} »", { q: find })}</p>
          )}
          {!searchable && selected.length > 0 && (
            <div className="picker-foot">
              <button
                type="button"
                className="text-button"
                onClick={(e) => clearAll(e.currentTarget)}
              >
                {t("Tout désélectionner")}
              </button>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
