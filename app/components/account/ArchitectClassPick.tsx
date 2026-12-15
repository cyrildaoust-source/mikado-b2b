/**
 * Statuts et remises (Accès) : confirmations de l'audit, constat 2. Le statut
 * minimum d'un architecte ne part plus au changement de la liste : un bouton,
 * puis une fenêtre qui dit la remise avant et après.
 */
import { useState } from "react";
import { Form } from "react-router";
import { ConfirmAction } from "../ui/ConfirmAction";
import { percent } from "../../domain/dashboard";
import { money } from "../../domain/format";
import { NativeSelect } from "~/components/ui/native-select";

type Klass = { id: number; name: string; discount: number; threshold: number };
type Architect = {
  id: number;
  name: string;
  classId: number | null;
  current: { id: number; name: string; discount: number } | null;
};

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/** Nombre décimal saisi à la belge (« 12,5 »). */
const decimal = (v: FormDataEntryValue | null) =>
  Number(
    String(v ?? "")
      .replace(/\s/g, "")
      .replace(",", "."),
  );

/** « 12 architectes passent de 12 % à 14 %. » pour la modification d'un palier. */
export function classUpdateSummary(
  k: Klass,
  architects: Architect[],
  form: FormData,
): string {
  const discount = decimal(form.get("discount"));
  const threshold = Math.round(decimal(form.get("threshold") || "0") * 100);
  const at = architects.filter((a) => a.current?.id === k.id).length;
  const lines: string[] = [];
  if (Number.isFinite(discount) && discount !== k.discount)
    lines.push(
      at
        ? `${at} ${plural(at, "architecte passe", "architectes passent")} de ${percent(k.discount)} à ${percent(discount)}.`
        : `Remise : ${percent(k.discount)} → ${percent(discount)}. Aucun architecte n'a ce palier aujourd'hui.`,
    );
  if (Number.isFinite(threshold) && threshold !== k.threshold)
    lines.push(
      `Palier : ${money(k.threshold)} → ${money(threshold)} HTVA sur 12 mois. Les statuts se recalculent.`,
    );
  if (!lines.length) lines.push("Aucune remise ne change.");
  return lines.join(" ");
}

export function classDeleteSummary(k: Klass, architects: Architect[]): string {
  const chosen = architects.filter((a) => a.classId === k.id).length;
  const at = architects.filter((a) => a.current?.id === k.id).length;
  if (!chosen && !at) return "Aucun architecte n'a ce palier.";
  return `${at} ${plural(at, "architecte a", "architectes ont")} ce palier aujourd'hui. Ils suivront leur chiffre.`;
}

export function ArchitectClassPick({
  user,
  classes,
}: {
  user: Architect;
  classes: Klass[];
}) {
  const saved = user.classId == null ? "" : String(user.classId);
  const [picked, setPicked] = useState(saved);
  const next = classes.find((k) => String(k.id) === picked) ?? null;
  return (
    <Form method="post" action="/app/utilisateurs" className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={user.id} />
      <input type="hidden" name="intent" value="user-class" />
      <NativeSelect
        name="classId"
        value={picked}
        aria-label={`Palier minimum de ${user.name}`}
        onChange={(e) => setPicked(e.currentTarget.value)}
      >
        <option value="">Selon son chiffre</option>
        {classes.map((k) => (
          <option key={k.id} value={k.id}>
            {k.name} au minimum
          </option>
        ))}
      </NativeSelect>
      {picked !== saved && (
        <ConfirmAction
          className="primary"
          title={`Changer le palier de ${user.name} ?`}
          description={
            next
              ? `${user.name} passe à ${next.name} au minimum (${percent(next.discount)}). Remise actuelle : ${user.current ? percent(user.current.discount) : "aucune"}. La remise affichée et facturée suit.`
              : `${user.name} suit son chiffre. Remise actuelle : ${user.current ? percent(user.current.discount) : "aucune"}.`
          }
          confirmLabel="Changer le palier"
        >
          Enregistrer
        </ConfirmAction>
      )}
    </Form>
  );
}
