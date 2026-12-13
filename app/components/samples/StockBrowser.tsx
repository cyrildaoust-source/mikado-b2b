import { Link } from "react-router";
import { byFamily, thumbUrl } from "../../domain/sample-stock";
import { useT } from "../../i18n/react";
import { StockThumb } from "./StockThumb";

type Row = { id?: number; vendor: string; model: string; finish: string; kind: string; group: string; note?: string };

const label = (r: Row) => (r.finish === "—" ? r.model : r.finish);

/**
 * Échantillons en main, vue compacte (13/12/2026, Cyril : voir tous les noms
 * de tissus sous « Vitra » est « abominable »). Une ligne par marque avec ses
 * familles de matière et leur nombre ; un clic sur la marque ouvre ses
 * familles, un clic sur une famille montre les échantillons avec leur photo.
 * Les photos ne se chargent qu'une fois la famille ouverte.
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
                <details key={f.family} className="stock-family" open={open || families.length === 1}>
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
                        {items.map((r) => (
                          <li key={`${r.model}|${r.finish}`} title={r.note || undefined}>
                            <StockThumb src={thumbUrl(r)} large />
                            <span>{label(r)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </details>
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}
