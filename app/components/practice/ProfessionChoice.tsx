import { useState } from "react";
import { PROFESSIONS, type Choice } from "../../domain/practice";
import { Champ } from "../form/Champ";
import { useT } from "../../i18n/react";

/**
 * Choix en pastilles (cases ou boutons radio cachés). Contrôlé avec
 * `selected`/`onPick` (un seul choix), libre avec `isChecked`.
 */
export function ChoiceChips({
  name,
  choices,
  multiple = false,
  required = false,
  selected,
  onPick,
  isChecked,
  requiredMessage,
  describedBy,
}: {
  /** Message montré près des pastilles si rien n'est choisi. */
  requiredMessage?: string;
  describedBy?: string;
  name: string;
  choices: readonly Choice[];
  multiple?: boolean;
  required?: boolean;
  selected?: string;
  onPick?: (code: string) => void;
  isChecked?: (code: string) => boolean;
}) {
  const { t } = useT();
  return (
    <div className="pq-chips">
      {choices.map(([code, label]) => (
        <label key={code} className="pq-chip">
          <input
            type={multiple ? "checkbox" : "radio"}
            name={name}
            value={code}
            required={required}
            data-requis={requiredMessage}
            aria-describedby={describedBy}
            {...(onPick
              ? { checked: selected === code, onChange: () => onPick(code) }
              : { defaultChecked: isChecked?.(code) })}
          />
          <span>{t(label)}</span>
        </label>
      ))}
    </div>
  );
}

/**
 * « Vous êtes » (Cyril, 13/12/2026) : quatre choix en pastilles, « Autre »
 * ouvre un champ pour préciser. Partagé avec « Ma pratique ».
 */
export function ProfessionChoice({
  initial = "",
  initialOther = "",
  errors = {},
  markRequired = false,
}: {
  initial?: string;
  initialOther?: string;
  /** Erreurs par champ (profession, professionOther), affichées sous le choix. */
  errors?: Record<string, string>;
  /** Mention « obligatoire » à côté de « Vous êtes ». */
  markRequired?: boolean;
}) {
  const { t, tx } = useT();
  const [value, setValue] = useState(initial);
  const error = errors.profession;
  return (
    <fieldset
      className="pq-profession"
      data-erreur={error ? "" : undefined}
      aria-describedby={error ? "profession-erreur" : undefined}
    >
      <legend>
        {tx("Vous êtes{v1}", { v1: markRequired && <> <span className="field-required">{t("obligatoire")}</span></> })}
      </legend>
      <ChoiceChips
        name="profession"
        choices={PROFESSIONS}
        required
        requiredMessage="Choisissez votre profession, ou « Autre » pour la préciser."
        describedBy={error ? "profession-erreur" : undefined}
        selected={value}
        onPick={setValue}
      />
      {error && (
        <p className="champ-erreur" id="profession-erreur">
          {error}
        </p>
      )}
      {value === "autre" && (
        <Champ
          label={t("Précisez votre profession")}
          className="pq-other"
          requis={markRequired}
          aide={t("Exemple : paysagiste, home stager, scénographe")}
          erreur={errors.professionOther}
        >
          <input
            name="professionOther"
            required
            minLength={2}
            maxLength={80}
            defaultValue={initialOther}
            data-requis={t("Précisez votre profession, par exemple paysagiste.")}
            data-format={t("Précisez votre profession en deux lettres au moins.")}
            autoFocus={!initialOther}
          />
        </Champ>
      )}
    </fieldset>
  );
}
