import { useState } from "react";
import { PROFESSIONS, type Choice } from "../../domain/practice";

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
}: {
  name: string;
  choices: readonly Choice[];
  multiple?: boolean;
  required?: boolean;
  selected?: string;
  onPick?: (code: string) => void;
  isChecked?: (code: string) => boolean;
}) {
  return (
    <div className="pq-chips">
      {choices.map(([code, label]) => (
        <label key={code} className="pq-chip">
          <input
            type={multiple ? "checkbox" : "radio"}
            name={name}
            value={code}
            required={required}
            {...(onPick
              ? { checked: selected === code, onChange: () => onPick(code) }
              : { defaultChecked: isChecked?.(code) })}
          />
          <span>{label}</span>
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
}: {
  initial?: string;
  initialOther?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <fieldset className="pq-profession">
      <legend>Vous êtes</legend>
      <ChoiceChips
        name="profession"
        choices={PROFESSIONS}
        required
        selected={value}
        onPick={setValue}
      />
      {value === "autre" && (
        <label className="pq-other">
          Précisez
          <input
            name="professionOther"
            required
            minLength={2}
            maxLength={80}
            defaultValue={initialOther}
            placeholder="Ex. paysagiste, home stager, scénographe"
            autoFocus={!initialOther}
          />
        </label>
      )}
    </fieldset>
  );
}
