import { Form, Link, redirect, useLoaderData, useNavigation, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, getQuote } from "../services/quotes.server";
import { reference } from "../domain/quote";
import { displayTitle, updatedLabel } from "../domain/carnet";
import { attachNotebook, createNotebook, importLegacy, listNotebooks, whoOf } from "../services/carnets.server";
import { CarnetGrid } from "../components/carnet/CarnetGrid";
import { Breadcrumb } from "../components/Breadcrumb";
import { pageTitle } from "../domain/brand";
import carnetCss from "../styles/carnet.css?url";
import { useT } from "../i18n/react";

/** Feuille des carnets : chargée par leurs pages seules (constat 21, 14/12/2026). */
export const links = () => [{ rel: "stylesheet", href: carnetCss }];

export const meta = ({ data }: { data?: { number?: string } }) => [
  { title: pageTitle(`Carnets ${data?.number || ""}`) },
];

/**
 * Carnets rattachés à un projet (Cyril, 10/12/2026). Le carnet vit à part
 * (menu « Carnets ») ; d'ici on en ouvre un pour ce projet, ou on y rattache
 * une note prise avant. Rien n'entre dans le devis, son PDF ni la page du client.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const q = await getQuote(c.shop, id);
  if (q.status === "deleted") throw new Response("Ce devis est à la corbeille.", { status: 404 });
  const who = whoOf(c);
  await importLegacy(who, c.shop, [id]).catch((e) => console.error("Reprise de l'ancien carnet", e));
  const [attached, free] = await Promise.all([
    listNotebooks(who, { quoteId: id }),
    listNotebooks(who, { unattached: true }),
  ]);
  return {
    id,
    number: q.number || reference(id, q.createdAt),
    project: q.title,
    attached,
    free: free.map((n) => ({
      id: n.id,
      label: displayTitle(n.title, n.createdAt),
      when: updatedLabel(n.updatedAt, new Date()),
    })),
    me: who.userId,
    now: new Date().toISOString(),
  };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const who = whoOf(c);
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "create") {
    const n = await createNotebook(who, { shop: c.shop, quoteId: id });
    return redirect(`/app/carnets/${n.id}`);
  }
  if (intent === "attach") {
    await attachNotebook(who, String(form.get("notebook")), id, c.shop);
    return { ok: true };
  }
  throw new Response("Action inconnue", { status: 400 });
}

export default function QuoteCarnets() {
  const { t, tx } = useT();
  const { id, number, project, attached, free, me, now } = useLoaderData<typeof loader>();
  const nav = useNavigation();
  const busy = nav.state !== "idle" && nav.formMethod === "POST";
  return (
    <main className="workspace cn-list-page">
      <Breadcrumb
        items={[
          { label: "Devis", to: "/app/devis" },
          { label: `${number} · ${project || "Projet"}`, to: `/app/quotes/${id}` },
          { label: "Carnets" },
        ]}
      />
      <header className="cn-head">
        <div>
          <h1>{t("Carnets du projet")}</h1>
          <p className="cn-lede">
            {t("Notes, croquis et photos de ce projet. Rien n'en paraît dans le devis ni chez le client.")}
          </p>
        </div>
        <div className="cn-head-actions">
          {free.length > 0 && (
            <details className="action-menu cn-attach-menu">
              <summary className="button">{t("Rattacher un carnet")}</summary>
              <div>
                <span className="cn-menu-label">{t("Carnets sans projet")}</span>
                <Form method="post">
                  <input type="hidden" name="intent" value="attach" />
                  {free.map((n) => (
                    <button key={n.id} name="notebook" value={n.id} disabled={busy}>
                      {n.label}
                      <small className="cn-menu-when">{n.when}</small>
                    </button>
                  ))}
                </Form>
              </div>
            </details>
          )}
          <Form method="post">
            <button className="button primary" name="intent" value="create" disabled={busy}>
              {t("Nouveau carnet")}
            </button>
          </Form>
        </div>
      </header>
      {attached.length ? (
        <CarnetGrid notebooks={attached} now={now} me={me} showProject={false} />
      ) : (
        <div className="cn-empty">
          <h2>{t("Aucun carnet rattaché")}</h2>
          <p>
            {tx("Ouvrez un carnet pour ce projet, ou rattachez une note prise avant, quand le projet n'existait pas encore. Tous vos carnets sont dans {lien}.", { lien: <Link to="/app/carnets">{t("Carnets")}</Link> })}
          </p>
        </div>
      )}
    </main>
  );
}
