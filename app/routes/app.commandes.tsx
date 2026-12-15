import { Count } from "~/components/ui/count";
import {
  Link,
  useLoaderData,
  type LoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { SortBar, SortSheet, onlySortChanged, sortRows, useSort } from "../components/lists/Sort";
import { context, isExternal, requireAdmin } from "../services/context.server";
import { loadOrders, type ProjectOrders } from "../services/orders.server";
import { loadPurchases } from "../services/supplier-orders.server";
import { brandStep, type BrandOrderView } from "../domain/orders";
import {
  BrandControls,
  BrandLines,
  BrandSchedule,
  DeliveredControl,
  orderDay,
} from "../components/orders/OrderControls";
import { pageTitle } from "../domain/brand";
import { money } from "../domain/format";

export const meta = () => [{ title: pageTitle("Commandes") }];

// Commandes par marque (Cyril, 02/12/2026) : ce qui reste à commander chez
// chaque marque, ce qui est en route, ce qui est arrivé et reste à livrer.
// Shopify garde la confirmation de commande et le stock.

const VIEWS = [
  { key: "a-commander", label: "À commander" },
  { key: "en-route", label: "En route" },
  { key: "a-livrer", label: "En boutique" },
  { key: "livres", label: "Livrés" },
] as const;
type View = (typeof VIEWS)[number]["key"];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  if (isExternal(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
  const url = new URL(request.url);
  const project = Number(url.searchParams.get("projet")) || null;
  const view = (VIEWS.find((v) => v.key === url.searchParams.get("vue"))?.key ??
    "a-commander") as View;
  // Constat 16 : Commandé et Arrivé lus sur les bons Shopify (brand.link).
  const { projects, shopifyError, purchasesRead, deliveredTotal, deliveredShown } =
    await loadOrders(c.shop, c.admin, {
      quoteId: project ?? undefined,
      purchases: () => loadPurchases(c.demo),
    });
  return { projects, shopifyError, purchasesRead, view, project, deliveredTotal, deliveredShown };
}

type Row = { p: ProjectOrders; b: BrandOrderView };

/** Changer de tri ne relit pas les commandes : elles se trient à l'écran. */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return onlySortChanged(args) ? false : args.defaultShouldRevalidate;
}

/** Montant HTVA ou date de la commande (contresignature, ou livraison). */
const sortValue = (p: ProjectOrders, key: "montant" | "date") => {
  if (key === "montant") return p.net;
  const d = p.deliveredAt ?? p.since;
  return d ? new Date(d).getTime() : null;
};

function rowsFor(projects: ProjectOrders[], view: View) {
  const open = projects.filter((p) => !p.deliveredAt);
  const rows: Row[] = open.flatMap((p) => p.brands.map((b) => ({ p, b })));
  if (view === "a-commander") return rows.filter((r) => brandStep(r.b) === "todo");
  if (view === "en-route") return rows.filter((r) => brandStep(r.b) === "ordered");
  return [];
}

function byBrand(rows: Row[]) {
  const map = new Map<string, Row[]>();
  for (const r of rows) map.set(r.b.vendor, [...(map.get(r.b.vendor) ?? []), r]);
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr"));
}

function ProjectName({ p }: { p: ProjectOrders }) {
  return (
    <div className="orders-project">
      <Link to={`/app/quotes/${p.quoteId}`} className="lt-title" title={`${p.number ?? ""} · ${p.title}`}>
        {p.number} · {p.title}
      </Link>
      <small className="muted lt-wrap">
        {[p.customer || null, p.owner, p.since && `depuis le ${orderDay(p.since)}`, `${money(p.net)} HTVA`]
          .filter(Boolean)
          .join(" · ")}
      </small>
      {p.access.length > 0 && <small className="orders-access">Accès : {p.access.join(" · ")}</small>}
    </div>
  );
}

export default function Orders() {
  const { projects, shopifyError, view, project, deliveredTotal, deliveredShown } =
    useLoaderData<typeof loader>();
  const counts: Record<View, number> = {
    "a-commander": rowsFor(projects, "a-commander").length,
    "en-route": rowsFor(projects, "en-route").length,
    "a-livrer": projects.filter((p) => !p.deliveredAt && p.progress.step === "arrived").length,
    // Constat 76 : compté sur l'ensemble, même si seuls les plus récents s'affichent.
    livres: deliveredTotal,
  };
  const base = project ? `?projet=${project}&` : "?";
  // Tri dans l'adresse (constat 5) : par défaut, la plus ancienne d'abord.
  const sort = useSort({ key: "date", dir: "asc" });
  const brands = byBrand(rowsFor(projects, view)).map(
    ([vendor, rows]) => [vendor, sortRows(rows, sort, (r, key) => sortValue(r.p, key))] as const,
  );
  const toDeliver = sortRows(
    view === "a-livrer"
      ? projects.filter((p) => !p.deliveredAt && p.progress.step === "arrived")
      : view === "livres"
        ? projects.filter((p) => p.deliveredAt)
        : [],
    sort,
    sortValue,
  );
  return (
    <main className="workspace orders-page">
      <header className="list-header">
        <div>
          <h1>Commandes</h1>
        </div>
      </header>
      {project && (
        <p className="notice">
          Un seul projet. <Link to={`?vue=${view}`}>Tous les projets</Link>
        </p>
      )}
      {shopifyError && (
        <p className="notice">
          Shopify n’a pas répondu : des lignes anciennes sont « Sans marque ».
        </p>
      )}
      <nav className="orders-tabs" aria-label="Étape">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            to={`${base}vue=${v.key}`}
            aria-current={v.key === view ? "page" : undefined}
          >
            {v.label} <span>{counts[v.key]}</span>
          </Link>
        ))}
      </nav>
      <div className="lt-filters lt-bare">
        <SortBar sort={sort} />
        <SortSheet sort={sort} />
      </div>
      {(view === "a-commander" || view === "en-route") &&
        (brands.length ? (
          brands.map(([vendor, rows]) => (
            <section key={vendor} className="list-card orders-group">
              <h2>
                {vendor}<Count>{rows.length} projet{rows.length > 1 ? "s" : ""}</Count>
              </h2>
              <ul className="orders-list">
                {rows.map(({ p, b }) => (
                  <li key={p.quoteId}>
                    <ProjectName p={p} />
                    <div className="orders-detail">
                      <BrandLines brand={b} quoteId={p.quoteId} editable />
                      {brandStep(b) !== "ordered" && <BrandSchedule brand={b} />}
                    </div>
                    <BrandControls quoteId={p.quoteId} brand={b} />
                  </li>
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="list-card orders-empty muted">
            {view === "a-commander"
              ? "Rien à commander."
              : "Aucune commande en route."}
          </p>
        ))}
      {view === "livres" && deliveredTotal > deliveredShown && (
        <p className="notice">
          Les {deliveredShown} livraisons les plus récentes sur {deliveredTotal}.
        </p>
      )}
      {(view === "a-livrer" || view === "livres") &&
        (toDeliver.length ? (
          <section className="list-card orders-group">
            <ul className="orders-list">
              {toDeliver.map((p) => (
                <li key={p.quoteId}>
                  <ProjectName p={p} />
                  <p className="orders-lines muted">
                    {p.brands.map((b) => b.vendor).join(" · ")}
                  </p>
                  <DeliveredControl quoteId={p.quoteId} deliveredAt={p.deliveredAt} />
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="list-card orders-empty muted">
            {view === "a-livrer"
              ? "Aucun projet en boutique."
              : "Aucun projet livré."}
          </p>
        ))}
    </main>
  );
}
