import { z } from "zod";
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

/**
 * Champ de formulaire (Cyril, 13/12/2026, d'après le Reel sur les
 * formulaires) : le nom du champ reste au-dessus pendant la saisie, la mention
 * « obligatoire » ou « facultatif » est lisible avant de taper, l'aide (à quoi
 * sert le champ, un exemple du format attendu) reste sous le champ, et
 * l'erreur s'affiche juste en dessous, avec ce qu'il faut faire.
 *
 * Le libellé et l'aide sont hors du <label> : le lecteur d'écran annonce le
 * nom du champ, puis l'aide et l'erreur comme description.
 */
/** Props que Champ lit et pose sur le contrôle qu'il entoure. */
export type ControleProps = { id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean };

const texte = z.string();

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
  children: ReactElement<ControleProps>;
}) {
  const auto = useId();
  // Libellé, aide et erreur en français dans le code : traduits ici, pour
  // tous les formulaires (13/12/2026).
  const { t } = useT();
  const tr = (v: ReactNode) => {
    const text = texte.safeParse(v);
    return text.success ? t(text.data) : v;
  };
  const id = children.props.id ?? `champ${auto.replace(/:/g, "")}`;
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
        {/* L'espace sépare les mots dans le nom lu par un lecteur d'écran
            (« Prénom obligatoire », pas « Prénomobligatoire »). */}
        {requis && <> <span className="field-required">{t("obligatoire")}</span></>}
        {facultatif && <> <span className="field-optional">{t("facultatif")}</span></>}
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

/** Erreur d'un champ, posée près de lui ; `champ` vaut le name du contrôle. */
export type ErreurChamp = { error: string; field?: string };

type Controle = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const estControle = (e: EventTarget): e is Controle =>
  e instanceof HTMLInputElement ||
  e instanceof HTMLSelectElement ||
  e instanceof HTMLTextAreaElement;

/**
 * Message d'un contrôle refusé, en mots qui disent quoi faire. Les messages
 * viennent du champ : `data-requis` (champ vide), `data-format` (format ou
 * longueur), `data-chiffres` (nombre minimal de chiffres), `data-telephone`
 * (numéro joignable, voir phoneValid).
 */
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

/** Tous les champs refusés d'un formulaire, dans l'ordre de la page. */
export function erreursDe(form: HTMLFormElement) {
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

/**
 * Vérification au fil de la saisie, sans les bulles du navigateur :
 *  - à l'envoi, chaque champ refusé reçoit son message et le premier prend
 *    le focus ; rien ne part, rien n'est effacé ;
 *  - en quittant un champ rempli, son format est vérifié tout de suite ;
 *  - une erreur disparaît dès que le champ est corrigé.
 * Une erreur rendue par le serveur pour un champ (`serveur`) s'affiche au
 * même endroit et prend le focus.
 */
export function useVerification(serveur?: ErreurChamp | null) {
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement | null>(null);
  // Dépend des valeurs, pas de l'objet : un appelant qui écrit
  // useVerification({ error, field }) en crée un nouveau à chaque rendu.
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
      // En quittant un champ vide, rien : on ne gronde pas avant l'envoi.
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

  const setForm = useCallback((el: HTMLFormElement | null) => {
    form.current = el;
  }, []);

  return {
    erreurs,
    /** Pour un formulaire qui garde aussi sa propre référence. */
    setForm,
    /** Efface l'erreur d'un champ (contrôle piloté par l'état, par exemple). */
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
