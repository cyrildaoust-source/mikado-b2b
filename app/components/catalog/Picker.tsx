import { useRef, useState } from "react";

/** Menu déroulant à choix multiples, avec recherche au-delà de huit choix.
 * Chaque case s'applique tout de suite ; le menu se ferme au clic dehors
 * ou avec Échap (voir useMenus dans app.tsx).
 *
 * Recherche (Cyril, 08/12/2026) : à l'ouverture, le curseur est dans le
 * champ sur ordinateur ; sur écran tactile, pas de clavier imposé. Le champ
 * porte à droite une croix qui efface le texte tapé, puis, champ vide,
 * « Effacer (n) » qui décoche tout. Ce bouton remplace l'ancien pied
 * « Tout désélectionner ». */
export function Picker({
  name,
  all,
  plural,
  options,
  selected,
  onChange,
}: {
  name: string;
  all: string;
  plural: string;
  /** `group` : intertitre posé avant le premier choix de chaque groupe
   * (« Sièges », « Luminaires »…), masqué pendant une recherche. */
  options: { value: string; count: number; group?: string }[];
  selected: string[];
  onChange: (form: HTMLFormElement) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [find, setFind] = useState("");
  const label = selected.length
    ? selected.length === 1
      ? selected[0]
      : `${selected.length} ${plural}`
    : all;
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
      className="brand-picker"
      ref={ref}
      onToggle={(e) => {
        // Saisie directe à l'ouverture, sauf au doigt : le clavier du
        // téléphone cacherait la liste avant qu'on la voie.
        if (
          e.currentTarget.open &&
          window.matchMedia("(hover: hover) and (pointer: fine)").matches
        )
          search.current?.focus();
      }}
    >
      <summary>
        <span>{label}</span>
      </summary>
      <div className="brand-picker-list">
        {searchable && (
          <div className="picker-find">
            <input
              ref={search}
              type="search"
              className="picker-search"
              aria-label={`Chercher dans les ${plural}`}
              placeholder="Chercher…"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              form=""
            />
            {find ? (
              <button
                type="button"
                className="picker-clear"
                aria-label="Effacer la recherche"
                title="Effacer la recherche"
                onClick={() => {
                  setFind("");
                  search.current?.focus();
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            ) : (
              selected.length > 0 && (
                <button
                  type="button"
                  className="picker-clear picker-clear-all"
                  aria-label={`Décocher les ${selected.length} ${selected.length > 1 ? plural : plural.replace(/s$/, "")}`}
                  title={`Décocher ${selected.length > 1 ? `les ${selected.length} ${plural}` : selected[0]}`}
                  onClick={(e) => {
                    clearAll(e.currentTarget);
                    search.current?.focus();
                  }}
                >
                  Effacer ({selected.length}) <span aria-hidden="true">×</span>
                </button>
              )
            )}
          </div>
        )}
        {options.map((o, i) => [
          o.group && o.group !== options[i - 1]?.group && !f ? (
            <p key={`g-${o.group}`} className="picker-group" aria-hidden="true">
              {o.group}
            </p>
          ) : null,
          <label key={o.value} hidden={!!f && !o.value.toLowerCase().includes(f)}>
            <input
              type="checkbox"
              name={name}
              value={o.value}
              defaultChecked={selected.includes(o.value)}
              onChange={(e) => onChange(e.currentTarget.form!)}
            />
            <span>{o.value}</span>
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
              Tout désélectionner
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
