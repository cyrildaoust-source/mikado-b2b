import { useEffect, useRef, useState } from "react";
import { Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { ArrowLeft, Mail, RotateCcw } from "lucide-react";
import { ClientProposal } from "../components/ClientProposal";
import { Button } from "../components/ui/button";
import { cleanCode, CODE_MINUTES } from "../domain/acceptance-confirm";
import { pageTitle } from "../domain/brand";
import { useT } from "../i18n/react";
import { readForm } from "../services/form.server";
import { canTryClient, context } from "../services/context.server";
import { clientTrial, trialCode, trialSelection } from "../services/client-trial.server";

export const meta = () => [{ title: pageTitle("Essai client") }];
export const headers = () => ({ "Cache-Control": "private, no-store" });

async function requireShop(request: Request) {
  if (!canTryClient(await context(request))) throw new Response(null, { status: 403 });
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireShop(request);
  return clientTrial();
}

// Ces formulaires n’ont aucun identifiant de devis, de partage ou de client réel.
export async function action({ request }: ActionFunctionArgs) {
  await requireShop(request);
  const fields = await readForm(request);
  const at = new Date().toISOString();
  switch (fields.get("intent")) {
    case "accept": return { kind: "accept", selection: trialSelection(fields), at } as const;
    case "resend": return { kind: "resend", at } as const;
    case "feedback": return { kind: "feedback", name: String(fields.get("firstName")) + " " + String(fields.get("lastName")), at } as const;
    case "code": return { kind: "code", valid: cleanCode(fields.get("code")) === trialCode, at } as const;
    default: throw new Response(null, { status: 400 });
  }
}

type Selection = NonNullable<ReturnType<typeof trialSelection>>;
type Stage = "invitation" | "verification" | "accepted" | "signed" | "reopened";

export default function Trial() {
  const d = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const { t, money } = useT();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [stage, setStage] = useState<Stage>("invitation");
  const [inbox, setInbox] = useState<Stage | null>("invitation");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<{ name: string; at: string } | null>(null);
  const [expires, setExpires] = useState("");
  const [acceptedAt, setAccepted] = useState("");
  const [confirmedAt, setConfirmed] = useState("");
  const top = useRef<HTMLDivElement>(null);

  function openMail(next: Stage) {
    setStage(next);
    setInbox(next);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    if (!result) return;
    setError("");
    if (result.kind === "feedback") setFeedback(result);
    if (result.kind === "accept" || result.kind === "resend") {
      if (result.kind === "accept") {
        if (!result.selection) { setError("Vérifiez les champs de la signature."); return; }
        setSelection(result.selection);
      }
      setExpires(new Date(Date.parse(result.at) + CODE_MINUTES * 60_000).toISOString());
      openMail("verification");
    }
    if (result.kind === "code") {
      if (!result.valid || Date.parse(result.at) > Date.parse(expires)) {
        setError("Code incorrect ou expiré.");
        return;
      }
      setAccepted(result.at);
      openMail("accepted");
    }
  }, [result, expires]);

  function resume() {
    setInbox(null);
    requestAnimationFrame(() => {
      if (stage === "verification") document.querySelector<HTMLInputElement>(".sign-code input[name=code]")?.focus();
      else top.current?.focus();
    });
  }

  const messages = {
    invitation: d.invitation, verification: d.verification, accepted: selection?.accepted,
    signed: selection?.signed, reopened: selection?.reopened,
  };
  const available: Stage[] = ["invitation"];
  if (selection) available.push("verification");
  if (acceptedAt) available.push("accepted");
  if (stage === "signed" || stage === "reopened") available.push(stage);
  const mail = inbox && messages[inbox];
  return (
    <>
      <div ref={top} tabIndex={-1} className="border-b border-border bg-muted px-4 py-3 outline-none">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
          <Button asChild variant="outline"><Link to="/app/devis"><ArrowLeft aria-hidden />{t("Projets et devis")}</Link></Button>
          <div className="mr-auto min-w-0 flex-auto text-sm">
            <strong>{t("Essai client")}</strong> · {d.number}
            <p>{t("Simulation sans envoi, commande ni facture réelle.")}</p>
          </div>
          {!mail && <Button variant="outline" onClick={() => openMail(stage)}><Mail aria-hidden />{t("E-mails")} · {available.length}</Button>}
          <Button variant="ghost" asChild><a href="/essai-client"><RotateCcw aria-hidden />{t("Recommencer")}</a></Button>
        </div>
      </div>
      {stage === "accepted" && (
        <div className="mx-auto my-4 flex max-w-6xl flex-wrap items-center gap-3 px-4">
          <span className="mr-auto text-sm">{t("Accord reçu. La boutique doit encore confirmer la commande.")}</span>
          <Button variant="outline" onClick={() => openMail("reopened")}>{t("Simuler la réouverture")}</Button>
          <Button onClick={() => { setConfirmed(new Date().toISOString()); openMail("signed"); }}>{t("Simuler la contresignature")}</Button>
        </div>
      )}
      {stage === "signed" && selection && (
        <p role="status" className="mx-auto my-4 max-w-6xl px-4 text-sm">
          <strong>{t("À facturer en simulation")} · {money(selection.net)} {t("HTVA")} · {money(selection.gross)} {t("TVAC")}</strong>
          {" · "}{t("Aucune ligne ajoutée à la facturation.")}
        </p>
      )}
      {mail && (
        <main className="mx-auto max-w-5xl px-4 py-6">
          <h1>{t("Boîte de réception du client")}</h1>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">{d.state.email}</p>
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[1fr_2fr]">
            <div className="grid min-w-0 grid-cols-1 gap-1">
              {available.map((key) => (
                <button key={key} type="button" aria-pressed={key === inbox} onClick={() => setInbox(key)}
                  className="flex min-w-0 items-start justify-start gap-3 rounded-lg border-0 bg-transparent p-3 text-left text-sm whitespace-normal wrap-anywhere hover:bg-muted aria-pressed:bg-secondary aria-pressed:text-primary">
                  <Mail aria-hidden className="size-4 shrink-0" />
                  <span>{messages[key]?.subject}</span>
                </button>
              ))}
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3">
              {stage !== "reopened" && <Button className="justify-self-start" onClick={resume}>
                {stage === "verification" ? t("Saisir le code") : t("Voir la proposition")}
              </Button>}
              <div className="relative min-w-0">
                <iframe title={t("Aperçu de l’e-mail")} key={inbox} sandbox="" srcDoc={mail.html}
                  className="block h-(--taille-560) min-h-96 w-full rounded-lg border border-border" />
                {inbox === "invitation" && stage === "invitation" && (
                  <button type="button" onClick={resume} className="absolute inset-0 h-full w-full cursor-pointer border-0 bg-transparent opacity-0" aria-label={t("Ouvrir le devis")} />
                )}
              </div>
            </div>
          </div>
        </main>
      )}
      <div hidden={!!mail}>
        <main className="shared-quote">
          <ClientProposal
            state={d.state} seller={null} number={d.number} publishedNumber={1} issuedAt={d.issuedAt}
            expiresAt={d.expiresAt} pdfHref="" confirmTo={d.sentTo} feedback={feedback}
            pending={stage === "verification" ? { sentTo: d.sentTo, expiresAt: expires } : null}
            decision={selection && acceptedAt ? { name: selection.name, choices: selection.choices, acceptedAt, confirmedAt } : null}
            error={error} errorField={error && stage === "verification" ? "code" : undefined}
          />
        </main>
      </div>
    </>
  );
}
