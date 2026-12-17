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
  PRACTICE_STEPS,
  answerText,
  readAnswer,
  practiceStep,
  type PracticeField,
  type Practice,
  type PracticeKey,
} from "../domain/practice";
import { pageTitle } from "../domain/brand";
import { accessHref } from "../domain/relations";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { Progress } from "../components/ui/Progress";
import { Optional } from "../components/Optional";
import {
  ChoiceChips,
  ProfessionChoice,
} from "../components/practice/ProfessionChoice";
import { INTL, langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { publicError } from "../services/errors.server";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { Button } from "~/components/ui/button";

export const meta = ({
  matches,
}: {
  matches: { id?: string; data?: unknown }[];
}) => [{ title: pageTitle(translate(langOfMatches(matches), "Ma pratique")) }];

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
  const step = practiceStep(new URL(request.url).searchParams);
  if (
    who.own &&
    step.welcome &&
    !practice.profession &&
    step.field !== "profession"
  )
    return redirect("/app/pratique?bienvenue=1");
  return {
    who,
    practice,
    completedAt: completedAt?.toISOString() ?? null,
    ...step,
  };
}

const home = "/app/pratique";
const href = (field: PracticeField, welcome = false, guided = false) =>
  home +
  "?question=" +
  field +
  (welcome ? "&bienvenue=1" : guided ? "&parcours=1" : "");

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  const who = await target(request, c);
  if (!who.own) return { error: "Le questionnaire appartient à l'architecte." };
  const form = await request.formData();
  const { field, welcome, guided } = practiceStep(
    new URL(request.url).searchParams,
  );
  if (form.get("intent") === "skip" && welcome) {
    await skipPractice(who.id);
    return redirect("/app");
  }
  if (!field) throw new Response("Question inconnue", { status: 400 });
  if (
    welcome &&
    field !== "profession" &&
    !(await getPractice(who.id)).practice.profession
  )
    return redirect("/app/pratique?bienvenue=1");
  const index = PRACTICE_STEPS.findIndex((k) => k === field);
  const next = guided && PRACTICE_STEPS[index + 1];
  try {
    await savePractice(who.id, readAnswer(field, form), !next);
  } catch (e) {
    if (e instanceof PracticeError)
      return { ...publicError(e, "pratique"), field: e.field };
    throw e;
  }
  if (next) return redirect(href(next, welcome, true));
  return redirect(welcome ? "/app?pratique=merci" : home + "#" + field);
}

function Question({ k, value }: { k: PracticeKey; value: string | string[] }) {
  const { t } = useT();
  const q = PRACTICE_QUESTIONS[k];
  const picked = new Set(Array.isArray(value) ? value : value ? [value] : []);
  return (
    <fieldset className="pq-question">
      <legend>
        {t(q.label)}
        {q.multiple && (
          <span className="pq-hint"> {t("· plusieurs choix")}</span>
        )}
      </legend>
      <ChoiceChips
        name={k}
        label={t(q.label)}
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
        label={t(q.label)}
        choices={q.choices}
        selected={source}
        onPick={setSource}
      />
      {source === "autre" && (
        <label className="pq-other">
          {t("Précisez")}
          <Input
            name="sourceOther"
            maxLength={120}
            defaultValue={practice.sourceOther}
          />
        </label>
      )}
    </fieldset>
  );
}

function Answer({
  field,
  practice,
}: {
  field: PracticeField;
  practice: Practice;
}) {
  const { t } = useT();
  switch (field) {
    case "profession":
      return (
        <ProfessionChoice
          initial={practice.profession}
          initialOther={practice.professionOther}
        />
      );
    case "source":
      return <SourceQuestion practice={practice} />;
    case "brands":
      return (
        <label className="pq-text">
          <Optional>{t("Vos marques favorites")}</Optional>
          <Input
            name="brands"
            maxLength={300}
            defaultValue={practice.brands}
            placeholder={t("Ex. Kvadrat, Vitra, Flos")}
          />
        </label>
      );
    case "instagram":
      return (
        <label className="pq-text">
          <Optional>{t("Instagram du bureau")}</Optional>
          <Input
            name="instagram"
            maxLength={120}
            defaultValue={practice.instagram}
            placeholder={t("@votrebureau")}
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
      );
    case "comment":
      return (
        <label className="pq-text">
          <Optional>{t("Un mot pour nous")}</Optional>
          <Textarea
            name="comment"
            rows={3}
            maxLength={1000}
            defaultValue={practice.comment}
            placeholder={t("Un projet en cours, une marque que vous cherchez…")}
          />
        </label>
      );
    default:
      return <Question k={field} value={practice[field]} />;
  }
}

const groups = [
  ["Mon bureau", ["profession", "teamSize", "regions", "instagram"]],
  [
    "Mes projets",
    ["projectTypes", "projectsPerYear", "budget", "styles", "brands"],
  ],
  ["Mikado Pro", ["interests", "source", "comment"]],
] as const;
function fieldLabel(key: PracticeField) {
  switch (key) {
    case "profession":
      return "Profession";
    case "brands":
      return "Vos marques favorites";
    case "instagram":
      return "Instagram du bureau";
    case "comment":
      return "Un mot pour nous";
    case "source":
      return "Comment nous avez-vous connus ?";
    default:
      return PRACTICE_QUESTIONS[key].short;
  }
}

function Overview({ practice }: { practice: Practice }) {
  const { t } = useT();
  const next = PRACTICE_STEPS.find((k) => !practice[k].length);
  const { answered, total } = practiceProgress(practice);
  return (
    <>
      {next && (
        <div className="pq-resume">
          <div>
            <strong>
              {t("Questions · {answered}/{total}", { answered, total })}
            </strong>
            <Progress
              value={answered}
              max={total}
              aria-label={t("Ma pratique")}
            />
          </div>
          <Link className="button primary" to={href(next, false, true)}>
            {answered ? t("Continuer") : t("Commencer")}
          </Link>
        </div>
      )}
      {groups.map(([group, fields]) => (
        <section key={group} className="pq-group">
          <h2>{t(group)}</h2>
          {fields.map((key) => {
            const value = answerText(practice, key, t);
            return (
              <Link key={key} id={key} to={href(key)} className="pq-row">
                <span>
                  {t(fieldLabel(key))}
                  {value && <small>{value}</small>}
                </span>
                <ChevronRight size={18} aria-hidden />
              </Link>
            );
          })}
        </section>
      ))}
    </>
  );
}

export default function Pratique() {
  const { t, lang } = useT();
  const { who, practice, completedAt, welcome, field, guided } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const editor = useRef<HTMLFormElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (result?.error) feedback.current?.focus();
    else if (field) editor.current?.focus({ preventScroll: true });
    else document.getElementById(location.hash.slice(1))?.focus();
  }, [field, result]);

  const summary = who.own ? [] : practiceSummary(practice, t);
  if (!who.own)
    return (
      <main className="workspace pq-page">
        <Link className="back-link" to={accessHref(who.id)}>
          {t("← Retour aux accès")}
        </Link>
        <header className="list-header">
          <div>
            <h1>{t("Pratique de {name}", { name: who.name })}</h1>
            <p>
              {completedAt
                ? t("Rempli, mis à jour le {v1}.", {
                    v1: new Date(completedAt).toLocaleDateString(INTL[lang]),
                  })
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

  const index = PRACTICE_STEPS.findIndex((k) => k === field);
  const last = index === PRACTICE_STEPS.length - 1;
  const previous =
    guided && index > 0 ? href(PRACTICE_STEPS[index - 1], welcome, true) : home;
  return (
    <main className="workspace pq-page">
      {welcome ? (
        <header className="pq-welcome-head">
          <h1>{t("Parlez-nous de votre pratique")}</h1>
        </header>
      ) : (
        <>
          <AccountHero title="Ma pratique" />
          <AccountTabs current="pratique" />
        </>
      )}
      {!field ? (
        <Overview practice={practice} />
      ) : (
        <Form
          method="post"
          className="pq-form"
          ref={editor}
          key={field}
          tabIndex={-1}
          aria-label={t("Ma pratique")}
        >
          {guided && (
            <div className="pq-step">
              {(!welcome || index > 0) && (
                <Link
                  to={previous}
                  className="pq-back"
                  aria-label={t("Retour")}
                >
                  <ArrowLeft size={20} aria-hidden />
                </Link>
              )}
              <Progress
                value={index + 1}
                max={PRACTICE_STEPS.length}
                aria-label={t("Ma pratique")}
              />
              <span>
                {index + 1} / {PRACTICE_STEPS.length}
              </span>
              {welcome && (
                <Button variant="link"
                  type="submit"
                  form="postpone"
                  disabled={busy}
                >
                  {t("Plus tard")}
                </Button>
              )}
            </div>
          )}
          <Answer field={field} practice={practice} />
          {result?.error && (
            <p role="alert" ref={feedback} tabIndex={-1} className="error">
              {t(result.error)}
            </p>
          )}
          <div className="pq-actions">
            <Button type="submit" disabled={busy}>
              {guided && !last
                ? t("Suivant")
                : welcome
                  ? t("Enregistrer et commencer")
                  : t("Enregistrer")}
            </Button>
            {!welcome && (
              <Link to={home + "#" + field}>
                {guided ? t("Fermer") : t("Annuler")}
              </Link>
            )}
          </div>
        </Form>
      )}
      {welcome && (
        <Form method="post" id="postpone">
          <input type="hidden" name="intent" value="skip" />
        </Form>
      )}
      <p className="pq-lead">{t("Visible par Mikado Pro seulement.")}</p>
    </main>
  );
}
