import { useCatalogueLinks } from "../catalog/QuoteDestination";
import { BrandLink } from "../catalog/BrandLink";
import { Disclosure } from "../Disclosure";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { byFamily, productsHref, productsQuery, thumbUrl } from "../../domain/sample-stock";
import { useT } from "../../i18n/react";
import { StockThumb } from "./StockThumb";

type Row = { id?: number; vendor: string; model: string; finish: string; kind: string; group: string; note?: string };

const label = (r: Row) => (r.finish === "—" ? r.model : r.finish);

export function StockBrowser({
  rows,
  editHref,
  open = false,
}: {
  rows: Row[];
  editHref?: (vendor: string) => string;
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
          <div key={[vendor, open || vendors.size === 1].join("/")} className="grid gap-1">
            <strong className="stock-brand-name"><BrandLink vendor={vendor} /></strong>
            <Disclosure
            className="stock-brand"
            defaultOpen={open || vendors.size === 1}
            title={<span className="flex flex-wrap items-baseline gap-2">
              <span className="sr-only">{vendor} </span>
              <span className="muted">{tx("{total} en main", { total: list.length })}</span>
              <span className="stock-brand-families">
                {families.map((f) => (
                  <span key={f.family} className="stock-chip">
                    {t(f.family)} <span className="muted">{f.count}</span>
                  </span>
                ))}
              </span>
            </span>}
          >
            <div className="stock-brand-body">
              {editHref && (
                <Link to={editHref(vendor)} className="text-button stock-brand-edit">
                  {t("Modifier")}
                </Link>
              )}
              {families.map((f) => (
                <Family key={[f.family, open || families.length === 1].join("/")} family={f} open={open || families.length === 1} />
              ))}
            </div>
            </Disclosure>
          </div>
        );
      })}
    </div>
  );
}

type FamilyGroup = { family: string; count: number; groups: [string, Row[]][] };

function Family({ family: f, open }: { family: FamilyGroup; open: boolean }) {
  const keepQuote = useCatalogueLinks();
  const { t } = useT();
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const asked = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    if (asked.current) return;
    asked.current = true;
    const queries = [...new Set(f.groups.flatMap(([, items]) => items.map(productsQuery)))].filter(Boolean);
    const chunks: string[][] = [];
    for (let i = 0; i < queries.length; i += 100) chunks.push(queries.slice(i, i + 100));
    void Promise.all(
      chunks.map((chunk) => {
        const p = new URLSearchParams();
        chunk.forEach((q) => p.append("q", q));
        return fetch(`/app/echantillons/produits?${p}`, { credentials: "same-origin" }).then(async (r) => {
          if (!r.ok) return {};
          const [{ stockCounts }, data] = await Promise.all([import("./stock-counts"), r.json()]);
          return stockCounts.parse(data);
        });
      }),
    )
      .then((parts) => setCounts(Object.assign({}, ...parts)))
      .catch(() => (asked.current = false));
  }, [f]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        load();
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [load]);
  return (
    <Disclosure
      className="stock-family"
      defaultOpen={open}
      onOpenChange={(expanded) => expanded && load()}
      keepMounted
      title={t(f.family)}
      aside={f.count}
    >
      <div ref={ref}>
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
                      <Link to={keepQuote(productsHref(r))} className="stock-products">
                        {t("Voir les produits")} <span className="muted">({n})</span>
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </Disclosure>
  );
}
