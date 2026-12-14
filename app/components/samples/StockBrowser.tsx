import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Link } from "react-router";
import { byFamily, productsHref, productsQuery, thumbUrl } from "../../domain/sample-stock";
import { useT } from "../../i18n/react";
import { StockThumb } from "./StockThumb";

const countsSchema = z.record(z.string(), z.number());

type Row = { id?: number; vendor: string; model: string; finish: string; kind: string; group: string; note?: string };

const label = (r: Row) => (r.finish === "—" ? r.model : r.finish);

/**
 * Échantillons en main, vue compacte (13/12/2026, Cyril : voir tous les noms
 * de tissus sous « Vitra » est « abominable »). Une ligne par marque avec ses
 * familles de matière et leur nombre ; un clic sur la marque ouvre ses
 * familles, un clic sur une famille montre les échantillons avec leur photo.
 * Les photos ne se chargent qu'une fois la famille ouverte, comme le nombre de
 * produits du catalogue de chaque échantillon (lien « Voir les produits »,
 * 14/12/2026).
 */
export function StockBrowser({
  rows,
  editHref,
  open = false,
}: {
  rows: Row[];
  editHref?: (vendor: string) => string;
  /** Tout ouvert, pour une recherche. */
  open?: boolean;
}) {
  const { t, tx } = useT();
  const vendors = new Map<string, Row[]>();
  for (const r of rows) vendors.set(r.vendor, [...(vendors.get(r.vendor) ?? []), r]);
  return (
    <div className="stock-browser">
      {[...vendors].map(([vendor, list]) => {
        const families = byFamily(list);
        return (
          <details key={vendor} className="stock-brand" open={open || vendors.size === 1}>
            <summary>
              <strong className="stock-brand-name">{vendor}</strong>
              <span className="muted">{tx("{total} en main", { total: list.length })}</span>
              <span className="stock-brand-families">
                {families.map((f) => (
                  <span key={f.family} className="stock-chip">
                    {t(f.family)} <span className="muted">{f.count}</span>
                  </span>
                ))}
              </span>
            </summary>
            <div className="stock-brand-body">
              {editHref && (
                <Link to={editHref(vendor)} className="text-button stock-brand-edit">
                  {t("Modifier")}
                </Link>
              )}
              {families.map((f) => (
                <Family key={f.family} family={f} open={open || families.length === 1} />
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}

type FamilyGroup = { family: string; count: number; groups: [string, Row[]][] };

/** Une famille de matière ; à l'ouverture, le nombre de produits de chaque échantillon. */
function Family({ family: f, open }: { family: FamilyGroup; open: boolean }) {
  const { t } = useT();
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const asked = useRef(false);
  const ref = useRef<HTMLDetailsElement>(null);
  function load() {
    if (asked.current) return;
    asked.current = true;
    const queries = [...new Set(f.groups.flatMap(([, items]) => items.map(productsQuery)))].filter(Boolean);
    const chunks: string[][] = [];
    for (let i = 0; i < queries.length; i += 100) chunks.push(queries.slice(i, i + 100));
    void Promise.all(
      chunks.map((chunk) => {
        const p = new URLSearchParams();
        chunk.forEach((q) => p.append("q", q));
        return fetch(`/app/echantillons/produits?${p}`, { credentials: "same-origin" }).then((r) =>
          r.ok ? r.json().then((d) => countsSchema.parse(d)) : {},
        );
      }),
    )
      .then((parts) => setCounts(Object.assign({}, ...parts)))
      .catch(() => (asked.current = false));
  }
  // Famille déjà ouverte : lue quand elle paraît à l'écran (une marque repliée
  // ne la montre pas), jamais pendant le chargement de la page.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && el.open) {
        load();
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <details
      ref={ref}
      className="stock-family"
      open={open}
      onToggle={(e) => {
        if (e.currentTarget.open) load();
      }}
    >
      <summary>
        {t(f.family)} <span className="muted">{f.count}</span>
      </summary>
      {f.groups.map(([group, items]) => (
        <div key={group} className="stock-family-group">
          {(f.groups.length > 1 || group !== items[0]?.finish) && (
            <h4>
              {group} <span className="muted">{items.length}</span>
            </h4>
          )}
          <ul className="stock-mini-cards">
            {items.map((r) => {
              const n = counts?.[productsQuery(r)] ?? 0;
              return (
                <li key={`${r.model}|${r.finish}`} title={r.note || undefined}>
                  <StockThumb src={thumbUrl(r)} large />
                  <span>{label(r)}</span>
                  {n > 0 && (
                    <Link to={productsHref(r)} className="stock-products">
                      {t("Voir les produits")} <span className="muted">({n})</span>
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </details>
  );
}
