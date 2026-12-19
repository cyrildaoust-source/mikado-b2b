import { useId, useState } from "react";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Checkbox } from "../ui/checkbox";
import { Label } from "../ui/label";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "../ui/native-select";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Switch } from "../ui/switch";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { VariantRadioGroup, VariantRadioItem } from "../ui/variant-radio-group";
import { Group, Sample, focusSample, usePalette } from "./layout";

const fields = [
  ["Vide", {}],
  ["Rempli", { defaultValue: "Villa Uccle" }],
  ["Focus clavier", { defaultValue: "Villa Uccle", className: focusSample }],
  ["Erreur", { defaultValue: "?", "aria-invalid": true }],
  ["Lecture seule", { defaultValue: "Villa Uccle", readOnly: true }],
  ["Désactivé", { defaultValue: "Villa Uccle", disabled: true }],
] as const;

export function Inputs() {
  return (
    <>
      <Group title="États" wide>
        {fields.map(([name, props]) => (
          <Sample key={name} name={name}>
            <Input aria-label={name} placeholder="Nom du projet" {...props} />
          </Sample>
        ))}
      </Group>
      <Group title="Types" wide>
        <Sample name="Recherche">
          <Input
            type="search"
            aria-label="Recherche"
            placeholder="Rechercher…"
          />
        </Sample>
        <Sample name="E-mail">
          <Input type="email" placeholder="nom@bureau.be" aria-label="E-mail" />
        </Sample>
        <Sample name="Nombre">
          <Input type="number" defaultValue="3" aria-label="Nombre" />
        </Sample>
        <Sample name="Date">
          <Input type="date" aria-label="Date" />
        </Sample>
        <Sample name="Mot de passe">
          <Input
            type="password"
            autoComplete="new-password"
            defaultValue="exemple"
            aria-label="Mot de passe"
          />
        </Sample>
        <Sample name="Fichier">
          <Input type="file" aria-label="Fichier local" />
        </Sample>
      </Group>
    </>
  );
}

export function Textareas() {
  return (
    <Group title="États" wide>
      {fields.map(([name, props]) => (
        <Sample key={name} name={name}>
          <Textarea aria-label={name} placeholder="Note du projet" {...props} />
        </Sample>
      ))}
      <Sample name="Plusieurs lignes" full>
        <Textarea
          rows={4}
          aria-label="Plusieurs lignes"
          defaultValue={
            "Salon · Chêne clair\nCuisine · Noyer\nBureau · Lin naturel"
          }
        />
      </Sample>
    </Group>
  );
}

export function Labels() {
  const id = useId();
  return (
    <Group title="États" wide>
      <Sample name="Champ associé">
        <div className="grid w-full gap-2">
          <Label htmlFor={id}>Nom du projet</Label>
          <Input id={id} placeholder="Villa Uccle" />
        </div>
      </Sample>
      <Sample name="Obligatoire">
        <div className="grid w-full gap-2">
          <Label htmlFor={id + "required"}>
            E-mail <span aria-hidden>*</span>
          </Label>
          <Input id={id + "required"} type="email" required />
        </div>
      </Sample>
      <Sample name="Case associée">
        <Checkbox id={id + "a"} />
        <Label htmlFor={id + "a"}>Montants HTVA</Label>
      </Sample>
      <Sample name="Désactivé">
        <Checkbox id={id + "b"} disabled />
        <Label htmlFor={id + "b"}>Montants HTVA</Label>
      </Sample>
    </Group>
  );
}

const choices = [
  ["Non coché", {}],
  ["Coché", { defaultChecked: true }],
  ["Focus clavier", { className: focusSample }],
  ["Désactivé", { disabled: true }],
  ["Coché et désactivé", { disabled: true, defaultChecked: true }],
] as const;

export function Checkboxes() {
  return (
    <Group title="États">
      {choices.map(([name, props]) => (
        <Sample name={name} key={name}>
          <Checkbox aria-label={name} {...props} />
        </Sample>
      ))}
      <Sample name="Indéterminé">
        <Checkbox defaultChecked="indeterminate" aria-label="Indéterminé" />
      </Sample>
      <Sample name="Indéterminé désactivé">
        <Checkbox
          defaultChecked="indeterminate"
          disabled
          aria-label="Indéterminé désactivé"
        />
      </Sample>
      <Sample name="Erreur">
        <Checkbox aria-invalid aria-label="Erreur" />
      </Sample>
      <Sample name="Avec libellé">
        <Label>
          <Checkbox defaultChecked />
          Inclure les prix
        </Label>
      </Sample>
    </Group>
  );
}

export function Switches() {
  return (
    <>
      {(["default", "sm"] as const).map((size) => (
        <Group key={size} title={size === "sm" ? "Compact" : "Standard"}>
          {choices.map(([name, props]) => (
            <Sample name={name} key={name}>
              <Switch size={size} aria-label={name} {...props} />
            </Sample>
          ))}
          <Sample name="Avec libellé">
            <Label>
              <Switch size={size} defaultChecked />
              Prix pro
            </Label>
          </Sample>
        </Group>
      ))}
    </>
  );
}

export function Radios() {
  return (
    <Group title="États" wide>
      {[
        "Aucun choix",
        "Sélection",
        "Focus clavier",
        "Option désactivée",
        "Groupe désactivé",
        "Erreur",
      ].map((name, i) => (
        <Sample key={name} name={name}>
          <RadioGroup
            aria-label={name}
            defaultValue={i === 0 || i === 5 ? undefined : "htva"}
            disabled={i === 4}
            orientation="horizontal"
            className="flex flex-wrap gap-5"
          >
            <Label>
              <RadioGroupItem
                value="htva"
                aria-invalid={i === 5}
                className={i === 2 ? focusSample : undefined}
              />
              HTVA
            </Label>
            <Label>
              <RadioGroupItem
                value="tvac"
                aria-invalid={i === 5}
                disabled={i === 3}
              />
              TVAC
            </Label>
          </RadioGroup>
        </Sample>
      ))}
      <Sample name="Vertical">
        <RadioGroup
          orientation="vertical"
          aria-label="Livraison"
          defaultValue="pickup"
        >
          <Label>
            <RadioGroupItem value="pickup" />
            Retrait
          </Label>
          <Label>
            <RadioGroupItem value="delivery" />
            Livraison
          </Label>
        </RadioGroup>
      </Sample>
    </Group>
  );
}

export function VariantRadios() {
  const [value, setValue] = useState("chene");
  return (
    <Group title="Variantes du devis" wide>
      {["Choix de la finition", "Proposition validée"].map((name, i) => (
        <Sample key={name} name={name}>
          <VariantRadioGroup aria-label={name} value={value} onValueChange={setValue}
            className="flex flex-wrap gap-5" disabled={i === 1}>
            <Label><VariantRadioItem value="chene" />Chêne</Label>
            <Label><VariantRadioItem value="noyer" />Noyer</Label>
          </VariantRadioGroup>
        </Sample>
      ))}
    </Group>
  );
}

const selects = [
  { name: "Vide" },
  { name: "Sélection", value: "salon" },
  { name: "Focus clavier", className: focusSample, value: "salon" },
  { name: "Erreur", invalid: true },
  { name: "Désactivé", value: "bureau", disabled: true },
  { name: "Compact", value: "bureau", small: true },
] as const satisfies readonly Choice[];

type Choice = {
  name: string;
  value?: string;
  disabled?: boolean;
  invalid?: boolean;
  small?: boolean;
  className?: string;
};

export function Selects({ native = false }: { native?: boolean }) {
  const style = usePalette();
  return (
    <Group title="États" wide>
      {selects.map(
        ({ name, value, disabled, invalid, small, className }: Choice) => (
          <Sample key={name} name={name}>
            {native ? (
              <NativeSelect
                aria-label={name}
                className={className}
                disabled={disabled}
                aria-invalid={invalid}
                defaultValue={value ?? ""}
                size={small ? "sm" : "default"}
              >
                <NativeSelectOption value="" disabled>
                  Choisir une pièce
                </NativeSelectOption>
                <NativeSelectOptGroup label="Rez-de-chaussée">
                  <NativeSelectOption value="salon">Salon</NativeSelectOption>
                  <NativeSelectOption value="cuisine" disabled>
                    Cuisine
                  </NativeSelectOption>
                </NativeSelectOptGroup>
                <NativeSelectOptGroup label="Étage">
                  <NativeSelectOption value="bureau">Bureau</NativeSelectOption>
                  <NativeSelectOption value="chambre">
                    Chambre
                  </NativeSelectOption>
                </NativeSelectOptGroup>
              </NativeSelect>
            ) : (
              <Select defaultValue={value} disabled={disabled}>
                <SelectTrigger
                  aria-label={name}
                  size={small ? "sm" : "default"}
                  className={"w-full " + (className ?? "")}
                  aria-invalid={invalid}
                >
                  <SelectValue placeholder="Choisir une pièce" />
                </SelectTrigger>
                <SelectContent style={style} position="popper" sideOffset={4}>
                  <SelectGroup>
                    <SelectLabel>Rez-de-chaussée</SelectLabel>
                    <SelectItem value="salon">Salon</SelectItem>
                    <SelectItem value="cuisine" disabled>
                      Cuisine
                    </SelectItem>
                  </SelectGroup>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Étage</SelectLabel>
                    <SelectItem value="bureau">Bureau</SelectItem>
                    <SelectItem value="chambre">Chambre</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
          </Sample>
        ),
      )}
    </Group>
  );
}
