/**
 * Paliers des architectes (relecture du 14/12/2026, constats 11, 65 et 67) :
 * une table en lecture dans la page, et « Modifier les paliers » qui ouvre
 * cette fenêtre. Montants saisis et affichés à la belge (« 150 000 € »,
 * « 12,5 % »). L'envoi part vers l'action de /app/utilisateurs, d'où que la
 * fenêtre soit ouverte (Architectes ou Réglages).
 */
import { useEffect, useState, type ComponentProps } from "react";
import { TableHead } from "~/components/ui/table";
import { useFetcher } from "react-router";
import { toast } from "sonner";
import { LockIcon, Trash2Icon } from "lucide-react";
import { Modal } from "../quote/Modal";
import { ConfirmAction } from "../ui/ConfirmAction";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { baseClassId, percent } from "../../domain/dashboard";
import { money } from "../../domain/format";
import { classDeleteSummary } from "./ArchitectClassPick";

export type Klass = { id: number; name: string; discount: number; threshold: number };
type Architect = {
  id: number;
  name: string;
  classId: number | null;
  current: { id: number; name: string; discount: number } | null;
};

/** « 150 000 » : euros entiers, séparés par milliers. */
const euros = (cents: number) => new Intl.NumberFormat("fr-BE").format(Math.round(cents / 100));
/** Relit une saisie belge : « 150 000 », « 12,5 ». */
const read = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const tidyEuros = (v: string) => {
  const n = read(v);
  return v.trim() && Number.isFinite(n) ? new Intl.NumberFormat("fr-BE").format(Math.round(n)) : v;
};
const tidyPercent = (v: string) => {
  const n = read(v);
  return v.trim() && Number.isFinite(n) ? String(n).replace(".", ",") : v;
};

/** Champ chiffré avec son unité à droite, dans le champ. */
function UnitInput({
  unit,
  tidy,
  className,
  ...props
}: ComponentProps<typeof Input> & { unit: string; tidy: (v: string) => string }) {
  return (
    <div className="relative">
      <Input
        {...props}
        className={`pr-8 text-right tabular-nums ${className ?? ""}`}
        onBlur={(e) => {
          e.currentTarget.value = tidy(e.currentTarget.value);
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
      >
        {unit}
      </span>
    </div>
  );
}

/** Résumé des paliers pour Réglages : « 3 paliers, remise de 5 % à 15 % ». */
export function classesSummary(classes: Klass[]) {
  if (!classes.length) return "Aucun palier : aucune remise pro";
  const d = classes.map((k) => k.discount);
  const lo = Math.min(...d),
    hi = Math.max(...d);
  const n = `${classes.length} palier${classes.length > 1 ? "s" : ""}`;
  return lo === hi ? `${n}, remise de ${percent(lo)}` : `${n}, remise de ${percent(lo)} à ${percent(hi)}`;
}

/** Table en lecture : Lin · 10 % · dès 0 €. */
export function ClassesTable({ classes, architects }: { classes: Klass[]; architects?: Architect[] }) {
  if (!classes.length)
    return <p className="text-sm text-muted-foreground">Aucun palier : aucune remise pro.</p>;
  return (
    <table className="w-full text-sm max-[359px]:[&_td]:px-1 max-[359px]:[&_th]:px-1" data-slot="table">
      <thead>
        <tr className="border-b text-left text-muted-foreground">
          <TableHead scope="col">Palier</TableHead>
          <TableHead scope="col" className="text-right">Remise</TableHead>
          {/* Libellé court : la base du seuil est dans l'infobulle du titre
              « Paliers » (relecture du 15/12/2026, défaut 35). */}
          <TableHead scope="col" className="text-right">
            Dès
          </TableHead>
          {architects && (
            <TableHead scope="col" className="text-right">
              {/* Téléphone étroit : libellé court, nom complet lu à voix haute. */}
              <span className="max-[399px]:hidden">Architectes</span>
              <span className="min-[400px]:hidden" aria-hidden="true">Archi.</span>
              <span className="sr-only min-[400px]:hidden">Architectes</span>
            </TableHead>
          )}
        </tr>
      </thead>
      <tbody>
        {classes.map((k) => (
          <tr key={k.id} className="border-b last:border-0">
            <td className="p-2">{k.name}</td>
            <td className="p-2 text-right tabular-nums">{percent(k.discount)}</td>
            <td className="p-2 text-right tabular-nums">{money(k.threshold).replace(/,00(?=\s?€)/, "")}</td>
            {architects && (
              <td className="p-2 text-right tabular-nums text-muted-foreground">
                {architects.filter((a) => a.current?.id === k.id).length}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Fenêtre d'édition des paliers : un seul « Enregistrer » pour toutes les lignes. */
export function ClassesDialog({
  classes,
  architects,
  onClose,
}: {
  classes: Klass[];
  architects: Architect[];
  onClose: () => void;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const busy = f.state !== "idle";
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (f.state !== "idle" || !f.data) return;
    if (f.data.ok) {
      toast.success(f.data.ok);
      // Une suppression garde la fenêtre ouverte ; l'enregistrement la ferme.
      if (saved) onClose();
    }
    setSaved(false);
  }, [f.state, f.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = classes.map((k) => `${k.id}:${k.name}:${k.discount}:${k.threshold}`).join("|");
  const base = baseClassId(classes);
  return (
    <Modal title="Modifier les paliers" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Palier atteint au chiffre pro HTVA sur 12 mois. Le choix manuel d'un architecte l'emporte s'il est plus haut
      </p>
      <f.Form
        method="post"
        action="/app/utilisateurs"
        className="grid gap-4"
        key={key}
        onSubmit={(e) => {
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          setSaved(submitter?.name !== "delete");
        }}
      >
        <input type="hidden" name="intent" value="classes-save" />
        <div className="grid gap-2">
          <div
            className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_2.25rem] gap-2 text-xs font-medium text-muted-foreground sm:grid"
            aria-hidden="true"
          >
            {/* En-têtes alignés sur les chiffres, avant l'unité (relecture 6, défaut 18). */}
            <span className="pl-3">Palier</span>
            <span className="pr-8 text-right">Remise</span>
            <span className="pr-8 text-right">Dès (12 mois)</span>
            <span />
          </div>
          {classes.map((k) => (
            <div
              key={k.id}
              className="grid border-b border-border pb-3 sm:border-0 sm:pb-0 grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_2.25rem] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_2.25rem] items-center gap-2"
            >
              <input type="hidden" name="cls" value={k.id} />
              <Input name={`name-${k.id}`} defaultValue={k.name} required maxLength={60} aria-label="Nom du palier" className="col-span-3 sm:col-span-1" />
              <UnitInput
                unit="%"
                tidy={tidyPercent}
                name={`discount-${k.id}`}
                defaultValue={String(k.discount).replace(".", ",")}
                inputMode="decimal"
                required
                aria-label={`Remise de ${k.name}, en pour cent`}
              />
              <UnitInput
                unit="€"
                tidy={tidyEuros}
                name={`threshold-${k.id}`}
                defaultValue={euros(k.threshold)}
                inputMode="numeric"
                aria-label={`Palier de ${k.name}, en euros HTVA sur 12 mois`}
              />
              {k.id === base ? (
                // Palier de base : pas de corbeille (relecture 4, défaut 22).
                <span
                  className="inline-flex size-9 items-center justify-center text-muted-foreground"
                  title="Palier de base : il ne se supprime pas"
                >
                  <LockIcon className="size-4" aria-hidden="true" />
                  <span className="sr-only">Palier de base, ne se supprime pas</span>
                </span>
              ) : (
              <ConfirmAction
                name="delete"
                value={String(k.id)}
                className="inline-flex size-9 min-h-0 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground shadow-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
                aria-label={`Supprimer ${k.name}`}
                formNoValidate
                disabled={busy}
                tone="danger"
                title={`Supprimer le palier ${k.name} ?`}
                description={classDeleteSummary(k, architects)}
                confirmLabel="Supprimer"
              >
                <Trash2Icon className="size-4" aria-hidden="true" />
              </ConfirmAction>
              )}
            </div>
          ))}
          <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_2.25rem] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_2.25rem] items-center gap-2">
            <Input
              name="name-new"
              maxLength={60}
              placeholder={classes.length ? "Nouveau palier" : "Ex. Lin"}
              aria-label="Nom du nouveau palier"
              className="col-span-3 sm:col-span-1"
            />
            <UnitInput unit="%" tidy={tidyPercent} name="discount-new" inputMode="decimal" placeholder="ex. 5" aria-label="Remise du nouveau palier, en pour cent" />
            <UnitInput unit="€" tidy={tidyEuros} name="threshold-new" inputMode="numeric" placeholder="ex. 0" aria-label="Montant du nouveau palier, en euros HTVA sur 12 mois" />
            <span />
          </div>
        </div>
        {f.data?.error && (
          <p role="alert" className="text-sm text-destructive">
            {f.data.error}
          </p>
        )}
        {/* Même pied que les autres fenêtres : filet, actions à droite (relecture 6, défaut 18). */}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <ConfirmAction
            className="inline-flex h-9 min-h-0 items-center justify-center rounded-md border-0 bg-primary px-4 py-0 shadow-none text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            disabled={busy}
            title="Enregistrer les paliers ?"
            description="Les remises des architectes concernés changent tout de suite, sur leurs prochains devis."
            confirmLabel="Enregistrer"
          >
            Enregistrer
          </ConfirmAction>
        </div>
      </f.Form>
    </Modal>
  );
}
