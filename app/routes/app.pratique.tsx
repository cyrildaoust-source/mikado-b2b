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
import { useEffect, useRef, useState } from "react";
import db from "../db.server";
import { context, type Context } from "../services/context.server";
import {
  getPractice,
  savePractice,
  skipPractice,
} from "../services/practice.server";
import {
  PRACTICE_QUESTIONS,
  PracticeError,
  practiceProgress,
  practiceSummary,
  readPractice,
  type Practice,
  type PracticeKey,
} from "../domain/practice";
import { pageTitle } from "../domain/brand";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { Optional } from "../components/Optional";
import {
  ChoiceChips,
  ProfessionChoice,
} from "../components/practice/ProfessionChoice";

// Ma pratique (Cyril, 13/12/2026) : le questionnaire proposé après le premier
// accès (?bienvenue=1), puis modifiable ici. Mikado Deco le lit depuis
// « Accès » (?compte=), sans le modifier.

export const meta = () => [{ title: pageTitle("Ma pratique") }];

async function target(request: Request, c: Context) {
  if (c.embedded || !c.user) throw redirect("/app");
  if (c.user.role !== "admin")
    return { id: c.user.id, name: c.user.name, own: true };
  const id = Number(new URL(request.url).searchParams.get("compte"));
  if (!Number.isInteger(id) || id <= 0) throw redirect("/app/utilisateurs");
  const u = await db.user.findUnique({
    where: { id },
    select: { id: true, name: true, role: true },
  });
  if (!u || u.role === "admin")
    throw new Response("Architecte introuvable", { status: 404 });
  return { id: u.id, name: u.name, own: false };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const who = await target(request, c);
  const { practice, completedAt } = await getPractice(who.id);
  const account = await db.user.findUnique({
    where: { id: who.id },
    select: { createdAt: true },
  });
  return {
    who,
    practice,
    summary: who.own ? [] : practiceSummary(practice),
    completedAt: completedAt?.toISOString() ?? null,
    since: who.own && !c.demo ? (account?.createdAt.toISOString() ?? null) : null,
    welcome: who.own && new URL(request.url).searchParams.has("bienvenue"),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  const who = await target(request, c);
  if (!who.own) return { error: "Le questionnaire appartient à l'architecte." };
  const form = await request.formData();
  const welcome = form.get("welcome") === "1";
  if (form.get("intent") === "skip") {
    await skipPractice(who.id);
    return redirect("/app");
  }
  try {
    await savePractice(who.id, readPractice(form));
  } catch (e) {
    if (e instanceof PracticeError) return { error: e.message, field: e.field };
    throw e;
  }
  if (welcome) return redirect("/app?pratique=merci");
  return { ok: "Merci, c'est enregistré." };
}

/** Une question à choix : pastilles, une seule ou plusieurs. */
function Question({ k, value }: { k: PracticeKey; value: string | string[] }) {
  const q = PRACTICE_QUESTIONS[k];
  const picked = new Set(Array.isArray(value) ? value : value ? [value] : []);
  return (
    <fieldset className="pq-question">
      <legend>
        {q.label}
        {q.multiple && <span className="pq-hint"> · plusieurs choix</span>}
      </legend>
      <ChoiceChips
        name={k}
        choices={q.choices}
        multiple={q.multiple}
        isChecked={(code) => picked.has(code)}
      />
    </fieldset>
  );
}

function SourceQuestion({ practice }: { practice: Practice }) {
  const [source, setSource] = useState(practice.source);
  const q = PRACTICE_QUESTIONS.source;
  return (
    <fieldset className="pq-question">
      <legend>{q.label}</legend>
      <ChoiceChips
        name="source"
        choices={q.choices}
        selected={source}
        onPick={setSource}
      />
      {source === "autre" && (
        <label className="pq-other">
          Précisez
          <input
            name="sourceOther"
            maxLength={120}
            defaultValue={practice.sourceOther}
          />
        </label>
      )}
    </fieldset>
  );
}

export default function Pratique() {
  const { who, practice, summary, completedAt, since, welcome } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);

  if (!who.own)
    return (
      <main className="workspace pq-page">
        <Link className="back-link" to="/app/utilisateurs">
          ← Retour aux accès
        </Link>
        <header className="list-header">
          <div>
            <h1>{`Pratique de ${who.name}`}</h1>
            <p>
              {completedAt
                ? `Questionnaire rempli, dernière mise à jour le ${new Date(completedAt).toLocaleDateString("fr-BE")}.`
                : "Questionnaire pas encore rempli."}
            </p>
          </div>
        </header>
        <div className="list-card">
          {summary.length ? (
            <dl className="pq-summary">
              {summary.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="muted">Aucune réponse pour l'instant.</p>
          )}
        </div>
      </main>
    );

  const progress = practiceProgress(practice);
  return (
    <main className={`workspace pq-page${welcome ? " pq-welcome" : ""}`}>
      {welcome ? (
        <header className="pq-welcome-head">
          <p className="pq-kicker">Bienvenue sur Mikado Pro</p>
          <h1>Parlez-nous de votre pratique</h1>
          <p>
            Deux minutes, surtout des cases à cocher. Vos réponses nous aident
            à vous proposer les bonnes marques, les bons échantillons et le bon
            interlocuteur. Seule l'équipe Mikado Pro les lit ; vos clients ne les
            voient jamais.
          </p>
        </header>
      ) : (
        <>
          <AccountHero name={who.name} admin={false} since={since} />
          <AccountTabs current="pratique" />
          <p className="pq-lead">
            Ce que vous faites et comment vous travaillez. Seule l'équipe Mikado
            Pro lit ces réponses ; vos clients ne les voient jamais.
            {progress.answered < progress.total &&
              ` ${progress.answered} réponses sur ${progress.total}.`}
          </p>
        </>
      )}
      <div ref={feedback}>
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
      </div>
      <Form method="post" className="list-card pq-form">
        {welcome && <input type="hidden" name="welcome" value="1" />}
        <ProfessionChoice
          initial={practice.profession}
          initialOther={practice.professionOther}
        />
        <Question k="teamSize" value={practice.teamSize} />
        <Question k="projectTypes" value={practice.projectTypes} />
        <Question k="projectsPerYear" value={practice.projectsPerYear} />
        <Question k="budget" value={practice.budget} />
        <Question k="regions" value={practice.regions} />
        <Question k="styles" value={practice.styles} />
        <label className="pq-text">
          <Optional>Les marques que vous prescrivez souvent</Optional>
          <input
            name="brands"
            maxLength={300}
            defaultValue={practice.brands}
            placeholder="Ex. Kvadrat, Vitra, Flos"
          />
        </label>
        <Question k="interests" value={practice.interests} />
        <SourceQuestion practice={practice} />
        <label className="pq-text">
          <Optional>Instagram du bureau</Optional>
          <input
            name="instagram"
            maxLength={120}
            defaultValue={practice.instagram}
            placeholder="@votrebureau"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <label className="pq-text">
          <Optional>Un mot pour nous</Optional>
          <textarea
            name="comment"
            rows={3}
            maxLength={1000}
            defaultValue={practice.comment}
            placeholder="Un projet en cours, une marque que vous cherchez…"
          />
        </label>
        <div className="pq-actions">
          <button className="primary" name="intent" value="save" disabled={busy}>
            {welcome ? "Enregistrer et commencer" : "Enregistrer"}
          </button>
          {welcome && (
            <button
              className="text-button"
              name="intent"
              value="skip"
              formNoValidate
              disabled={busy}
            >
              Plus tard
            </button>
          )}
        </div>
      </Form>
    </main>
  );
}
