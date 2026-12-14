import { useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  redirect,
  useLoaderData,
  useNavigation,
  useSearchParams,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { context } from "../services/context.server";
import { countNotebooks, createNotebook, importLegacy, listNotebooks, whoOf } from "../services/carnets.server";
import { CarnetGrid } from "../components/carnet/CarnetGrid";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";
import { pageTitle } from "../domain/brand";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";

type Filter = "all" | "free" | "linked";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Carnets")) },
];

/**
 * Carnets (Cyril, 10/12/2026) : des notes prises à la volée, sans projet
 * obligatoire. Un carnet se rattache à un projet plus tard, ou jamais.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const who = whoOf(c);
  // Les notes de l'ancien carnet du devis arrivent ici une fois, rattachées.
  await importLegacy(who, c.shop).catch((e) => console.error("Reprise de l'ancien carnet", e));
  // Onglet, recherche et « Voir plus » lus dans l'adresse : la base ne
  // renvoie que la tranche affichée (14/12/2026). Chaque carte décode sa
  // première page pour l'aperçu : 24 par tranche.
  const url = new URL(request.url);
  const vue = url.searchParams.get("vue");
  const filter: Filter = vue === "free" || vue === "linked" ? vue : "all";
  const search = (url.searchParams.get("q") || "").slice(0, 100);
  const page = voirPlus(url, "plus", 24);
  const [rows, counts] = await Promise.all([
    listNotebooks(who, {
      unattached: filter === "free",
      linked: filter === "linked",
      search,
      take: page.take,
    }),
    countNotebooks(who, search),
  ]);
  return {
    notebooks: page.cut(rows, counts[filter]),
    counts,
    filter,
    search,
    me: who.userId,
    now: new Date().toISOString(),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  const form = await request.formData();
  if (form.get("intent") !== "create") throw new Response("Action inconnue", { status: 400 });
  const n = await createNotebook(whoOf(c), { shop: c.shop });
  return redirect(`/app/carnets/${n.id}`);
}



export default function Carnets() {
  const { t } = useT();
  const { notebooks, counts, filter, search, me, now } = useLoaderData<typeof loader>();
  const [, setParams] = useSearchParams();
  const [query, setQuery] = useState(search);
  const nav = useNavigation();
  const creating = nav.state !== "idle" && nav.formMethod === "POST" && nav.formAction === "/app/carnets?index";
  const shown = notebooks.items;
  // Recherche dans la base, 250 ms après la dernière frappe ; une recherche
  // repart de la première tranche.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const params = (vue: Filter, q: string) => {
    const p: Record<string, string> = {};
    if (vue !== "all") p.vue = vue;
    if (q.trim()) p.q = q.trim();
    return p;
  };
  const anyNotebook = counts.all > 0 || search !== "";
  const tabs: [Filter, string][] = [
    ["all", "Tous"],
    ["free", "Sans projet"],
    ["linked", "Rattachés à un projet"],
  ];
  return (
    <main className="workspace cn-list-page">
      <header className="cn-head">
        <div>
          <h1>{t("Carnets")}</h1>
          <p className="cn-lede">
            {t("Écrivez, dessinez au doigt ou au stylet, posez vos photos. Un carnet se rattache à un projet quand vous voulez, ou jamais.")}
          </p>
        </div>
        <Form method="post" className="cn-head-actions">
          <button className="button primary" name="intent" value="create" disabled={creating}>
            {creating ? t("Ouverture…") : t("Nouveau carnet")}
          </button>
        </Form>
      </header>
      {anyNotebook ? (
        <>
          <div className="cn-toolbar">
            <nav className="cn-tabs" aria-label={t("Carnets affichés")}>
              {tabs.map(([key, label]) => (
                <Link
                  key={key}
                  to={`/app/carnets?${new URLSearchParams(params(key, query))}`}
                  replace
                  preventScrollReset
                  aria-current={filter === key ? "page" : undefined}
                >
                  {label} <span className="cn-count">{counts[key]}</span>
                </Link>
              ))}
            </nav>
            <input
              type="search"
              className="cn-search"
              placeholder={t("Chercher un carnet, un projet, un client")}
              aria-label={t("Chercher un carnet")}
              value={query}
              onChange={(e) => {
                const q = e.target.value;
                setQuery(q);
                clearTimeout(timer.current);
                timer.current = setTimeout(
                  () => setParams(params(filter, q), { replace: true, preventScrollReset: true }),
                  250,
                );
              }}
            />
          </div>
          {shown.length ? (
            <CarnetGrid notebooks={shown} now={now} me={me} />
          ) : (
            <p className="cn-none">{t("Aucun carnet ici.")}</p>
          )}
          <VoirPlus page={notebooks} />
        </>
      ) : (
        <div className="cn-empty">
          <h2>{t("Aucun carnet pour l'instant")}</h2>
          <p>
            {t("Sur place ou en rendez-vous, ouvrez un carnet : des pages blanches pour noter, croquer, prendre des photos et les annoter. Rattachez-le au projet le jour où il se concrétise.")}
          </p>
          <Form method="post">
            <button className="button primary" name="intent" value="create" disabled={creating}>
              {t("Nouveau carnet")}
            </button>
          </Form>
        </div>
      )}
    </main>
  );
}
