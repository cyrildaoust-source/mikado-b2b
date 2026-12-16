import { useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  Plus,
  LoaderCircle,
  Check,
  ArrowUpRight,
  Star,
} from "lucide-react";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { NativeSelect } from "../ui/native-select";
import { Toggle } from "../ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { Group, Sample, focusSample, sizes, variants } from "./layout";

const hover = {
  default: "bg-primary/90",
  secondary: "bg-secondary/80",
  outline: "bg-accent text-accent-foreground",
  ghost: "bg-accent text-accent-foreground",
  destructive: "bg-destructive/90",
  link: "underline",
};

type Variant = (typeof variants)[number];
type Size = (typeof sizes)[number];

export function Buttons() {
  const [variant, setVariant] = useState<Variant>("default");
  const [size, setSize] = useState<Size>("default");
  const [clicked, setClicked] = useState(false);
  const props = { variant, size, "aria-label": "Ajouter" };
  const label = size.startsWith("icon") ? <Plus /> : "Ajouter";
  return (
    <>
      <div className="grid min-w-0 items-center gap-6 rounded-xl bg-muted/50 p-5 sm:grid-cols-2 sm:p-8">
        <div className="flex min-h-24 items-center justify-center">
          <Button
            type="button"
            {...props}
            aria-label={clicked ? "Ajouté" : "Ajouter"}
            onClick={() => setClicked(!clicked)}
          >
            {clicked ? <Check /> : <Plus />}
            {!size.startsWith("icon") && (clicked ? "Ajouté" : "Ajouter")}
          </Button>
        </div>
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-sm font-medium">
            Variante
            <NativeSelect
              value={variant}
              onChange={(e) =>
                setVariant(
                  variants.find((v) => v === e.target.value) ?? "default",
                )
              }
            >
              {variants.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Taille
            <NativeSelect
              value={size}
              onChange={(e) =>
                setSize(sizes.find((v) => v === e.target.value) ?? "default")
              }
            >
              {sizes.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </NativeSelect>
          </label>
        </div>
      </div>
      <Group title="États">
        <Sample name="Repos">
          <Button {...props}>{label}</Button>
        </Sample>
        <Sample name="Survol">
          <Button {...props} className={hover[variant]}>
            {label}
          </Button>
        </Sample>
        <Sample name="Focus clavier">
          <Button
            {...props}
            className={
              variant === "destructive"
                ? "border-ring ring-3 ring-destructive/20"
                : focusSample
            }
          >
            {label}
          </Button>
        </Sample>
        <Sample name="Appui">
          <PressExample variant={variant} size={size} />
        </Sample>
        <Sample name="Désactivé">
          <Button {...props} disabled>
            {label}
          </Button>
        </Sample>
        <Sample name="Chargement">
          <Button {...props} aria-label="Ajout en cours" disabled aria-busy>
            <LoaderCircle className="motion-safe:animate-spin" />
            {!size.startsWith("icon") && "Ajout…"}
          </Button>
        </Sample>
      </Group>
      <Group title="Variantes">
        {variants.map((v) => (
          <Sample key={v} name={v}>
            <Button
              variant={v}
              size={size}
              aria-label={"Ajouter · variante " + v}
              onClick={() => setVariant(v)}
            >
              {size.startsWith("icon") ? <Plus /> : "Ajouter"}
            </Button>
          </Sample>
        ))}
      </Group>
      <Group title="Tailles">
        {sizes.map((s) => (
          <Sample key={s} name={s}>
            <Button
              size={s}
              variant={variant}
              aria-label={"Ajouter · taille " + s}
              onClick={() => setSize(s)}
            >
              {s.startsWith("icon") ? <Plus /> : "Ajouter"}
            </Button>
          </Sample>
        ))}
      </Group>
    </>
  );
}

function PressExample({ variant, size }: { variant: Variant; size: Size }) {
  const [pressed, setPressed] = useState(false);
  return (
    <Button
      variant={variant}
      size={size}
      aria-label={pressed ? "Appuyé" : "Maintenir"}
      aria-pressed={pressed}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setPressed(true);
      }}
      onLostPointerCapture={() => setPressed(false)}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") setPressed(true);
      }}
      onKeyUp={() => setPressed(false)}
      onBlur={() => setPressed(false)}
    >
      {size.startsWith("icon") ? (
        pressed ? (
          <Check />
        ) : (
          <Plus />
        )
      ) : pressed ? (
        "Appuyé"
      ) : (
        "Maintenir"
      )}
    </Button>
  );
}

export function Badges() {
  return (
    <>
      <Group title="Variantes">
        {variants.map((v) => (
          <Sample key={v} name={v}>
            <Badge variant={v}>Devis</Badge>
          </Sample>
        ))}
      </Group>
      <Group title="États">
        <Sample name="Avec icône">
          <Badge>
            <Check />
            Signé
          </Badge>
        </Sample>
        <Sample name="Lien">
          <Badge asChild variant="link">
            <a
              href="https://ui.shadcn.com/docs/components/badge"
              target="_blank"
              rel="noreferrer"
            >
              Documentation
              <ArrowUpRight />
            </a>
          </Badge>
        </Sample>
        <Sample name="Focus clavier">
          <Badge className={focusSample}>En cours</Badge>
        </Sample>
        <Sample name="Information">
          <Badge data-tone="info">En attente</Badge>
        </Sample>
        <Sample name="Succès">
          <Badge data-tone="success">Validé</Badge>
        </Sample>
        <Sample name="Attention">
          <Badge data-tone="warning">À relancer</Badge>
        </Sample>
        <Sample name="Erreur">
          <Badge data-tone="critical">Refusé</Badge>
        </Sample>
      </Group>
    </>
  );
}

export function Toggles() {
  return (
    <>
      <Group title="États">
        <Sample name="Inactif">
          <Toggle aria-label="Favori">
            <Star />
          </Toggle>
        </Sample>
        <Sample name="Actif">
          <Toggle defaultPressed aria-label="Favori">
            <Star className="fill-current" />
          </Toggle>
        </Sample>
        <Sample name="Survol">
          <Toggle className="bg-muted text-muted-foreground" aria-label="Gras">
            <Bold />
          </Toggle>
        </Sample>
        <Sample name="Focus clavier">
          <Toggle className={focusSample} aria-label="Gras">
            <Bold />
          </Toggle>
        </Sample>
        <Sample name="Désactivé">
          <Toggle disabled aria-label="Gras">
            <Bold />
          </Toggle>
        </Sample>
        <Sample name="Actif désactivé">
          <Toggle defaultPressed disabled aria-label="Gras">
            <Bold />
          </Toggle>
        </Sample>
        <Sample name="Erreur">
          <Toggle variant="outline" aria-invalid aria-label="Gras">
            <Bold />
          </Toggle>
        </Sample>
      </Group>
      <Group title="Variantes et tailles">
        {(["sm", "default", "lg"] as const).map((size) => (
          <Sample key={size} name={size}>
            <Toggle size={size} aria-label="Gras">
              <Bold />
            </Toggle>
            <Toggle size={size} variant="outline" aria-label="Gras">
              <Bold />
            </Toggle>
          </Sample>
        ))}
      </Group>
    </>
  );
}

const tools = [
  ["Gras", Bold],
  ["Italique", Italic],
  ["Souligné", Underline],
] as const;
function marks(disabled = false) {
  return tools.map(([name, Icon], i) => (
    <ToggleGroupItem
      key={name}
      value={name}
      aria-label={name}
      disabled={disabled && i === 2}
    >
      <Icon />
    </ToggleGroupItem>
  ));
}

export function ToggleGroups() {
  return (
    <>
      <Group title="États" wide>
        <Sample name="Aucune sélection">
          <ToggleGroup type="single" aria-label="Texte">
            {marks()}
          </ToggleGroup>
        </Sample>
        <Sample name="Choix unique">
          <ToggleGroup type="single" defaultValue="Gras" aria-label="Texte">
            {marks()}
          </ToggleGroup>
        </Sample>
        <Sample name="Choix multiples">
          <ToggleGroup
            type="multiple"
            defaultValue={["Gras", "Italique"]}
            variant="outline"
            aria-label="Texte"
          >
            {marks()}
          </ToggleGroup>
        </Sample>
        <Sample name="Option désactivée">
          <ToggleGroup
            type="multiple"
            defaultValue={["Italique"]}
            aria-label="Texte"
          >
            {marks(true)}
          </ToggleGroup>
        </Sample>
        <Sample name="Groupe désactivé">
          <ToggleGroup
            type="single"
            defaultValue="Gras"
            disabled
            aria-label="Texte"
          >
            {marks()}
          </ToggleGroup>
        </Sample>
        <Sample name="Vertical">
          <ToggleGroup
            type="multiple"
            orientation="vertical"
            variant="outline"
            spacing={1}
            className="flex-col"
            aria-label="Texte"
          >
            {marks()}
          </ToggleGroup>
        </Sample>
      </Group>
      <Group title="Tailles">
        {(["sm", "default", "lg"] as const).map((size) => (
          <Sample key={size} name={size}>
            <ToggleGroup
              type="multiple"
              aria-label="Texte"
              size={size}
              spacing={1}
              variant="outline"
            >
              {marks()}
            </ToggleGroup>
          </Sample>
        ))}
      </Group>
    </>
  );
}
