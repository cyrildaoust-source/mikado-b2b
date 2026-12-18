import { useState, type ReactNode } from "react";
import { Maximize2 } from "lucide-react";
import { Link } from "react-router";
import { literalFold } from "../../domain/search-fold";
import type { CompatiblePart } from "../../domain/spare-parts";
import type { Spec, SpecGroup } from "../../domain/specs";
import type { CatalogVariant } from "../../services/catalog.server";
import { tidy } from "../../domain/typography";
import {
  COLLECTION_KEYS,
  DESIGNER_KEYS,
  collectionHref,
  designerHref,
} from "../../domain/relations";
import { useT } from "../../i18n/react";
import { PhotoViewer } from "../ui/LazyDialogs";
import { sized } from "./image";

type SpecLinks = { vendor: string; keepQuote: (path: string) => string };
type Selection = Pick<CatalogVariant, "title" | "options" | "sku">;
type Drawing = { url: string; alt: string };

/**
 * Détails d'une fiche en volets (Cyril, 14/12/2026 : « la description doit
 * être dans des dropdowns, organisée : un pour les dimensions, un pour une
 * petite histoire du produit, un autre truc »). Ordre des pages produit des
 * marques (Nike, Gentle Monster…) : un volet par sujet, un filet entre eux,
 * le titre à gauche et le chevron à droite. Les dimensions sont ouvertes :
 * c'est ce que l'architecte vient chercher. La photo reste à côté pendant
 * qu'on les lit (colonne collante, fiche.css).
 */
export function ProductDetails({
  groups,
  description,
  spareParts = [],
  variant,
  drawings = [],
  ...links
}: SpecLinks & {
  groups: SpecGroup[];
  description: string;
  variant?: Selection;
  drawings?: Drawing[];
  spareParts?: readonly CompatiblePart[];
}) {
  const { t } = useT();
  const dims = groups.find((g) => /^dimension/i.test(g.title));
  const docs = groups.find(
    (g) => g.specs.length > 0 && g.specs.every((s) => s.url),
  );
  const about = groups.find((g) => g.title === "Informations");
  const rest = groups.filter((g) => g !== dims && g !== docs && g !== about);
  const paragraphs = description.split(/\n+/).filter((p) => p.trim());
  const sku = variant?.sku;
  const parts = spareParts.filter((p) => !p.skus || (sku && p.skus.includes(sku)));
  if (!groups.length && !paragraphs.length && !parts.length && !drawings.length) return null;
  return (
    <div className="fiche-volets">
      {(dims || drawings.length > 0) && (
        <Volet title={t("Dimensions")} open>
          {drawings.length > 0 && <DimensionDrawings images={drawings} />}
          {dims && <Dimensions specs={dims.specs} variant={variant} {...links} />}
        </Volet>
      )}
      {rest.map((g) => (
        <Volet key={g.title} title={g.title}>
          <SpecList specs={g.specs} {...links} />
        </Volet>
      ))}
      {(paragraphs.length > 0 || about) && (
        <Volet title={t("À propos du produit")}>
          {paragraphs.map((para, i) => (
            <p key={i} className="fiche-texte">
              {para}
            </p>
          ))}
          {about && <SpecList specs={about.specs} {...links} />}
        </Volet>
      )}
      {docs && (
        <Volet title={docs.title}>
          <div className="fiche-docs">
            {docs.specs.map((s) => (
              <a
                key={`${s.label}-${s.url}`}
                className="button"
                href={s.url}
                target="_blank"
                rel="noreferrer noopener"
              >
                {s.label}
                <span aria-hidden="true"> ↗</span>
              </a>
            ))}
          </div>
        </Volet>
      )}
      {parts.length > 0 && (
        <Volet title={t("Pièces de rechange")}>
          <ul className="fiche-texte list-none p-0 wrap-anywhere">
            {parts.map(({ numericId, title, variant }) => (
              <li key={variant ?? numericId}>
                <Link
                  className="flex min-h-touch items-center py-2"
                  to={links.keepQuote(`/app/catalogue/${numericId}${variant ? `?variante=${variant}` : ""}`)}
                >
                  <span className="underline underline-offset-3">{tidy(title)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Volet>
      )}
    </div>
  );
}

function DimensionDrawings({ images }: { images: Drawing[] }) {
  const { t } = useT();
  const [viewer, setViewer] = useState<{ index: number; trigger: HTMLButtonElement }>();
  const [failed, setFailed] = useState<string[]>([]);
  const available = images.filter((img) => !failed.includes(img.url));
  return (
    <>
      {available.map((img, index) => (
        <button
          key={img.url}
          type="button"
          className="fiche-plan"
          aria-label={`${t("Agrandir")} · ${img.alt}`}
          onClick={(e) => setViewer({ index, trigger: e.currentTarget })}
        >
          <img
            src={sized(img.url, 1040)}
            alt={img.alt}
            loading="lazy"
            onError={() => setFailed((prev) => [...prev, img.url])}
          />
          <span><Maximize2 size={14} aria-hidden />{t("Agrandir")}</span>
        </button>
      ))}
      {viewer && (
        <PhotoViewer
          images={available}
          title={t("Dimensions")}
          trigger={viewer.trigger}
          index={viewer.index}
          onIndex={(index) => setViewer({ ...viewer, index })}
          onClose={() => setViewer(undefined)}
        />
      )}
    </>
  );
}

// Une série de formats doit être lisible en entier. Si un segment n’a
// pas de libellé ou de mesure, conserver le texte du fabricant tel quel.
function formatRows(value: string) {
  const segments = value.split(/[;\n]/).map((s) => s.trim()).filter(Boolean);
  if (segments.length < 2) return [];
  const rows: Spec[] = [];
  for (const segment of segments) {
    const colon = segment.indexOf(":");
    const label = segment.slice(0, colon).trim();
    const measure = segment.slice(colon + 1).trim();
    if (colon < 1 || !label || !/\d/.test(measure)) return [];
    rows.push({ label: tidy(label), value: tidy(measure) });
  }
  return rows;
}

function formatKey(label: string) {
  return literalFold(label)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*\/\s*/g, "/")
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, "$1×");
}

// Le format complet prime sur une option commune à plusieurs finitions.
// En cas d'ambiguïté, laisser toutes les lignes au même niveau.
function currentFormat(rows: Spec[], vendor: string, variant?: Selection) {
  if (!variant) return;
  const title = formatKey(variant.title);
  const exact = rows.filter((s) => formatKey(s.label) === title);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;

  const options = new Set(variant.options.map((o) => formatKey(o.value)));
  // « Mocchina » est l'ancien libellé de la 9090/M (10 tasses) chez Alessi.
  if (vendor === "Alessi" && variant.sku.endsWith("-9090-M") && title === "10 tasses") {
    options.add("mocchina");
  }
  const matches = rows.filter((s) => options.has(formatKey(s.label)));
  return matches.length === 1 ? matches[0] : undefined;
}

function Dimensions({ specs, variant, ...links }: SpecLinks & { specs: Spec[]; variant?: Selection }) {
  const main = specs.find((s) => s.key === "custom.dimensions" || /^dimensions?$/i.test(s.label));
  const rows = main && formatRows(main.value);
  const measures = specs.filter((s) => s !== main);
  return (
    <>
      {main && (
        <div className="tabular-nums wrap-anywhere">
          {rows?.length ? (
            <SpecList specs={rows} current={currentFormat(rows, links.vendor, variant)} {...links} />
          ) : (
            <p className="fiche-texte">{tidy(main.value)}</p>
          )}
        </div>
      )}
      {measures.length > 0 && <SpecList specs={measures} {...links} />}
    </>
  );
}

function Volet({
  title,
  open,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="fiche-volet" open={open}>
      <summary>
        <span>{title}</span>
        <svg className="fiche-volet-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </summary>
      <div className="fiche-volet-corps">{children}</div>
    </details>
  );
}

/** Une liste libellé / valeur. Un designer ou une collection mène à sa page. */
function SpecList({ specs, current, ...links }: SpecLinks & { specs: Spec[]; current?: Spec }) {
  return (
    <dl className="fiche-liste">
      {specs.map((s) => (
        <div
          key={`${s.label}-${s.value}`}
          className={s.key === "custom.additional_dimensions" ? "fiche-precision" : undefined}
          aria-current={s === current ? "true" : undefined}
        >
          <dt>{s.label}</dt>
          <dd>
            <SpecValue spec={s} {...links} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SpecValue({ spec, vendor, keepQuote }: SpecLinks & { spec: Spec }) {
  if (spec.key === "custom.additional_dimensions") {
    return <span className="whitespace-pre-line">{tidy(spec.value.replace(/\s+·\s+/g, "\n"))}</span>;
  }
  if (spec.url)
    return (
      <a href={spec.url} target="_blank" rel="noreferrer noopener">
        {spec.value}
      </a>
    );
  if (spec.key && DESIGNER_KEYS.includes(spec.key))
    return <Link to={keepQuote(designerHref(spec.value, vendor))}>{spec.value}</Link>;

  if (spec.key && COLLECTION_KEYS.includes(spec.key))
    return <Link to={keepQuote(collectionHref(vendor, spec.value))}>{spec.value}</Link>;
  return <>{spec.value}</>;
}

/** Designer d'une fiche, lu dans ses caractéristiques (métachamp custom.designer). */
export function designerOf(groups: SpecGroup[]): string {
  for (const g of groups)
    for (const s of g.specs) if (s.key && DESIGNER_KEYS.includes(s.key)) return s.value;
  return "";
}
