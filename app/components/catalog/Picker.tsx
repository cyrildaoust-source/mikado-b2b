import { useRef, useState } from "react";
import { keywordMatch } from "../../domain/categories";
import { useT } from "../../i18n/react";

/** Menu déroulant à choix multiples, avec recherche au-delà de huit choix.
 * Chaque case s'applique tout de suite ; le menu se ferme au clic dehors
 * ou avec Échap (voir useMenus dans app.tsx).
 *
 * Recherche (Cyril, 08/12/2026) : à l'ouverture, le curseur est dans le
 * champ sur ordinateur ; sur écran tactile, pas de clavier imposé. Le champ
 * porte à droite une croix qui efface le texte tapé, puis, champ vide,
 * « Effacer (n) » qui décoche tout. Ce bouton remplace l'ancien pied
 * « Tout désélectionner ».
 *
 * Catégories (10/12/2026) : la recherche ignore accents et majuscules et
 * passe aussi par les mots de chaque catégorie (`keywords`) : « abat-jour »
 * trouve « Accessoires de luminaires », avec le mot trouvé sous le nom. */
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
  /** Classe en plus de `brand-picker`. */
  className?: string;
  name: string;
  all: string;
  plural: string;
  /** `group` : intertitre posé avant le premier choix de chaque groupe
   * (« Sièges », « Luminaires »…), masqué pendant une recherche. */
  options: {
    value: string;
    count: number;
    group?: string;
    keywords?: string[];
  }[];
  selected: string[];
  onChange: (form: HTMLFormElement) => void;
  /** Liste montrée grisée, qui ne s'ouvre pas : elle garde sa place tant
   * qu'elle n'a rien à proposer. */
  disabled?: boolean;
  /** Pourquoi la liste est grisée, lu par les lecteurs d'écran. */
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
  const searchable = options.length > 8;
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
        // Refermée (Échap, clic à côté) : la recherche se vide, la liste
        // rouverte montre tout, dans tous les navigateurs.
        if (!e.currentTarget.open) setFind("");
        // Saisie directe à l'ouverture, sauf au doigt : le clavier du
        // téléphone cacherait la liste avant qu'on la voie.
        if (
          e.currentTarget.open &&
          window.matchMedia("(hover: hover) and (pointer: fine)").matches
        )
          search.current?.focus({ preventScroll: true });
      }}
    >
      <summary
        title={disabled && hint ? hint : label}
        aria-disabled={disabled || undefined}
        onClick={disabled ? (e) => e.preventDefault() : undefined}
      >
        {/* Le libellé « Toutes les marques », invisible sous le choix, garde
            la largeur de la liste : choisir une marque ne déplace pas les
            filtres voisins (14/12/2026). */}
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
        {disabled && hint && <span className="visually-hidden">{hint}</span>}
      </summary>
      {/* Grisée, la liste n'a pas de contenu : même ouverte sans script, elle
          ne montre rien. */}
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
                {/* Trouvée par un autre mot (« abat-jour ») : il s'affiche dessous. */}
                {f && keywordMatch(o.value, o.keywords, find) ? (
                  <em className="picker-hint">
                    {keywordMatch(o.value, o.keywords, find)}
                  </em>
                ) : null}
              </span>
              {o.count > 0 && <small>{o.count}</small>}
            </label>,
          ])}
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
