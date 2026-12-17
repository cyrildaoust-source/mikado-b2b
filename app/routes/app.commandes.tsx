import {
  Link,
  useLoaderData,
  type LoaderFunctionArgs,
} from "react-router";
import { customerQuotesHref } from "../domain/relations";
import { Disclosure } from "../components/Disclosure";
import { context, requireAdmin } from "../services/context.server";
import { loadOrders, type ProjectOrders } from "../services/orders.server";
import { brandStep, orderCounts, ORDER_VIEWS, orderView, receivedOf } from "../domain/order-status";
import type { BrandOrderView } from "../domain/orders";
import { BrandLines, BrandSchedule, orderDay } from "../components/orders/OrderControls";
import { BrandControls, DeliveredControl } from "../components/orders/TeamOrderControls";
import { useT } from "../i18n/react";
import { pageTitle } from "../domain/brand";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";
import { BrandLink } from "../components/catalog/BrandLink";

export const meta = () => [{ title: pageTitle("Commandes") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const url = new URL(request.url);
  const project = Number(url.searchParams.get("projet")) || null;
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
    view: orderView(url.searchParams.get("vue"), project ? projects[0]?.progress.step : undefined),
    project,
    deliveredTotal,
    deliveredPage: delivered.cut(
      projects.filter((p) => p.deliveredAt),
      deliveredTotal,
    ),
  };
}

type Row = { p: ProjectOrders; b: BrandOrderView };

function byBrand(projects: ProjectOrders[], step: "todo" | "ordered") {
  const map = new Map<string, Row[]>();
  for (const p of projects) {
    if (p.deliveredAt) continue;
    for (const b of p.brands) {
      if (brandStep(b) !== step) continue;
      const rows = map.get(b.vendor) ?? [];
      rows.push({ p, b });
      map.set(b.vendor, rows);
    }
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr"));
}

function ProjectInfo({ p }: { p: ProjectOrders }) {
  const { lang } = useT();

  return (
    <>
      <small className="muted">
        {p.customer && <Link to={customerQuotesHref(p.customer)}>{p.customer}</Link>}
        {p.owner && p.ownerId && <>{p.customer && " · "}<Link to={`/app/activite/${p.ownerId}`}>{p.owner}</Link></>}
        {p.since && <>{(p.customer || p.owner) && " · "}depuis le {orderDay(lang, p.since)}</>}
      </small>
      {p.access.length > 0 && <small>Accès : {p.access.join(" · ")}</small>}
    </>
  );
}

function ProjectName({ p }: { p: ProjectOrders }) {
  return (
    <div className="orders-project">
      <Link to={`/app/quotes/${p.quoteId}`}>
        {p.number} · {p.title}
      </Link>
      <ProjectInfo p={p} />
    </div>
  );
}

export default function Orders() {
  const { projects, shopifyError, view, project, deliveredTotal, deliveredPage } =
    useLoaderData<typeof loader>();
  const counts = orderCounts(projects, deliveredTotal);
  const base = project ? `?projet=${project}&` : "?";
  const step = view === "a-commander" ? "todo" : view === "en-route" ? "ordered" : null;
  const brands = step ? byBrand(projects, step) : [];
  const toDeliver =
    view === "a-livrer"
      ? projects.filter((p) => !p.deliveredAt && p.progress.step === "arrived")
      : view === "livres"
        ? deliveredPage.items
        : [];
  return (
    <main className="workspace admin-panel">
      <header className="list-header">
        <div>
          <h1>Commandes</h1>
          <p>Les architectes voient ce suivi par marque dans leur devis.</p>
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
        {ORDER_VIEWS.map((v) => (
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
                  <li key={p.quoteId} className="order-overview">
                    <div className="orders-project">
                      <Link to={`/app/quotes/${p.quoteId}`}>{p.number} · {p.title}</Link>
                      <BrandSchedule brand={b} />
                    </div>
                    <Disclosure
                      title={
                        <>
                          {step === "todo" ? "Préparer la commande" : "Réception"}
                          <span className="sr-only"> {vendor} · {p.number || p.title}</span>
                        </>
                      }
                      aside={`${receivedOf(b).total} pièce${receivedOf(b).total === 1 ? "" : "s"}`}
                      defaultOpen={Boolean(project)}>
                      <div className="orders-detail">
                        <ProjectInfo p={p} />
                        <BrandLines brand={b} quoteId={p.quoteId} editable />
                        <BrandControls quoteId={p.quoteId} brand={b} />
                      </div>
                    </Disclosure>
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
                    {p.brands.map((b, i) => (
                      <span key={b.vendor}>{i > 0 && " · "}<BrandLink vendor={b.vendor} /></span>
                    ))}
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
