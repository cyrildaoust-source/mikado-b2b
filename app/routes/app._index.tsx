import {
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
} from "react-router";
import { openIssues } from "../services/delivery-issues.server";
import {
  canCreateQuotes,
  context,
  ownerScope,
} from "../services/context.server";
import { loadDashboard } from "../services/dashboard.server";
import {
  acceptedHistory,
  architectStatus,
  listClasses,
} from "../services/classes.server";
import { loyaltyStatus } from "../domain/dashboard";
import { firstName } from "../domain/dashboard";
import { DashboardView } from "../components/dashboard/Dashboard";
import Quotes, { loader as quotesLoader, action } from "./app.devis";
import { pageTitle } from "../domain/brand";
import { firmMissing, getFirm } from "../services/firm.server";
import { practicePending } from "../services/practice.server";
import { loadFeed } from "../services/account.server";
import { isFeedActor } from "../domain/account";
import {
  projectPurchase,
  supplierOrders,
  type ProjectPurchase,
  type SupplierBlock,
} from "../domain/supplier-orders";
import type { Dashboard } from "../services/dashboard.server";
import { langOfMatches, translate } from "../i18n/core";

// Accueil. Outil pro : le tableau de bord du compte. Dans l'admin Shopify,
// l'accueil reste la liste des devis, comme avant.
export { action };
export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Accueil")) },
];

export async function loader(args: LoaderFunctionArgs) {
  const c = await context(args.request);
  if (c.embedded)
    return { kind: "list" as const, ...(await quotesLoader(args)) };
  const architect = c.user && c.user.role !== "admin" ? c.user : null;
  const url = new URL(args.request.url);
  const who = url.searchParams.get("qui");
  // Quatre lectures indépendantes : lancées ensemble, la page attend la plus
  // longue et non leur somme.
  const [dashboard, tier, firm, feed] = await Promise.all([
    loadDashboard(c.shop, ownerScope(c), c.admin, c.demo),
    // Classe et remise : pour une architecte, et en démo pour voir le bloc.
    architect
      ? architectStatus(c.shop, architect.id)
      : c.demo
        ? demoStatus(c.shop)
        : null,
    // Audit du 07/12/2026 : le PDF demandait la fiche du bureau au dernier
    // moment. L'accueil dit dès l'arrivée ce qui manque.
    architect && canCreateQuotes(c) && !c.demo ? getFirm(architect.id) : null,
    // « Ce qui se passe » quitte « Mon compte » pour l'accueil (Cyril,
    // 09/12/2026) : le compte ne garde que ses réglages.
    architect
      ? loadFeed(
          c.shop,
          ownerScope(c),
          new Date(),
          Number(url.searchParams.get("page")) || 1,
          isFeedActor(who) ? who : null,
        )
      : null,
  ]);
  return {
    kind: "dashboard" as const,
    dashboard,
    tier,
    name: c.demo ? "" : firstName(c.user?.name),
    admin: c.user?.role === "admin",
    canQuote: canCreateQuotes(c),
    demo: c.demo,
    firmMissing: firm ? firmMissing(firm) : [],
    // Questionnaire de pratique (Cyril, 13/12/2026) : rappel tant qu'il n'est
    // ni rempli ni remis à plus tard, merci au retour.
    practice:
      architect && !c.demo
        ? url.searchParams.get("pratique") === "merci"
          ? ("thanks" as const)
          : (await practicePending({ ...architect, house: Boolean(architect.team) }))
            ? ("pending" as const)
            : null
        : null,
    // Compte Mikado Studio : pas de parrainage entre comptes de la boutique.
    house: Boolean(c.user?.team),
    feed,
    // Commandes fournisseurs (Cyril, 13/12/2026) : l'équipe seule.
    supplier:
      c.user?.role === "admin" ? await loadSupplier(c.demo, dashboard) : null,
    // Problèmes à la livraison pas encore réglés (14/12/2026) : l'équipe seule.
    issues: c.user?.role === "admin" ? await openIssues(c.shop).catch(() => []) : [],
  };
}

/** Bons de commande Shopify, en lecture seule (version 2026-10 de l'API). */
async function loadSupplier(
  demo: boolean,
  dashboard: Dashboard,
): Promise<SupplierBlock> {
  const { demoPurchaseOrders, readPurchaseOrders, PURCHASE_API_VERSION } =
    await import("../services/supplier-orders.server");
  let result;
  if (demo)
    result = {
      state: "ok" as const,
      orders: demoPurchaseOrders(),
      truncated: false,
    };
  else {
    const { standaloneAdmin } = await import("../services/admin-client.server");
    result = await readPurchaseOrders(standaloneAdmin(PURCHASE_API_VERSION));
  }
  if (result.state !== "ok") return result;
  const projects: Record<number, ProjectPurchase> = {};
  for (const q of dashboard.quotes) {
    const p = projectPurchase(q.skus, result.orders);
    if (p) projects[q.id] = p;
  }
  return {
    state: "ok",
    summary: supplierOrders(result.orders),
    truncated: result.truncated,
    projects,
  };
}

/** Démo : les classes de la base locale, avec le chiffre de tous les devis. */
async function demoStatus(shop: string) {
  const classes = await listClasses();
  if (!classes.length) return null;
  const now = new Date();
  const all = [
    ...(await acceptedHistory(shop, null, now, true)).values(),
  ].flat();
  return loyaltyStatus(classes, null, all, null, now);
}

export default function Home() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  if (data.kind === "list") return <Quotes />;
  return (
    <DashboardView
      data={data.dashboard}
      name={data.name}
      tier={data.tier}
      admin={data.admin}
      demo={data.demo}
      canQuote={data.canQuote}
      firmMissing={data.firmMissing}
      practice={data.practice}
      house={data.house}
      feed={data.feed}
      supplier={data.supplier}
      issues={data.issues}
      error={result && "error" in result ? result.error : undefined}
    />
  );
}
