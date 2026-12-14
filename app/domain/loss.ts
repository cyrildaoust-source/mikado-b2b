export const LOSS_REASONS = [
  { key: "price", label: "Le client a trouvé moins cher ailleurs" },
  { key: "client_bought", label: "Le client a acheté lui-même, en magasin ou en ligne" },
  { key: "billing", label: "Facturer moi-même ne convenait pas (TVA, acompte, garantie)" },
  { key: "delay", label: "Délai trop long ou pas de date de livraison" },
  { key: "brand", label: "Marque ou produit absent du catalogue" },
  { key: "project", label: "Projet abandonné ou reporté" },
  { key: "other", label: "Autre raison" },
] as const;

export type LossReason = (typeof LOSS_REASONS)[number]["key"];

export const LOSS_NOTE_MAX = 300;

const KEYS = new Set<string>(LOSS_REASONS.map((r) => r.key));

export const isLossReason = (v: unknown): v is LossReason =>
  typeof v === "string" && KEYS.has(v);

export const lossLabel = (key: string | null | undefined) =>
  LOSS_REASONS.find((r) => r.key === key)?.label ?? "";

export function readLoss(form: { get(name: string): unknown }): {
  reason: LossReason | null;
  note: string;
} {
  const raw = form.get("lossReason");
  const reason = isLossReason(raw) ? raw : null;
  const note = reason
    ? String(form.get("lossNote") ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, LOSS_NOTE_MAX)
    : "";
  return { reason, note };
}

export const canDeclareLoss = (status: string) => status === "draft";

export type LossRow = { reason: string | null; at: Date | null };

export function lossCounts(rows: LossRow[], since?: Date) {
  const kept = rows.filter(
    (r) => isLossReason(r.reason) && (!since || (r.at && r.at >= since)),
  );
  const total = kept.length;
  return {
    total,
    reasons: LOSS_REASONS.map((r) => {
      const count = kept.filter((k) => k.reason === r.key).length;
      return {
        key: r.key,
        label: r.label,
        count,
        share: total ? count / total : 0,
      };
    }),
  };
}
