import { useState } from "react";
import { Checkbox } from "../ui/checkbox";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../ui/resizable";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import { Separator } from "../ui/separator";
import { Skeleton } from "../ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import { Group, Sample } from "./layout";

const projects = [
  "Villa Uccle",
  "Loft Tour & Taxis",
  "Maison Coghen",
  "Bureau Flagey",
  "Penthouse Louise",
  "Atelier Stockel",
  "Appartement Brugmann",
];

export function ScrollAreas() {
  return (
    <Group title="Défilement" wide>
      <Sample name="Vertical">
        <ScrollArea className="h-36 w-full" type="always">
          {projects.map((name) => (
            <div className="p-2 text-sm" key={name}>
              {name}
            </div>
          ))}
        </ScrollArea>
      </Sample>
      <Sample name="Horizontal">
        <ScrollArea className="w-full min-w-0" type="always">
          <div className="flex w-max gap-6 py-6">
            {projects.map((name) => (
              <span className="text-sm" key={name}>
                {name}
              </span>
            ))}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </Sample>
      <Sample name="Sans défilement">
        <ScrollArea className="h-20 w-full" type="auto">
          <div className="p-2 text-sm">Villa Uccle</div>
        </ScrollArea>
      </Sample>
    </Group>
  );
}

export function Resizables() {
  return (
    <Group title="Panneaux" wide>
      {(["horizontal", "vertical"] as const).map((orientation) => (
        <Sample
          key={orientation}
          name={orientation === "horizontal" ? "Horizontal" : "Vertical"}
        >
          <div className="h-48 w-full min-w-0 rounded-lg bg-muted/50">
            <ResizablePanelGroup orientation={orientation}>
              <ResizablePanel defaultSize="40%" minSize="25%">
                <div className="flex h-full items-center justify-center text-sm">
                  Liste
                </div>
              </ResizablePanel>
              <ResizableHandle
                withHandle
                aria-label={
                  orientation === "horizontal" ? "Largeur" : "Hauteur"
                }
              />
              <ResizablePanel defaultSize="60%" minSize="25%">
                <div className="flex h-full items-center justify-center text-sm">
                  Détail
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </div>
        </Sample>
      ))}
      <Sample name="Verrouillé">
        <div className="h-24 w-full rounded-lg bg-muted/50">
          <ResizablePanelGroup disabled>
            <ResizablePanel>
              <div className="p-3 text-sm">Liste</div>
            </ResizablePanel>
            <ResizableHandle disabled aria-label="Largeur fixe" />
            <ResizablePanel>
              <div className="p-3 text-sm">Détail</div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      </Sample>
    </Group>
  );
}

export function Separators() {
  return (
    <Group title="Orientations" wide>
      <Sample name="Horizontal">
        <div className="grid w-full gap-3 text-sm">
          Salon
          <Separator decorative={false} />
          Cuisine
        </div>
      </Sample>
      <Sample name="Vertical">
        <div className="flex h-6 items-center gap-3 text-sm">
          Salon
          <Separator decorative={false} orientation="vertical" />
          Cuisine
        </div>
      </Sample>
    </Group>
  );
}

export function Skeletons() {
  return (
    <Group title="Chargement" wide>
      <Sample name="Texte">
        <div className="grid w-full gap-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </Sample>
      <Sample name="Profil">
        <Skeleton className="size-12 rounded-full" />
        <div className="grid flex-1 gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </Sample>
      <Sample name="Image">
        <Skeleton className="aspect-video w-full" />
      </Sample>
      <Sample name="Statique">
        <Skeleton className="h-12 w-full animate-none" />
      </Sample>
    </Group>
  );
}

export function Tables() {
  const [picked, setPicked] = useState<string[]>([projects[1]]);
  const rows = projects.slice(0, 3);
  return (
    <Group title="États">
      <Sample name="Sélection et survol" full>
        <Table aria-label="Projets">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Tout sélectionner"
                  checked={
                    picked.length === 0
                      ? false
                      : picked.length === rows.length
                        ? true
                        : "indeterminate"
                  }
                  onCheckedChange={(v) => setPicked(v ? rows : [])}
                />
              </TableHead>
              <TableHead>Projet</TableHead>
              <TableHead className="text-right">Pièces</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((name, i) => (
              <TableRow
                key={name}
                data-state={picked.includes(name) ? "selected" : undefined}
              >
                <TableCell>
                  <Checkbox
                    aria-label={name}
                    checked={picked.includes(name)}
                    onCheckedChange={(v) =>
                      setPicked((old) =>
                        v ? [...old, name] : old.filter((x) => x !== name),
                      )
                    }
                  />
                </TableCell>
                <TableCell className="whitespace-normal">{name}</TableCell>
                <TableCell className="text-right">{i + 1}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={2}>Total</TableCell>
              <TableCell className="text-right">6</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </Sample>
      <Sample name="Chargement" full>
        <Table aria-label="Chargement" aria-busy>
          <TableBody>
            {[1, 2].map((n) => (
              <TableRow key={n}>
                <TableCell>
                  <Skeleton className="h-4 w-2/3" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-full" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Sample>
      <Sample name="Vide" full>
        <Table aria-label="Aucun projet">
          <TableBody>
            <TableRow>
              <TableCell className="py-6 text-center text-muted-foreground">
                Aucun projet
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Sample>
    </Group>
  );
}
