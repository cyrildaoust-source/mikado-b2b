import { useEffect, useRef } from "react";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { context, requireAdmin } from "../services/context.server";
import { readForm } from "../services/form.server";
import { purgeAllowed, purgeQuotes, PurgeRefused, resetPro } from "../services/purge.server";
import { PURGE_WORD, RESET_WORD } from "../domain/purge";
import { publicMessage } from "../services/errors.server";
import { pageTitle } from "../domain/brand";
import { Input } from "~/components/ui/input";

/**
 * Réglages de l'admin (audit du 14/12/2026, constat 17) : les effacements
 * quittent la page Accès. Ils restent réservés au compte administrateur et,
 * en production, coupés (constat 46).
 */
export const meta = () => [{ title: pageTitle("Réglages") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  return { purge: purgeAllowed() };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request),
    intent = String(form.get("intent"));
  if (intent === "purge-quotes") {
    if (String(form.get("confirm") || "").trim().toUpperCase() !== PURGE_WORD)
      return { error: `Recopiez ${PURGE_WORD} pour confirmer.` };
    let n: number;
    try {
      n = await purgeQuotes(c.shop, c.actor);
    } catch (e) {
      if (e instanceof PurgeRefused) return { error: e.message };
      throw e;
    }
    return {
      ok: n
        ? `${n} devis supprimé${n > 1 ? "s" : ""}. La numérotation repart à zéro.`
        : "Il n'y avait aucun devis.",
    };
  }
  if (intent === "reset") {
    if (String(form.get("confirm") || "").trim().toUpperCase() !== RESET_WORD)
      return { error: `Recopiez ${RESET_WORD} pour confirmer.` };
    try {
      const r = await resetPro(c.shop, c.actor);
      return {
        ok: `Effacé : ${r.quotes} devis${r.shopify ? ` (dont ${r.shopify} déjà passés en commande Shopify, qui restent dans Shopify)` : ""}, ${r.users} accès, ${r.firms} fiches bureau, ${r.requests} demandes d'accès. Il ne reste que le compte de l'équipe.`,
      };
    } catch (e) {
      return { error: publicMessage(e, "reset") };
    }
  }
  return { error: "Action inconnue." };
}

export default function Settings() {
  const { purge } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  // Le mot recopié ne reste pas dans le champ après l'envoi.
  const forms = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) forms.current?.querySelectorAll("form").forEach((f) => f.reset());
  }, [result]);
  return (
    <main className="workspace settings-page">
      <header className="list-header">
        <div>
          <h1>Réglages</h1>
        </div>
      </header>
      {result && "error" in result && (
        <p role="alert" className="error">
          {result.error}
        </p>
      )}
      {result && "ok" in result && (
        <p role="status" className="success">
          {result.ok}
        </p>
      )}
      {purge ? (
        <details className="list-card danger-card lt-danger">
          <summary>
            <h2>Zone dangereuse</h2>
          </summary>
          <div ref={forms}>
            <section aria-labelledby="purge-title">
              <h3 id="purge-title">Vider tous les devis</h3>
              <p className="muted" title="Versions, liens client, acceptations et mood boards compris. À faire une seule fois, avant le lancement.">
                Supprime tous les devis. Shopify intact.
              </p>
              <Form method="post" className="danger-form">
                <label>
                  Recopiez {PURGE_WORD} pour confirmer
                  <Input name="confirm" autoComplete="off" required />
                </label>
                <button className="danger" name="intent" value="purge-quotes" disabled={busy}>
                  Supprimer tous les devis
                </button>
              </Form>
            </section>
            <section aria-labelledby="reset-title">
              <h3 id="reset-title">Repartir de zéro</h3>
              <p
                className="muted"
                title="Architectes, comptes Mikado Studio, collègues, fiches bureau, invitations et demandes d'accès. Téléchargez d'abord la sauvegarde."
              >
                Supprime devis et accès, sauf l'équipe. Shopify intact.
              </p>
              <p>
                <a className="button" href="/app/utilisateurs/sauvegarde" download>
                  Télécharger la sauvegarde
                </a>
              </p>
              <Form method="post" className="danger-form">
                <label>
                  Recopiez {RESET_WORD} pour confirmer
                  <Input name="confirm" autoComplete="off" required />
                </label>
                <button className="danger" name="intent" value="reset" disabled={busy}>
                  Tout effacer sauf l'équipe
                </button>
              </Form>
            </section>
          </div>
        </details>
      ) : (
        <p className="muted">Rien à régler ici en production.</p>
      )}
    </main>
  );
}
