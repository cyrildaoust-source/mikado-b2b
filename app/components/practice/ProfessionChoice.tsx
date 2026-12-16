import { useState } from "react";
import { PROFESSIONS, type Choice } from "../../domain/practice";
import { Champ } from "../form/Champ";
import { useT } from "../../i18n/react";
import { Checkbox } from "~/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Input } from "~/components/ui/input";

export function ChoiceChips({
  name,
  label,
  choices,
  multiple = false,
  required = false,
  selected,
  onPick,
  isChecked,
  requiredMessage,
  describedBy,
}: {
  requiredMessage?: string;
  describedBy?: string;
  name: string;
  label: string;
  choices: readonly Choice[];
  multiple?: boolean;
  required?: boolean;
  selected?: string;
  onPick?: (code: string) => void;
  isChecked?: (code: string) => boolean;
}) {
  const { t } = useT();
  const chips = choices.map(([code, text]) => (
    <label key={code} className="pq-chip">
      {multiple ? (
        <Checkbox
          name={name}
          value={code}
          defaultChecked={isChecked?.(code)}
          required={required}
          data-requis={requiredMessage}
          aria-describedby={describedBy}
        />
      ) : (
        <RadioGroupItem value={code} data-requis={requiredMessage} aria-describedby={describedBy} />
      )}
      <span>{t(text)}</span>
    </label>
  ));
  if (multiple) return <div className="pq-chips">{chips}</div>;
  return (
    <RadioGroup
      className="pq-chips flex flex-wrap gap-2"
      name={name}
      aria-label={label}
      aria-invalid={describedBy ? true : undefined}
      aria-describedby={describedBy}
      required={required}
      value={selected}
      defaultValue={choices.find(([code]) => isChecked?.(code))?.[0]}
      onValueChange={onPick}
    >
      {chips}
    </RadioGroup>
  );
}

export function ProfessionChoice({
  initial = "",
  initialOther = "",
  errors = {},
}: {
  initial?: string;
  initialOther?: string;
  errors?: Record<string, string>;
}) {
  const { t } = useT();
  const [value, setValue] = useState(initial);
  const error = errors.profession;
  return (
    <fieldset
      className="pq-profession"
      data-erreur={error ? "" : undefined}
      aria-describedby={error ? "profession-erreur" : undefined}
    >
      <legend>
        {t("Vous êtes")}
      </legend>
      <ChoiceChips
        name="profession"
        label={t("Vous êtes")}
        choices={PROFESSIONS}
        required
        requiredMessage="Choisissez votre profession, ou « Autre » pour la préciser."
        describedBy={error ? "profession-erreur" : undefined}
        selected={value}
        onPick={setValue}
      />
      {error && (
        <p className="champ-erreur" id="profession-erreur">
          {t(error)}
        </p>
      )}
      {value === "autre" && (
        <Champ
          label={t("Précisez votre profession")}
          className="pq-other"
          aide={t("Ex. paysagiste, home stager")}
          erreur={errors.professionOther}
        >
          <Input
            name="professionOther"
            required
            minLength={2}
            maxLength={80}
            defaultValue={initialOther}
            data-requis={t("Précisez votre profession.")}
            data-format={t("Deux lettres au moins.")}
            autoFocus={!initialOther}
          />
        </Champ>
      )}
    </fieldset>
  );
}
