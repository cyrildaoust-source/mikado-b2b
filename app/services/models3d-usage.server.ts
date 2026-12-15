import db from "../db.server";
import { audit } from "./audit-log.server";
import { summarizeModels3dUsage, type Models3dUsage } from "../domain/models3d-usage";
import type { PconVendor } from "../domain/models3d";

export type { Models3dUsage };

export async function recordPconOpen(input: {
  shop: string;
  actor: string | null;
  vendor: PconVendor;
  product: string;
}) {
  const ref = /^\d{1,20}$/.test(input.product) ? input.product : null;
  await audit({
    kind: "models3d.pcon",
    shop: input.shop,
    actor: input.actor,
    ref,
    detail: { vendor: input.vendor },
  });
}

export async function models3dUsage(shop: string, days: number, now = new Date()): Promise<Models3dUsage> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const [rows, architects] = await Promise.all([
    db.auditLog.findMany({
      where: { kind: { in: ["models3d.pcon", "models3d.request"] }, shop, at: { gte: since } },
      select: { kind: true, actor: true, detail: true },
    }),
    db.user.findMany({ where: { role: "architect" }, select: { id: true } }),
  ]);
  return summarizeModels3dUsage(rows, new Set(architects.map((u) => `user:${u.id}`)));
}
