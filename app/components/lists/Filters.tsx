/**
 * Onglets-vues avec compteur et filtres en pastilles (audit du 14/12/2026,
 * constat 6). Tout vit dans l'adresse : le serveur filtre, un lien partagé
 * rouvre la même liste.
 */
import type { ReactNode } from "react";
import { Form, Link, useLocation } from "react-router";
import { useT } from "../../i18n/react";

export type ViewTab = { key: string; label: string; count?: number };

/** Adresse courante avec des paramètres changés ; la pagination repart de 1. */
function useHref() {
  const { pathname, search } = useLocation();
  return (changes: Record<string, string | null>) => {
    const p = new URLSearchParams(search);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, v);
    }
    p.delete("page");
    const q = p.toString();
    return q ? `${pathname}?${q}` : pathname;
  };
}

export function ViewTabs({
  tabs,
  more = [],
  current,
  param,
  fallback,
  label,
}: {
  tabs: ViewTab[];
  /** Vues rares, derrière « … ». */
  more?: ViewTab[];
  current: string;
  param: string;
  /** Vue de l'adresse sans paramètre. */
  fallback: string;
  label: string;
}) {
  const { t } = useT();
  const href = useHref();
  const to = (key: string) => href({ [param]: key === fallback ? null : key });
  const rare = more.find((v) => v.key === current);
  const count = (v: ViewTab) =>
    v.count === undefined ? null : <span className="lt-count">{v.count}</span>;
  return (
    <nav className="lt-tabs" aria-label={label}>
      {tabs.map((v) => (
        <Link
          key={v.key}
          to={to(v.key)}
          replace
          preventScrollReset
          aria-current={v.key === current ? "page" : undefined}
        >
          {v.label} {count(v)}
        </Link>
      ))}
      {more.length > 0 && (
        <details className="lt-more">
          <summary aria-current={rare ? "page" : undefined} title={t("Autres vues")}>
            {rare ? (
              <>
                {rare.label} {count(rare)}
              </>
            ) : (
              <span aria-label={t("Autres vues")}>…</span>
            )}
          </summary>
          <ul>
            {more.map((v) => (
              <li key={v.key}>
                <Link
                  to={to(v.key)}
                  replace
                  preventScrollReset
                  aria-current={v.key === current ? "page" : undefined}
                >
                  {v.label} {count(v)}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </nav>
  );
}

export type Chip = {
  /** Nom court : « Architecte », « Montant », « Date ». */
  label: string;
  /** Valeur appliquée, lisible ; null si le filtre est libre. */
  value: string | null;
  /** Paramètres de l'adresse que ce filtre pose. */
  params: string[];
  /** Champs du filtre, envoyés en GET avec le reste de l'adresse. */
  fields: ReactNode;
};

export function FilterChips({ chips }: { chips: Chip[] }) {
  const { t } = useT();
  const href = useHref();
  const { pathname, search } = useLocation();
  const current = new URLSearchParams(search);
  return (
    <div className="lt-chips">
      {chips.map((c) => {
        const keep = [...current.entries()].filter(
          ([k]) => !c.params.includes(k) && k !== "page",
        );
        return c.value ? (
          <span key={c.label} className="lt-chip is-on">
            <span>
              {c.label} : {c.value}
            </span>
            <Link
              to={href(Object.fromEntries(c.params.map((k) => [k, null])))}
              replace
              preventScrollReset
              aria-label={t("Retirer le filtre {label}", { label: c.label })}
              title={t("Retirer le filtre {label}", { label: c.label })}
            >
              ×
            </Link>
          </span>
        ) : (
          <details key={c.label} className="lt-chip">
            <summary>+ {c.label}</summary>
            <Form method="get" action={pathname} className="lt-chip-form" preventScrollReset>
              {keep.map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              {c.fields}
              <button className="primary">{t("Appliquer")}</button>
            </Form>
          </details>
        );
      })}
    </div>
  );
}
