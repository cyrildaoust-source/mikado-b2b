import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { keywordMatch } from "../../domain/categories";
import { useT } from "../../i18n/react";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { useCloseOffscreen } from "../useCloseOffscreen";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function Picker({
  className,
  name,
  all,
  compact,
  plural,
  options: available,
  selected,
  onChange,
  disabled = false,
  hint,
}: {
  className?: string;
  name: string;
  all: string;
  compact?: string;
  plural: string;
  options: { value: string; count: number; group?: string; keywords?: string[] }[];
  selected: string[];
  onChange: (values: string[]) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const { t, tx } = useT();
  const ref = useRef<HTMLDetailsElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [find, setFind] = useState("");
  // Une réponse peut retirer une option cochée entre-temps. La garder
  // dans le formulaire pour pouvoir la décocher, même sans résultat.
  const missing = selected.filter((value) => !available.some((o) => o.value === value));
  const options: typeof available = missing.length
    ? [...available, ...missing.map((value) => ({ value, count: 0 }))]
    : available;
  const label = selected.length
    ? selected.length === 1
      ? selected[0]
      : `${selected.length} ${t(plural)}`
    : t(all);
  // Un changement de marque peut arriver pendant que cette liste est
  // ouverte. La recherche doit garder le focus et sa place jusqu'à la fermeture.
  const [searchAtOpen, setSearchAtOpen] = useState<boolean | null>(null);
  // Le navigateur conserve la position d’une liste fermée. Repartir du
  // haut si la recherche a changé, y compris si la fermeture l’a effacée.
  const lastSearch = useRef("");
  useClientLayoutEffect(() => {
    if (searchAtOpen === null || lastSearch.current === find) return;
    lastSearch.current = find;
    if (list.current) list.current.scrollTop = 0;
  }, [searchAtOpen, find]);
  const searchable = searchAtOpen ?? options.length > 8;
  const query = searchable ? find.trim() : "";
  const matches = query ? options.map((o) => keywordMatch(o.value, o.keywords, query)) : null;
  useEffect(() => {
    if (disabled && ref.current?.open) ref.current.open = false;
  }, [disabled]);
  useCloseOffscreen(ref, searchAtOpen !== null);
  return (
    <details
      className={["brand-picker", className, disabled && "is-disabled"]
        .filter(Boolean)
        .join(" ")}
      ref={ref}
      onToggle={(e) => {
        setSearchAtOpen(e.currentTarget.open ? options.length > 8 : null);
        if (!e.currentTarget.open) return setFind("");
      }}
    >
      <summary
        title={disabled && hint ? hint : label}
        aria-disabled={disabled || undefined}
        onClick={disabled ? (e) => e.preventDefault() : undefined}
      >
        <span className="picker-label">
          <span>{!selected.length && compact ? (
            <><span className="picker-full">{label}</span><span className="picker-short">{compact}</span></>
          ) : label}</span>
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
        <div ref={list} className="brand-picker-list">
          {searchable && (
            <div className="picker-find">
              <Input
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
                    onClick={() => {
                      onChange([]);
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
            // Toutes marques confondues, les designers peuvent être nombreux.
            // Menu fermé, seules les cases choisies participent au formulaire.
            if (name === "designer" && searchAtOpen === null && !selected.includes(o.value)) return null;
            const match = matches?.[i];
            return (
              <Fragment key={o.value}>
                {o.group && o.group !== options[i - 1]?.group && !query && (
                  <p className="picker-group" aria-hidden="true">
                    {o.group}
                  </p>
                )}
                <label hidden={match === null}>
                  <Checkbox
                    name={name}
                    value={o.value}
                    checked={selected.includes(o.value)}
                    defaultChecked={selected.includes(o.value)}
                    onCheckedChange={(checked) =>
                      onChange(checked ? [...selected, o.value] : selected.filter((value) => value !== o.value))
                    }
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
              <Button variant="link" type="button" onClick={() => onChange([])}>
                {t("Tout désélectionner")}
              </Button>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
