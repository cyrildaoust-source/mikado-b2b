import { useEffect, useId, useState } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  Copy,
  Ellipsis,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Input } from "../ui/input";
import { Kbd } from "../ui/kbd";
import { Label } from "../ui/label";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "../ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "../ui/sheet";
import { Toaster } from "../ui/sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import { directions, Group, Sample, sides, usePalette } from "./layout";

export function Dialogs() {
  const style = usePalette();
  const [name, setName] = useState("Villa Uccle");
  return (
    <Group title="États" wide>
      <Sample name="Formulaire">
        <Dialog>
          <DialogTrigger asChild>
            <Button>Renommer</Button>
          </DialogTrigger>
          <DialogContent style={style}>
            <DialogHeader>
              <DialogTitle>Renommer le projet</DialogTitle>
              <DialogDescription>
                Nom affiché dans cet aperçu.
              </DialogDescription>
            </DialogHeader>
            <Label className="grid gap-2">
              Projet
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </Label>
            <DialogFooter>
              <DialogClose asChild>
                <Button disabled={!name.trim()}>Terminer</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <span className="min-w-0 wrap-anywhere text-sm">{name}</span>
      </Sample>
      <Sample name="Sans croix">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">Voir le projet</Button>
          </DialogTrigger>
          <DialogContent style={style} showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>{name || "Projet"}</DialogTitle>
              <DialogDescription>Uccle · Trois pièces</DialogDescription>
            </DialogHeader>
            <DialogFooter showCloseButton />
          </DialogContent>
        </Dialog>
      </Sample>
      <Sample name="Désactivé">
        <Dialog>
          <DialogTrigger asChild>
            <Button disabled>Ouvrir</Button>
          </DialogTrigger>
        </Dialog>
      </Sample>
    </Group>
  );
}

export function Alerts() {
  const style = usePalette();
  const [last, setLast] = useState("");
  return (
    <Group title="États" wide>
      {(["default", "sm"] as const).map((size) => {
        const destructive = size === "sm";
        const verb = destructive ? "Supprimer" : "Archiver";
        return (
          <Sample
            key={size}
            name={destructive ? "Compact · Danger" : "Standard"}
          >
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant={destructive ? "destructive" : "default"}>
                  {verb}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent
                className="max-sm:max-w-[calc(100%-var(--espace-32))]!"
                size={size}
                style={style}
              >
                <AlertDialogHeader>
                  <AlertDialogTitle>{verb} ce projet ?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Exemple sans effet sur tes projets.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-wrap">
                  <AlertDialogCancel
                    variant="ghost"
                    onClick={() => setLast("Annulé")}
                  >
                    Annuler
                  </AlertDialogCancel>
                  <AlertDialogAction
                    variant={destructive ? "destructive" : "default"}
                    onClick={() => setLast("Confirmé")}
                  >
                    {verb}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </Sample>
        );
      })}
      <Sample name="Désactivé">
        <Button disabled>Archiver</Button>
      </Sample>
      <span role="status" className="text-sm">
        {last}
      </span>
    </Group>
  );
}

export function Sheets() {
  const style = usePalette();
  return (
    <Group title="Positions" wide>
      {directions.map((side) => (
        <Sample key={side} name={sides[side]}>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="secondary">Ouvrir</Button>
            </SheetTrigger>
            <SheetContent side={side} style={style}>
              <SheetHeader>
                <SheetTitle>Villa Uccle</SheetTitle>
                <SheetDescription>Bruxelles · 3 pièces</SheetDescription>
              </SheetHeader>
              <div className="grid gap-3 p-4 pt-0 text-sm">
                <span>Salon</span>
                <span>Bureau</span>
                <span>Cuisine</span>
              </div>
            </SheetContent>
          </Sheet>
        </Sample>
      ))}
      <Sample name="Désactivé">
        <Button disabled>Ouvrir</Button>
      </Sample>
    </Group>
  );
}

export function Popovers() {
  const style = usePalette();
  return (
    <Group title="Positions" wide>
      {directions.map((side) => (
        <Sample key={side} name={sides[side]}>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="secondary">
                Quantité
                <ChevronDown />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              style={style}
              side={side}
              align="start"
              collisionPadding={12}
              className="w-56"
            >
              <PopoverHeader>
                <PopoverTitle>Quantité</PopoverTitle>
                <Input
                  min="1"
                  defaultValue="2"
                  type="number"
                  aria-label="Quantité"
                />
              </PopoverHeader>
            </PopoverContent>
          </Popover>
        </Sample>
      ))}
      <Sample name="Désactivé">
        <Button disabled>
          Quantité
          <ChevronDown />
        </Button>
      </Sample>
    </Group>
  );
}

export function Tooltips() {
  const style = usePalette();
  return (
    <TooltipProvider delayDuration={100}>
      <Group title="Survol et focus" wide>
        {directions.map((side) => (
          <Sample key={side} name={sides[side]}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" aria-label="Rechercher" variant="secondary">
                  <Search />
                </Button>
              </TooltipTrigger>
              <TooltipContent
                side={side}
                style={style}
                sideOffset={6}
                collisionPadding={10}
              >
                Rechercher <Kbd>⌘ K</Kbd>
              </TooltipContent>
            </Tooltip>
          </Sample>
        ))}
      </Group>
    </TooltipProvider>
  );
}

export function Menus() {
  const [prices, setPrices] = useState(true);
  const [view, setView] = useState("net");
  const [action, setAction] = useState("");
  const style = usePalette();
  return (
    <>
      <Group title="États" wide>
        <Sample name="Actions">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary">
                Autres actions
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent style={style} align="start" className="w-52">
              <DropdownMenuLabel>Villa Uccle</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setAction("Dupliqué")}>
                <Copy />
                Dupliquer<DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setAction("Archivé")}>
                <Archive />
                Archiver
              </DropdownMenuItem>
              <DropdownMenuItem disabled>Transférer</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setAction("Supprimé")}
              >
                <Trash2 />
                Supprimer
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="text-sm" role="status">
            {action}
          </span>
        </Sample>
        <Sample name="Case et choix unique">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary">
                {prices
                  ? view === "net"
                    ? "Prix HTVA"
                    : "Prix TVAC"
                  : "Sans prix"}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent style={style} align="start">
              <DropdownMenuCheckboxItem
                checked={prices}
                onCheckedChange={setPrices}
                onSelect={(e) => e.preventDefault()}
              >
                Afficher les prix
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup value={view} onValueChange={setView}>
                <DropdownMenuRadioItem disabled={!prices} value="net">
                  HTVA
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem disabled={!prices} value="gross">
                  TVAC
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Sample>
        <Sample name="Sous-menu">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary">
                <Plus />
                Ajouter
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent style={style} align="start">
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Pièce</DropdownMenuSubTrigger>
                <DropdownMenuSubContent style={style}>
                  {["Salon", "Bureau"].map((r) => (
                    <DropdownMenuItem key={r} onSelect={() => setAction(r)}>
                      {r}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
        </Sample>
        <Sample name="Désactivé">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled variant="secondary">
                Autres actions
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </DropdownMenu>
        </Sample>
      </Group>
    </>
  );
}

const notices = [
  ["Simple", "message", "Projet enregistré"],
  ["Information", "info", "3 pièces"],
  ["Succès", "success", "Devis prêt"],
  ["Avertissement", "warning", "Échéance proche"],
  ["Erreur", "error", "Champ manquant"],
  ["Chargement", "loading", "Enregistrement…"],
] as const;

export function Notifications() {
  const id = useId();
  useEffect(
    () => () => {
      toast.dismiss(id);
      toast.dismiss(id + "-undo");
    },
    [id],
  );
  const options = { id, toasterId: id, duration: 5000 };
  return (
    <>
      <Toaster id={id} position="bottom-center" closeButton />
      <Group title="Notifications">
        {notices.map(([name, kind, message]) => (
          <Sample key={kind} name={name}>
            <Button
              variant="secondary"
              onClick={() => toast[kind](message, options)}
            >
              Afficher
            </Button>
          </Sample>
        ))}
        <Sample name="Action">
          <Button
            variant="secondary"
            onClick={() =>
              toast("Archivé", {
                ...options,
                action: {
                  label: "Annuler",
                  onClick: () =>
                    toast.success("Rétabli", { ...options, id: id + "-undo" }),
                },
              })
            }
          >
            Afficher
          </Button>
        </Sample>
        <Sample name="Fermeture">
          <Button
            variant="ghost"
            onClick={() => {
              toast.dismiss(id);
              toast.dismiss(id + "-undo");
            }}
          >
            <Check />
            Fermer
          </Button>
        </Sample>
      </Group>
    </>
  );
}
