import { screenIntl } from "../i18n/core";
import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, repairQuote, unreadableQuote } from "../services/quotes.server";
import { audit } from "../services/audit-log.server";
import { pageTitle } from "../domain/brand";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Devis à réparer")) },
];

/** Constat 70 : un devis aux données illisibles, isolé et réparable. */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const broken = await unreadableQuote(c.shop, id);
  if (!broken) throw redirect(`/app/quotes/${id}`);
  return { broken };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const form = await request.formData();
  try {
    const source = await repairQuote(c.shop, id, Number(form.get("version")));
    await audit({ kind: "quote.repair", shop: c.shop, actor: c.actor, ref: id, detail: { from: source.version } });
    return redirect(`/app/quotes/${id}`);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Réparation impossible." };
  }
}

export default function Repair() {
  const { t, tx } = useT();
  const { broken } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const when = broken.source
    ? new Date(broken.source.createdAt).toLocaleString(screenIntl(), { timeZone: "Europe/Brussels" })
    : null;
  return (
    <main className="workspace">
      <Link className="back-link" to="/app/devis">
        {t("Retour aux devis")}
      </Link>
      <div className="list-card repair-card">
        <h1>{tx("{v1} : données illisibles", { v1: broken.number ?? t("Devis") })}</h1>
        <p>
          {tx("« {v1} » ne se lit plus. Rien n’est effacé, les autres devis vont bien.", { v1: broken.title || t("ce devis") })}
        </p>
        {result?.error && <p className="danger-text" role="alert">{result.error}</p>}
        {broken.source ? (
          <Form method="post">
            <Input type="hidden" name="version" value={broken.version} />
            <p>
              {tx("Dernière version lisible : sauvegarde du {when}{v1}.", { when, v1: broken.source.publishedNumber ? t(", révision R{publishedNumber}", { publishedNumber: broken.source.publishedNumber }) : "" })}
            </p>
            <Button variant="primary" disabled={busy}>
              {t("Reprendre cette version")}
            </Button>
          </Form>
        ) : (
          <p>{t("Aucune version lisible. Écrivez à Mikado Pro.")}</p>
        )}
      </div>
    </main>
  );
}
