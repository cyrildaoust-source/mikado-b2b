import db from "../db.server";
import { officeMemberIds } from "./office.server";
import { quoteSchema } from "../domain/quote";
import { applyChoices } from "../domain/proposal";
import { proBilling } from "../domain/pro";
import {
  GUARANTEE_DAYS,
  WINDOW_DAYS,
  loyaltyStatus,
  sortClasses,
  type Accepted,
  type ArchitectClass,
} from "../domain/dashboard";

const HISTORY = (WINDOW_DAYS + GUARANTEE_DAYS) * 86400000;

export async function listClasses(): Promise<ArchitectClass[]> {
  const rows = await db.architectClass.findMany({
    select: { id: true, name: true, discountPercent: true, thresholdCentsExclVat: true },
  });
  return sortClasses(rows);
}

export function billedMerchandise(
  decision: {
    billing: string | null;
    choices: string;
    revision: { state: string };
  } | null,
  state: string,
) {
  if (decision?.billing) {
    const b = JSON.parse(decision.billing) as {
      kind?: string;
      merchandisePro?: unknown;
    };
    if (b.kind === "architect" && typeof b.merchandisePro === "number")
      return b.merchandisePro;
  }
  const base = quoteSchema.parse(
    JSON.parse(decision ? decision.revision.state : state),
  );
  const chosen = decision
    ? applyChoices(base, JSON.parse(decision.choices))
    : base;
  return proBilling(chosen, 0).merchandisePro;
}

export async function acceptedHistory(
  shop: string,
  owner: number | number[] | null = null,
  now = new Date(),
  unowned = false,
) {
  const since = new Date(now.getTime() - HISTORY);
  const rows = await db.quote.findMany({
    where: {
      shop,
      ...(unowned
        ? {}
        : {
            ownerId:
              owner === null
                ? { not: null }
                : Array.isArray(owner)
                  ? { in: owner }
                  : owner,
          }),
      OR: [
        {
          conversion: {
            status: "complete",
            OR: [
              { acceptedAt: { gte: since } },
              { acceptedAt: null, updatedAt: { gte: since } },
            ],
          },
        },
        {
          decisions: {
            some: { status: "invoiced", invoicedAt: { gte: since } },
          },
        },
      ],
    },
    select: {
      ownerId: true,
      state: true,
      conversion: {
        select: { status: true, acceptedAt: true, updatedAt: true },
      },
      decisions: {
        where: { status: { in: ["signed", "invoiced"] } },
        orderBy: { acceptedAt: "desc" },
        take: 1,
        select: {
          billing: true,
          choices: true,
          invoicedAt: true,
          creditedMerchandise: true,
          creditedAt: true,
          revision: { select: { state: true } },
        },
      },
    },
  });
  const history = new Map<number, Accepted[]>();
  for (const r of rows) {
    const key = r.ownerId ?? (unowned ? 0 : null);
    const d = r.decisions[0] ?? null;
    const at =
      r.conversion?.status === "complete"
        ? r.conversion.acceptedAt || r.conversion.updatedAt
        : (d?.invoicedAt ?? null);
    if (key === null || !at || at < since) continue;
    try {
      const amount = billedMerchandise(d, r.state);
      const items: Accepted[] = [{ at, amount }];
      const credited = Math.min(d?.creditedMerchandise ?? 0, amount);
      if (credited > 0)
        items.push({ at: d?.creditedAt ?? at, amount: -credited });
      history.set(key, [...(history.get(key) || []), ...items]);
    } catch {
    }
  }
  return history;
}

export async function architectStatus(
  shop: string,
  userId: number,
  now = new Date(),
) {
  const [classes, user] = await Promise.all([
    listClasses(),
    db.user.findUnique({
      where: { id: userId },
      select: { house: true },
    }),
  ]);
  if (!classes.length || user?.house) return null;
  const members = await officeMemberIds(userId);
  const office = await db.user.findUnique({
    where: { id: members[0] },
    select: { classId: true, createdAt: true },
  });
  const history = await acceptedHistory(shop, members, now);
  const accepted = members.flatMap((id) => history.get(id) || []);
  return loyaltyStatus(
    classes,
    office?.classId ?? null,
    accepted,
    office?.createdAt ?? null,
    now,
  );
}

export function byOffice<T>(
  history: Map<number, T[]>,
  offices: Map<number, number>,
  ids: number[],
) {
  const owner = (id: number) => offices.get(id) ?? id;
  const sums = new Map<number, T[]>();
  for (const [id, rows] of history)
    sums.set(owner(id), [...(sums.get(owner(id)) || []), ...rows]);
  return new Map(ids.map((id) => [id, sums.get(owner(id)) || []]));
}
