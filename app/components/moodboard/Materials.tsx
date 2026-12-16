import { memo, useMemo } from "react";
import { Input } from "../ui/input";
import { TEXTURE_GROUPS, textureUrl } from "../../domain/materials";
import {
  LIBRARY_SHOWN,
  groupLibrary,
  libraryLabel,
  matchLibrary,
  type LibraryEntry,
} from "../../domain/library";
import { libraryId, sized, type PaletteItem } from "../../domain/moodboard";
import type { Upload } from "../../domain/moodboard-schema";
import { useT } from "../../i18n/react";

const libraryThumb = (f: PaletteItem) =>
  `/app/matieres/image/${libraryId(f.src)}?w=240`;

export default function Materials({
  finishes,
  uploads,
  library,
  libraryTotals,
  loadLibrary,
  libraryQuery,
  setLibraryQuery,
  onLibraryAdd,
  addMaterial,
  resolve,
  preparing,
}: {
  finishes: PaletteItem[];
  uploads: Upload[];
  library: LibraryEntry[];
  libraryTotals?: Record<string, number>;
  loadLibrary: () => void;
  libraryQuery: string;
  setLibraryQuery: (q: string) => void;
  onLibraryAdd: (f: PaletteItem) => void;
  addMaterial: (m: { src: string; name: string }) => void;
  resolve: (src: string) => string;
  preparing: boolean;
}) {
  const { t: tt } = useT();

  return (
    <>
      {finishes.length > 0 && (
        <MaterialGroup
          label={tt("Finitions des produits")}
          items={finishes.map((f) => ({
            ...f,
            key: `${f.src || f.color}-${f.alt}`,
          }))}
          onAdd={onLibraryAdd}
          thumb={(f) => (f.src ? sized(f.src, 300) : "")}
          disabled={preparing}
        />
      )}
      {uploads.length > 0 && (
        <MaterialGroup
          label={tt("Mes photos")}
          items={uploads.map((u) => ({
            key: u.id,
            src: `upload:${u.id}`,
            alt: u.name.replace(/\.\w+$/, ""),
            tag: "ajout" as const,
          }))}
          onAdd={(f) => void addMaterial({ src: f.src, name: f.alt })}
          thumb={(f) => resolve(f.src)}
          disabled={preparing}
        />
      )}
      {library.length > 0 && (
        <LibraryShelf
          library={library}
          totals={libraryTotals}
          onNeedAll={loadLibrary}
          query={libraryQuery}
          onQuery={setLibraryQuery}
          onAdd={onLibraryAdd}
          thumb={libraryThumb}
          disabled={preparing}
        />
      )}
      {TEXTURE_GROUPS.map((g) => (
        <MaterialGroup
          key={g.label}
          label={g.label}
          items={g.items.map((t) => ({
            key: t.id,
            src: textureUrl(t.id),
            alt: t.name,
            tag: "finition" as const,
          }))}
          onAdd={(f) => void addMaterial({ src: f.src, name: f.alt })}
          thumb={(f) => f.src}
          disabled={preparing}
        />
      ))}
      <p className="muted mood-hint">{tt("Textures Poly Haven, CC0.")}</p>
    </>
  );
}

const LibraryShelf = memo(function LibraryShelf({
  library,
  totals,
  onNeedAll,
  query,
  onQuery,
  onAdd,
  thumb,
  disabled,
}: {
  library: LibraryEntry[];
  totals?: Record<string, number>;
  onNeedAll: () => void;
  query: string;
  onQuery: (q: string) => void;
  onAdd: (item: PaletteItem) => void;
  thumb: (item: PaletteItem) => string;
  disabled?: boolean;
}) {
  const { t, tx } = useT();

  const groups = useMemo(
    () =>
      groupLibrary(
        query.trim() ? library.filter((m) => matchLibrary(m, query)) : library,
      ),
    [library, query],
  );

  const partial = !!totals && !!query.trim();

  return (
    <div className="mood-library">
      <label className="mood-library-search">
        <span>{t("Bibliothèque Mikado Pro")}</span>
        <Input
          type="search"
          value={query}
          placeholder={t("Ex. Hallingdal 130")}
          onFocus={onNeedAll}
          onChange={(e) => {
            onNeedAll();
            onQuery(e.target.value);
          }}
        />
      </label>
      {groups.length === 0 && !partial && (
        <p className="muted mood-hint">{t("Aucune matière ne correspond.")}</p>
      )}
      {groups.map((g) => {
        const total = partial
          ? g.items.length
          : (totals?.[g.maker] ?? g.items.length);

        return (
          <div key={g.maker}>
            <MaterialGroup
              label={`${g.maker} (${total})`}
              items={g.items.slice(0, LIBRARY_SHOWN).map((m) => ({
                key: m.id,
                src: `library:${m.id}`,
                alt: libraryLabel(m),
                name: m.collection,
                reference: m.colour,
                maker: m.maker,
                tag: "finition" as const,
              }))}
              onAdd={onAdd}
              thumb={thumb}
              disabled={disabled}
            />
            {total > LIBRARY_SHOWN && (
              <p className="muted mood-hint">
                {tx("{v1} autres : affinez.", { v1: total - LIBRARY_SHOWN })}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
});

function MaterialGroup({
  label,
  items,
  onAdd,
  thumb,
  disabled,
}: {
  label: string;
  items: (PaletteItem & { key: string })[];
  onAdd: (item: PaletteItem) => void;
  thumb: (item: PaletteItem) => string;
  disabled?: boolean;
}) {
  const { t } = useT();

  return (
    <section className="mood-material-group" aria-label={label}>
      <h3>{label}</h3>
      <ul>
        {items.map((m) => {
          const src = thumb(m);

          return (
            <li key={m.key}>
              <button
                type="button"
                className="mood-material"
                draggable
                disabled={disabled}
                title={m.maker ? `${m.alt} · ${m.maker}` : m.alt}
                aria-label={t("Ajouter la matière {alt}", { alt: m.alt })}
                onDragStart={(e) => {
                  const { key: _key, ...data } = m;
                  e.dataTransfer.setData(
                    "application/x-mood-material",
                    JSON.stringify(data),
                  );
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onAdd(m)}
              >
                {src ? (
                  <img
                    src={src}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      // SAFETY: closest("li") renvoie un élément HTML de la liste ou null.
                      (
                        e.currentTarget.closest("li") as HTMLElement | null
                      )?.setAttribute("hidden", "");
                    }}
                  />
                ) : (
                  <span
                    className="mood-material-color"
                    style={{ background: m.color }}
                  />
                )}
                <span className="mood-photo-name">{m.name ?? m.alt}</span>
                {m.reference && (
                  <span className="mood-photo-name mood-material-colour">
                    {m.reference}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
