import { Form, redirect, useLoaderData, useNavigation, useSubmit, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, getQuote } from "../services/quotes.server";
import { reference } from "../domain/quote";
import { displayTitle, updatedLabel } from "../domain/carnet-card";
import { attachNotebook, createNotebook, importLegacy, listNotebooks, whoOf } from "../services/carnets.server";
import { CarnetGrid } from "../components/carnet/CarnetGrid";
import { Breadcrumb } from "../components/Breadcrumb";
import { pageTitle } from "../domain/brand";
import { useT } from "../i18n/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Button } from "~/components/ui/button";

export const meta = ({ data }: { data?: { number?: string } }) => [
  { title: pageTitle(`Carnets ${data?.number || ""}`) },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const q = await getQuote(c.shop, id);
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
  const { t } = useT();
  const { id, number, project, attached, free, me, now } = useLoaderData<typeof loader>();
  const nav = useNavigation();
  const submit = useSubmit();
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
        <h1>{t("Carnets du projet")}</h1>
        <div className="cn-head-actions">
          {free.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="secondary">{t("Rattacher un carnet")}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>{t("Carnets sans projet")}</DropdownMenuLabel>
                {free.map((n) => (
                  <DropdownMenuItem
                    key={n.id}
                    disabled={busy}
                    onSelect={() => submit({ intent: "attach", notebook: n.id }, { method: "post" })}
                  >
                    {n.label}
                    <small className="cn-menu-when">{n.when}</small>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Form method="post">
            <Button name="intent" value="create" disabled={busy}>
              {t("Nouveau tableau blanc")}
            </Button>
          </Form>
        </div>
      </header>
      {attached.length ? (
        <CarnetGrid notebooks={attached} now={now} me={me} showProject={false} />
      ) : (
        <p className="cn-none">{t("Aucun carnet.")}</p>
      )}
    </main>
  );
}
