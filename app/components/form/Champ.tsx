import { useT } from "../../i18n/react";
import { asLang, translate } from "../../i18n/core";
import { phoneValid } from "../../domain/form-messages";
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from "react";

export function Champ({
  label,
  requis = false,
  facultatif = false,
  aide,
  erreur,
  className,
  children,
}: {
  label: ReactNode;
  requis?: boolean;
  facultatif?: boolean;
  aide?: ReactNode;
  erreur?: string;
  className?: string;
  children: ReactElement<Record<string, unknown>>;
}) {
  const auto = useId();
  const { t } = useT();
  const tr = (v: ReactNode) => (typeof v === "string" ? t(v) : v);
  const id =
    (children.props.id as string | undefined) ??
    `champ${auto.replace(/:/g, "")}`;
  const aideId = `${id}-aide`;
  const erreurId = `${id}-erreur`;
  const decrit = [erreur ? erreurId : "", aide ? aideId : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={["champ", className].filter(Boolean).join(" ")}
      data-erreur={erreur ? "" : undefined}
    >
      <label htmlFor={id} className="champ-nom">
        {tr(label)}
        {requis && <span className="field-required">{t("obligatoire")}</span>}
        {facultatif && <span className="field-optional">{t("facultatif")}</span>}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": decrit || undefined,
        "aria-invalid": erreur ? true : undefined,
      })}
      {erreur && (
        <p className="champ-erreur" id={erreurId}>
          {t(erreur)}
        </p>
      )}
      {aide && (
        <p className="champ-aide" id={aideId}>
          {tr(aide)}
        </p>
      )}
    </div>
  );
}

export type ErreurChamp = { error: string; field?: string };

type Controle = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const estControle = (e: unknown): e is Controle =>
  e instanceof HTMLInputElement ||
  e instanceof HTMLSelectElement ||
  e instanceof HTMLTextAreaElement;

export function messageDe(e: Controle): string {
  const m = messageFr(e);
  return m ? translate(asLang(e.ownerDocument?.documentElement?.lang), m) : m;
}
function messageFr(e: Controle): string {
  if (e.disabled || !e.name) return "";
  const v = e.validity;
  const valeur = e.value.trim();
  if (
    v.valueMissing ||
    (e.required && !valeur && e.type !== "checkbox" && e.type !== "radio")
  )
    return e.dataset.requis || "Ce champ est obligatoire.";
  if (
    v.typeMismatch ||
    v.patternMismatch ||
    v.tooShort ||
    v.tooLong ||
    v.badInput
  )
    return e.dataset.format || "Vérifiez ce champ.";
  const chiffres = Number(e.dataset.chiffres || 0);
  if (chiffres && valeur && valeur.replace(/\D/g, "").length < chiffres)
    return e.dataset.format || "Vérifiez ce champ.";
  if (e.dataset.telephone !== undefined && valeur && !phoneValid(valeur))
    return e.dataset.format || "Vérifiez ce champ.";
  if (v.customError) return e.validationMessage;
  return "";
}

export function erreursDe(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of Array.from(form.elements)) {
    if (!estControle(e) || out[e.name]) continue;
    const m = messageDe(e);
    if (m) out[e.name] = m;
  }
  return out;
}

function premierChamp(form: HTMLFormElement, erreurs: Record<string, string>) {
  return Array.from(form.elements).find(
    (e): e is Controle =>
      estControle(e) && Boolean(erreurs[e.name]) && !e.disabled,
  );
}

export function useVerification(serveur?: ErreurChamp | null) {
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement | null>(null);
  const champServeur = serveur?.field;
  const erreurServeur = serveur?.error;
  useEffect(() => {
    if (!champServeur) return;
    const next = { [champServeur]: erreurServeur ?? "" };
    setErreurs(next);
    const f = form.current;
    const champ = f && premierChamp(f, next);
    champ?.focus();
  }, [champServeur, erreurServeur]);

  const onSubmit = useCallback((e: FormEvent<HTMLFormElement>) => {
    form.current = e.currentTarget;
    const found = erreursDe(e.currentTarget);
    setErreurs(found);
    if (Object.keys(found).length) {
      e.preventDefault();
      e.stopPropagation();
      premierChamp(e.currentTarget, found)?.focus();
    }
  }, []);

  const relire = useCallback((target: EventTarget, quitte: boolean) => {
    if (!estControle(target) || !target.name) return;
    form.current = target.form;
    setErreurs((cur) => {
      const deja = target.name in cur;
      if (!deja && !(quitte && target.value.trim())) return cur;
      if (!deja && target.type === "checkbox") return cur;
      const m = messageDe(target);
      if (m === (cur[target.name] ?? "")) return cur;
      const next = { ...cur };
      if (m) next[target.name] = m;
      else delete next[target.name];
      return next;
    });
  }, []);

  return {
    erreurs,
    effacer: (name: string) =>
      setErreurs((cur) => {
        if (!(name in cur)) return cur;
        const next = { ...cur };
        delete next[name];
        return next;
      }),
    props: {
      ref: form,
      noValidate: true,
      onSubmit,
      onBlur: (e: FormEvent) => relire(e.target, true),
      onChange: (e: FormEvent) => relire(e.target, false),
    },
  };
}
