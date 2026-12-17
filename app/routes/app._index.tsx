import {
  redirect,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
} from "react-router";
import {
  canCreateQuotes,
  context,
  isMikadoDesk,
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
import { action } from "./app.devis";
import { pageTitle } from "../domain/brand";
import { firmMissing, getFirm } from "../services/firm.server";
import { practicePending } from "../services/practice.server";
import { loadFeed } from "../services/account.server";
import { isFeedActor } from "../domain/account";
import { langOfMatches, translate } from "../i18n/core";

export { action };
export const meta = ({ matches, data }: {
  matches: { id?: string; data?: unknown }[];
  data?: { admin: boolean; canQuote: boolean };
}) => [
  { title: pageTitle(translate(langOfMatches(matches), data?.admin && !data.canQuote ? "Synthèse des projets" : "Accueil")) },
];

export async function loader(args: LoaderFunctionArgs) {
  const c = await context(args.request);
  const url = new URL(args.request.url);
  if (isMikadoDesk(c) && url.searchParams.get("vue") !== "projets")
    throw redirect("/app/admin");
  const canQuote = canCreateQuotes(c);
  const architect = c.user && c.user.role !== "admin" ? c.user : null;
  const who = url.searchParams.get("qui");
  const [dashboard, tier, firm, feed] = await Promise.all([
    loadDashboard(c.shop, ownerScope(c), c.admin, c.demo),
    architect
      ? architectStatus(c.shop, architect.id)
      : c.demo && canQuote
        ? demoStatus(c.shop)
        : null,
    architect && !c.demo ? getFirm(architect.id) : null,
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
    dashboard,
    tier,
    name: c.demo ? "" : firstName(c.user?.name),
    admin: c.user?.role === "admin",
    canQuote,
    demo: c.demo,
    firmMissing: firm ? firmMissing(firm) : [],
    practice:
      architect && !c.demo
        ? url.searchParams.get("pratique") === "merci"
          ? ("thanks" as const)
          : (await practicePending({ ...architect, house: Boolean(architect.team) }))
            ? ("pending" as const)
            : null
        : null,
    house: Boolean(c.user?.team),
    feed,
  };
}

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
      error={result && "error" in result ? result.error : undefined}
    />
  );
}
