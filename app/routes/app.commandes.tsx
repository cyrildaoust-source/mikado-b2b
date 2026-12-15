import {
  Link,
  useLoaderData,
  type LoaderFunctionArgs,
} from "react-router";
import { context, isExternal, requireAdmin } from "../services/context.server";
import { loadOrders, type ProjectOrders } from "../services/orders.server";
import { brandStep, type BrandOrderView } from "../domain/orders";
import { BrandLines, BrandSchedule, orderDay } from "../components/orders/OrderControls";
import { BrandControls, DeliveredControl } from "../components/orders/TeamOrderControls";
import { pageTitle } from "../domain/brand";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";
import { BrandLink } from "../components/catalog/BrandLink";

export const meta = () => [{ title: pageTitle("Commandes") }];

// Commandes par marque (Cyril, 02/12/2026) : ce qui reste à commander chez
// chaque marque, ce qui est en route, ce qui est arrivé et reste à livrer.
// Shopify garde la confirmation de commande et le stock.

const VIEWS = [
  { key: "a-commander", label: "À commander" },
  { key: "en-route", label: "En route" },
  { key: "a-livrer", label: "À livrer" },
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
  // Projets livrés : 25 par tranche, « Voir plus » pour les suivants
  // (14/12/2026). Les projets en cours sont tous là : c'est le travail du jour.
  const delivered = voirPlus(url, "livres");
  const { projects, shopifyError, deliveredTotal } = await loadOrders(c.shop, c.admin, {
    quoteId: project ?? undefined,
    delivered: delivered.take,
  });
  return {
    projects,
    shopifyError,
    view,
    project,
    deliveredTotal,
    deliveredPage: delivered.cut(
      projects.filter((p) => p.deliveredAt),
      deliveredTotal,
    ),
  };
}

type Row = { p: ProjectOrders; b: BrandOrderView };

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
      <Link to={`/app/quotes/${p.quoteId}`}>
        {p.number} · {p.title}
      </Link>
      <small className="muted">
        {[p.customer || null, p.owner, p.since && `depuis le ${orderDay(p.since)}`]
          .filter(Boolean)
          .join(" · ")}
      </small>
      {p.access.length > 0 && <small>Accès : {p.access.join(" · ")}</small>}
    </div>
  );
}

export default function Orders() {
  const { projects, shopifyError, view, project, deliveredTotal, deliveredPage } =
    useLoaderData<typeof loader>();
  const counts: Record<View, number> = {
    "a-commander": rowsFor(projects, "a-commander").length,
    "en-route": rowsFor(projects, "en-route").length,
    "a-livrer": projects.filter((p) => !p.deliveredAt && p.progress.step === "arrived").length,
    // Constat 76 : compté sur l'ensemble, même si seuls les plus récents s'affichent.
    livres: deliveredTotal,
  };
  const base = project ? `?projet=${project}&` : "?";
  const brands = byBrand(rowsFor(projects, view));
  const toDeliver =
    view === "a-livrer"
      ? projects.filter((p) => !p.deliveredAt && p.progress.step === "arrived")
      : view === "livres"
        ? deliveredPage.items
        : [];
  return (
    <main className="workspace">
      <header className="list-header">
        <div>
          <h1>Commandes</h1>
          <p>
            Les projets contresignés, marque par marque : ce qui reste à
            commander, ce qui est en route et ce qui attend la livraison.
            L’architecte voit le même suivi dans son devis.
          </p>
        </div>
      </header>
      {project && (
        <p className="notice">
          Un seul projet affiché. <Link to={`?vue=${view}`}>Voir tous les projets</Link>
        </p>
      )}
      {shopifyError && (
        <p className="notice">
          Shopify n’a pas répondu : certaines lignes anciennes sont classées
          « Sans marque » en attendant.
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
      {(view === "a-commander" || view === "en-route") &&
        (brands.length ? (
          brands.map(([vendor, rows]) => (
            <section key={vendor} className="list-card orders-group">
              <h2>
                <BrandLink vendor={vendor} /> <span className="muted">· {rows.length} projet{rows.length > 1 ? "s" : ""}</span>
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
              ? "Rien à commander pour le moment. Un projet arrive ici dès que l’architecte contresigne l’acceptation de son client."
              : "Aucune commande en route."}
          </p>
        ))}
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
              ? "Aucun projet complet à livrer : il apparaît ici quand toutes ses marques sont arrivées."
              : "Aucun projet livré pour le moment."}
          </p>
        ))}
      {view === "livres" && <VoirPlus page={deliveredPage} />}
    </main>
  );
}
