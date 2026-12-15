import { Fragment, useEffect, useRef, useState } from "react";
import { keywordMatch } from "../../domain/categories";
import { useT } from "../../i18n/react";
import { stickyBarBottom } from "../../lib/barre";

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
  // Un changement de marque peut arriver pendant que cette liste est
  // ouverte. La recherche doit garder le focus et sa place jusqu'à la fermeture.
  const [searchAtOpen, setSearchAtOpen] = useState<boolean | null>(null);
  const searchable = searchAtOpen ?? options.length > 8;
  const query = searchable ? find.trim() : "";
  const matches = query ? options.map((o) => keywordMatch(o.value, o.keywords, query)) : null;
  useEffect(() => {
    if (disabled && ref.current?.open) ref.current.open = false;
  }, [disabled]);
  // La liste masque la barre fixe du devis. La rétablir dès que le bouton
  // et la liste sont hors écran, avant un clic sur une carte en bas de page.
  useEffect(() => {
    const picker = ref.current;
    if (!picker?.open || !picker.closest(".catalogue")) return;
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      if (!visible.size) picker.open = false;
    }, { rootMargin: `-${stickyBarBottom()}px 0px 0px` });
    for (const part of picker.children) observer.observe(part);
    return () => observer.disconnect();
  }, [searchAtOpen]);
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
        setSearchAtOpen(e.currentTarget.open ? options.length > 8 : null);
        if (!e.currentTarget.open) return setFind("");
        // Saisie directe à l'ouverture, sauf au doigt : le clavier du
        // téléphone cacherait la liste avant qu'on la voie.
        if (window.matchMedia("(hover: hover) and (pointer: fine)").matches)
          search.current?.focus({ preventScroll: true });
      }}
    >
      <summary
        title={disabled && hint ? hint : label}
        aria-disabled={disabled || undefined}
        onClick={disabled ? (e) => e.preventDefault() : undefined}
      >
        <span className="picker-label">
          <span>{label}</span>
          <span
            className="picker-label-ghost"
            aria-hidden="true"
            style={{ visibility: "hidden" }}
          >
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
          {options.map((o, i) => {
            const match = matches?.[i];
            return (
              <Fragment key={o.value}>
                {o.group && o.group !== options[i - 1]?.group && !query && (
                  <p className="picker-group" aria-hidden="true">
                    {o.group}
                  </p>
                )}
                <label hidden={match === null}>
                  <input
                    type="checkbox"
                    name={name}
                    value={o.value}
                    defaultChecked={selected.includes(o.value)}
                    onChange={(e) => onChange(e.currentTarget.form!)}
                  />
                  <span>
                    {o.value}
                    {match && <em className="picker-hint">{match}</em>}
                  </span>
                  {o.count > 0 && <small>{o.count}</small>}
                </label>
              </Fragment>
            );
          })}
          {matches?.every((match) => match === null) && (
            <p className="picker-group" role="status">{t("Aucun résultat pour « {q} »", { q: query })}</p>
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
