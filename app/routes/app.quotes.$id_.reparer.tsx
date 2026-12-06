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

export const meta = () => [{ title: pageTitle("Devis à réparer") }];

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
  const { broken } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const when = broken.source
    ? new Date(broken.source.createdAt).toLocaleString("fr-BE", { timeZone: "Europe/Brussels" })
    : null;
  return (
    <main className="workspace">
      <Link className="back-link" to="/app/devis">
        Retour aux devis
      </Link>
      <div className="list-card repair-card">
        <h1>{broken.number ?? "Devis"} : données illisibles</h1>
        <p>
          L'état enregistré de « {broken.title || "ce devis"} » ne se lit plus. Les autres
          devis ne sont pas touchés. Rien n'est effacé : l'état illisible reste dans
          l'historique.
        </p>
        {result?.error && <p className="danger-text" role="alert">{result.error}</p>}
        {broken.source ? (
          <Form method="post">
            <input type="hidden" name="version" value={broken.version} />
            <p>
              Dernière version lisible : sauvegarde du {when}
              {broken.source.publishedNumber ? `, révision R${broken.source.publishedNumber}` : ""}.
            </p>
            <button className="primary" disabled={busy}>
              Reprendre cette version
            </button>
          </Form>
        ) : (
          <p>Aucune version lisible. Écrivez à Mikado Deco, qui reprend ce devis avec vous.</p>
        )}
      </div>
    </main>
  );
}
