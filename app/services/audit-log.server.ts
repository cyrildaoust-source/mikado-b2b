import db from "../db.server";

type Tx = Pick<typeof db, "auditLog">;

type ClientDataKey =
  | "name"
  | "firstName"
  | "lastName"
  | "customer"
  | "client"
  | "email"
  | "phone"
  | "address"
  | "street"
  | "city"
  | "zip"
  | "amount"
  | "total"
  | "price"
  | "iban";

type NoFreeText<D> = { [K in keyof D]: string extends D[K] ? never : D[K] };

export type AuditDetail = Record<string, number | boolean | null | string> &
  Partial<Record<ClientDataKey, never>>;

export async function audit<D extends AuditDetail>(
  entry: {
    kind: string;
    shop?: string | null;
    actor?: string | null;
    ref?: string | number | null;
    detail?: D & NoFreeText<D>;
  },
  tx: Tx = db,
) {
  const data = {
    kind: entry.kind,
    shop: entry.shop ?? null,
    actor: entry.actor ?? null,
    ref: entry.ref == null ? null : String(entry.ref),
    detail: JSON.stringify(entry.detail ?? {}),
  };
  if (tx !== db) return tx.auditLog.create({ data });
  try {
    return await db.auditLog.create({ data });
  } catch (e) {
    console.error("journal d'audit indisponible", entry.kind, e instanceof Error ? e.name : "");
    return null;
  }
}
