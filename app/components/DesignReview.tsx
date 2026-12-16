import { jeton } from "../design/jetons";
import { lazy, Suspense, useState, type CSSProperties } from "react";
import { CheckCircle2, CircleAlert, Ellipsis, LayoutGrid } from "lucide-react";
import { Link } from "react-router";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  DeferredMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/DeferredMenu";
import { Input } from "./ui/input";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { MarkModal } from "./MarkModal";

import type { BrandSystem } from "../domain/brand-system";
import site from "../assets/site.jpg";
import siteMobile from "../assets/site-mobile.jpg";

const DesignUsages = lazy(() => import("./shadcn-gallery/DesignUsages"));

const lower = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function DesignReview({
  system,
  apercu,
  recherche,
}: {
  system: BrandSystem;
  apercu: CSSProperties;
  recherche: string;
}) {
  const pro = system.id === "pro";
  const used = system.components.filter((c) => c.uses > 0);
  const matches = system.components.filter((c) =>
    [c.name, c.selector, c.source, ...c.files].some((v) =>
      lower(v).includes(recherche),
    ),
  );
  const items = matches.length && recherche ? matches : system.components;
  const problems = system.checks.filter((c) => !c.ok);
  return (
    <Tabs
      key={system.id + recherche}
      defaultValue={recherche && matches.length ? "usage" : "preview"}
      className="min-w-0 gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList
          aria-label={`Composants · ${system.name}`}
          className="max-w-full flex-wrap"
        >
          <TabsTrigger value="preview">Aperçu</TabsTrigger>
          <TabsTrigger value="usage">Usages</TabsTrigger>
          <TabsTrigger value="lint">Contrôle</TabsTrigger>
        </TabsList>
        <span
          className="flex flex-wrap items-center gap-2 text-sm"
          role="status"
        >
          {problems.length ? (
            <CircleAlert className="size-4 text-destructive" aria-hidden />
          ) : (
            <CheckCircle2 className="size-4 text-primary" aria-hidden />
          )}
          {problems.length ? "À vérifier" : "Conforme"}
          <span className="text-muted-foreground">
            · {used.length}/{system.components.length} composants utilisés
          </span>
        </span>
        {pro && (
          <Button asChild size="sm" variant="secondary">
            <Link to="/mark?composant=button">
              <LayoutGrid aria-hidden />
              Explorer les {system.components.length} composants
            </Link>
          </Button>
        )}
      </div>
      <TabsContent value="preview" className="min-w-0">
        {pro ? (
          <ProPreview apercu={apercu} />
        ) : (
          <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-4">
            <picture className="min-w-0 lg:col-span-3">
              <source
                media={`(max-width: ${jeton("--rupture-700")})`}
                srcSet={siteMobile}
              />
              <img
                className="block h-auto w-full rounded-lg"
                src={site}
                alt="Accueil de la boutique"
              />
            </picture>
            <img
              className="hidden h-auto w-full rounded-lg lg:block"
              src={siteMobile}
              alt="Accueil sur mobile"
            />
          </div>
        )}
      </TabsContent>
      <TabsContent value="usage" className="min-w-0">
        <Suspense fallback={<p role="status">Chargement…</p>}>
          <DesignUsages items={items} pro={pro} />
        </Suspense>
      </TabsContent>
      <TabsContent
        value="lint"
        className="data-[state=inactive]:hidden grid min-w-0 gap-3 text-sm"
      >
        {system.checks.map((check, i) => (
          <div key={i} className="flex min-w-0 items-start gap-2 wrap-anywhere">
            {check.ok ? (
              <CheckCircle2
                className="mt-1 size-4 shrink-0 text-primary"
                aria-label="Conforme"
              />
            ) : (
              <CircleAlert
                className="mt-1 size-4 shrink-0 text-destructive"
                aria-label="À corriger"
              />
            )}
            <div className="min-w-0">
              <strong>{check.name}</strong>
              <span className="block text-muted-foreground">
                {check.detail}
              </span>
            </div>
          </div>
        ))}
        {pro && <a href="#lisibilite">Voir les contrastes</a>}
      </TabsContent>
    </Tabs>
  );
}

function ProPreview({ apercu }: { apercu: CSSProperties }) {
  const [dialog, setDialog] = useState(false);
  const [nom, setNom] = useState("Villa Uccle");
  const [statut, setStatut] = useState("ouverts");
  return (
    <div
      style={apercu}
      className="grid min-w-0 grid-cols-1 gap-5 bg-background py-2 text-foreground md:grid-cols-2"
    >
      <div className="grid min-w-0 grid-cols-1 gap-3">
        <label className="grid min-w-0 gap-2 text-sm">
          Projet
          <Input value={nom} onChange={(e) => setNom(e.currentTarget.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => setDialog(true)}>
            Aperçu
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setNom("Villa Uccle")}
          >
            Rétablir
          </Button>
          <DeferredMenu
            trigger={
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Autres actions"
              >
                <Ellipsis aria-hidden />
              </Button>
            }
          >
            <DropdownMenuContent style={apercu} align="end">
              <DropdownMenuItem onSelect={() => setDialog(true)}>
                Voir le projet
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setNom("")}>
                Vider le champ
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DeferredMenu>
        </div>
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-3">
        <ToggleGroup
          type="single"
          value={statut}
          onValueChange={(v) => {
            if (v) setStatut(v);
          }}
          aria-label="État des projets"
        >
          <ToggleGroupItem value="ouverts">Ouverts</ToggleGroupItem>
          <ToggleGroupItem value="tous">Tous</ToggleGroupItem>
        </ToggleGroup>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox defaultChecked />
          Inclure les montants
        </label>
        <RadioGroup
          aria-label="Affichage des prix"
          className="flex flex-wrap gap-4"
          defaultValue="net"
        >
          <label className="flex items-center gap-2 text-sm">
            <RadioGroupItem value="net" />
            HTVA
          </label>
          <label className="flex items-center gap-2 text-sm">
            <RadioGroupItem value="brut" />
            TVAC
          </label>
        </RadioGroup>
      </div>
      {dialog && (
        <MarkModal title={nom || "Projet"} onClose={() => setDialog(false)}>
          <div className="flex flex-wrap justify-end gap-2" style={apercu}>
            <Button variant="secondary" onClick={() => setDialog(false)}>
              Annuler
            </Button>
            <Button onClick={() => setDialog(false)}>Terminer</Button>
          </div>
        </MarkModal>
      )}
    </div>
  );
}
