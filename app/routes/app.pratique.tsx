import {
  Form,
  Link,
  redirect,
  useActionData,
  useFetcher,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
import { useToast } from "../components/ui/Toast";
import { Optional } from "../components/Optional";
import {
  ChoiceChips,
  ProfessionChoice,
} from "../components/practice/ProfessionChoice";
import { langOfMatches, translate, screenIntl } from "../i18n/core";
import { useT } from "../i18n/react";
import { publicError } from "../services/errors.server";

// Ma pratique (Cyril, 13/12/2026) : le questionnaire proposé après le premier
// accès (?bienvenue=1), puis modifiable ici. Mikado Deco le lit depuis
// « Accès » (?compte=), sans le modifier.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Ma pratique")) },
];

async function target(request: Request, c: Context) {
  if (!c.user) throw redirect("/app");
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
  return {
    who,
    practice,
    summary: who.own ? [] : practiceSummary(practice),
    completedAt: completedAt?.toISOString() ?? null,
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
    await savePractice(who.id, readPractice(form, { professionRequired: welcome }));
  } catch (e) {
    if (e instanceof PracticeError) return { ...publicError(e, "pratique"), field: e.field };
    throw e;
  }
  if (welcome) return redirect("/app?pratique=merci");
  return { ok: "Réponse enregistrée." };
}

/** Une question à choix : pastilles, une seule ou plusieurs. */
function Question({ k, value }: { k: PracticeKey; value: string | string[] }) {
  const { t } = useT();
  const q = PRACTICE_QUESTIONS[k];
  const picked = new Set(Array.isArray(value) ? value : value ? [value] : []);
  return (
    <fieldset className="pq-question">
      <legend>
        {t(q.label)}
        {q.multiple && <span className="pq-hint"> {" "}{t("· plusieurs choix")}</span>}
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
  const { t } = useT();
  const [source, setSource] = useState(practice.source);
  const q = PRACTICE_QUESTIONS.source;
  return (
    <fieldset className="pq-question">
      <legend>{t(q.label)}</legend>
      <ChoiceChips
        name="source"
        choices={q.choices}
        selected={source}
        onPick={setSource}
      />
      {source === "autre" && (
        <label className="pq-other">
          {t("Précisez")}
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

/**
 * Ma pratique dans Mon compte (audit du 15/12/2026) : des préférences, pas
 * des données légales ; chaque réponse s'enregistre seule. Une case part tout
 * de suite, un texte en quittant le champ.
 */
function useAutoSave() {
  const fetcher = useFetcher<typeof action>();
  const toast = useToast();
  const { t } = useT();
  const typed = useRef(false);
  const data = fetcher.data;
  useEffect(() => {
    if (data && "ok" in data && data.ok) toast(t(data.ok));
  }, [data, toast, t]);
  const save = (form: HTMLFormElement | null) => {
    if (form) fetcher.submit(form, { method: "post" });
  };
  return {
    Form: fetcher.Form,
    error: data && "error" in data ? data.error : "",
    onChange: (e: FormEvent<HTMLFormElement>) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || (el.type !== "checkbox" && el.type !== "radio")) {
        typed.current = true;
        return;
      }
      // « Autre » attend la précision, enregistrée en quittant son champ.
      if (el.name === "profession" && el.value === "autre") return;
      save(el.form);
    },
    onBlur: (e: FormEvent<HTMLFormElement>) => {
      if (!typed.current) return;
      typed.current = false;
      const el = e.target;
      save("form" in el && el.form instanceof HTMLFormElement ? el.form : null);
    },
  };
}

export default function Pratique() {
  const { t, tx } = useT();
  const { who, practice, summary, completedAt, welcome } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const auto = useAutoSave();
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);

  if (!who.own)
    return (
      <main className="workspace pq-page">
        <Link className="back-link" to="/app/utilisateurs">
          {t("← Retour aux accès")}
        </Link>
        <header className="list-header">
          <div>
            <h1>{t("Pratique de {name}", { name: who.name })}</h1>
            <p>
              {completedAt
                ? t("Rempli, mis à jour le {v1}.", { v1: new Date(completedAt).toLocaleDateString(screenIntl()) })
                : t("Questionnaire pas encore rempli.")}
            </p>
          </div>
        </header>
        <div className="list-card">
          {summary.length ? (
            <dl className="pq-summary">
              {summary.map((r) => (
                <div key={r.label}>
                  <dt>{t(r.label)}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="muted">{t("Aucune réponse pour l'instant.")}</p>
          )}
        </div>
      </main>
    );

  const progress = practiceProgress(practice);
  const FormTag = welcome ? Form : auto.Form;
  return (
    <main className={`workspace pq-page${welcome ? " pq-welcome" : ""}`}>
      {welcome ? (
        <header className="pq-welcome-head">
          <h1>{t("Parlez-nous de votre pratique")}</h1>
          <p>
            {t("Deux minutes, surtout des cases à cocher. Visible par Mikado Pro seulement.")}
          </p>
        </header>
      ) : (
        <>
          <AccountHero title="Ma pratique" />
          <AccountTabs current="pratique" />
          <p className="pq-lead">
            {tx("Visible par Mikado Pro seulement.{v1}", { v1: progress.answered < progress.total &&
              t(" {answered} réponses sur {total}.", { answered: progress.answered, total: progress.total }) })}
          </p>
        </>
      )}
      <div ref={feedback}>
        {result && "error" in result && (
          <p role="alert" className="error">
            {t(result.error ?? "")}
          </p>
        )}
        {auto.error && (
          <p role="alert" className="error">
            {t(auto.error)}
          </p>
        )}
      </div>
      <FormTag
        method="post"
        className="list-card pq-form"
        {...(welcome ? {} : { onChange: auto.onChange, onBlur: auto.onBlur })}
      >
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
          <Optional>{t("Vos marques favorites")}</Optional>
          <input
            name="brands"
            maxLength={300}
            defaultValue={practice.brands}
            placeholder={t("Ex. Kvadrat, Vitra, Flos")}
          />
        </label>
        <Question k="interests" value={practice.interests} />
        <SourceQuestion practice={practice} />
        <label className="pq-text">
          <Optional>{t("Instagram du bureau")}</Optional>
          <input
            name="instagram"
            maxLength={120}
            defaultValue={practice.instagram}
            placeholder={t("@votrebureau")}
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <label className="pq-text">
          <Optional>{t("Un mot pour nous")}</Optional>
          <textarea
            name="comment"
            rows={3}
            maxLength={1000}
            defaultValue={practice.comment}
            placeholder={t("Un projet en cours, une marque que vous cherchez…")}
          />
        </label>
        {welcome && (
          <div className="pq-actions">
            <button className="primary" name="intent" value="save" disabled={busy}>
              {t("Enregistrer et commencer")}
            </button>
            <button
              className="text-button"
              name="intent"
              value="skip"
              formNoValidate
              disabled={busy}
            >
              {t("Plus tard")}
            </button>
          </div>
        )}
      </FormTag>
    </main>
  );
}
