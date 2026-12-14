import { useMemo, useState } from "react";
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
import { createNotebook, importLegacy, listNotebooks, whoOf } from "../services/carnets.server";
import { CarnetGrid, projectLabel } from "../components/carnet/CarnetGrid";
import { displayTitle } from "../domain/carnet";
import { pageTitle } from "../domain/brand";
import carnetCss from "../styles/carnet.css?url";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";

/** Feuille des carnets : chargée par leurs pages seules (constat 21, 14/12/2026). */
export const links = () => [{ rel: "stylesheet", href: carnetCss }];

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
  return {
    notebooks: await listNotebooks(who),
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

type Filter = "all" | "free" | "linked";

export default function Carnets() {
  const { t } = useT();
  const { notebooks, me, now } = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const filter = (["free", "linked"].includes(params.get("vue") || "") ? params.get("vue") : "all") as Filter;
  const [query, setQuery] = useState("");
  const nav = useNavigation();
  const creating = nav.state !== "idle" && nav.formMethod === "POST" && nav.formAction === "/app/carnets?index";
  const counts = {
    all: notebooks.length,
    free: notebooks.filter((n) => !n.quote).length,
    linked: notebooks.filter((n) => n.quote).length,
  };
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notebooks.filter((n) => {
      if (filter === "free" && n.quote) return false;
      if (filter === "linked" && !n.quote) return false;
      if (!q) return true;
      return `${displayTitle(n.title, n.createdAt)} ${projectLabel(n.quote)} ${n.quote?.customer ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [notebooks, filter, query]);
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
      {notebooks.length > 0 ? (
        <>
          <div className="cn-toolbar">
            <nav className="cn-tabs" aria-label={t("Carnets affichés")}>
              {tabs.map(([key, label]) => (
                <Link
                  key={key}
                  to={key === "all" ? "/app/carnets" : `/app/carnets?vue=${key}`}
                  replace
                  aria-current={filter === key ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    setParams(key === "all" ? {} : { vue: key }, { replace: true });
                  }}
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
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {shown.length ? (
            <CarnetGrid notebooks={shown} now={now} me={me} />
          ) : (
            <p className="cn-none">{t("Aucun carnet ici.")}</p>
          )}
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
