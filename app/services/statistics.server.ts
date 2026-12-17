import db from "../db.server";
import { visitMs } from "../domain/activity";
import { readBilling } from "../domain/billing";
import { expandLine } from "../domain/lot";
import { goods } from "../domain/orders";
import { applyChoices, choosableOptions, readChoices } from "../domain/proposal";
import { readState, type Line } from "../domain/quote";
import { DAY } from "../domain/trend";

const owner = { id: true, name: true, house: true, role: true } as const;
type Owner = { id: number; name: string; house: boolean; role: string };

function row(id: string, name: string, detail = "", image = "") {
  return { id, name, detail, image, quotes: 0, orders: 0, units: 0, visits: 0, time: 0, net: 0 };
}
type Row = ReturnType<typeof row>;
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export async function statistics(shop: string, days: number, now = new Date()) {
  const since = new Date(now.getTime() - days * DAY);
  const period = { gte: since, lte: now };
  const people = new Map<number, Row>();
  const products = new Map<string, Row>();
  const brands = new Map<string, Row>();
  const totals = { quotes: 0, orders: 0, units: 0, net: 0, invoiced: 0, active: 0, skipped: 0 };
  function person(u: Owner | null) {
    if (!u || u.house || u.role !== "architect") return;
    if (!people.has(u.id)) people.set(u.id, row(String(u.id), u.name));
    return people.get(u.id);
  }

  // Compter chaque référence et chaque marque une fois par dossier, même dans plusieurs pièces.
  function count(lines: Line[], metric: "quotes" | "orders") {
    const seen = new Set<Row>();
    for (const l of lines) {
      if (l.deliveryFee) continue;
      const vendor = l.vendor?.trim() || "";
      const brand = normalize(vendor);
      const key = l.variantId || JSON.stringify([brand, l.sku ? "sku" : "name", normalize(l.sku || l.name)]);
      const item = products.get(key) ?? row(key, l.name, [vendor, l.sku].filter(Boolean).join(" · "));
      if (!item.image && l.image.startsWith("https://cdn.shopify.com/")) item.image = l.image;
      products.set(key, item);
      const maker = brands.get(brand) ?? row(brand, vendor);
      brands.set(brand, maker);
      if (metric === "orders") totals.units += l.qty;
      for (const r of [item, maker]) {
        if (!seen.has(r)) r[metric]++;
        seen.add(r);
        if (metric === "orders") r.units += l.qty;
      }
    }
  }

  // Lire les états par lots, sans garder les fiches client ou les révisions en mémoire.
  const take = 50;
  let after = 0;
  for (;;) {
    const quotes = await db.quote.findMany({
      where: { shop, status: { not: "deleted" }, updatedAt: period, id: { gt: after } },
      select: { id: true, state: true, owner: { select: owner } }, orderBy: { id: "asc" }, take,
    });
    for (const q of quotes) {
      after = q.id;
      const s = readState(q.state);
      if (!s) { totals.skipped++; continue; }
      totals.quotes++;
      const p = person(q.owner);
      if (p) p.quotes++;
      count([...s.groups.flatMap((g) => g.items.flatMap((l) => expandLine(l))), ...choosableOptions(s)], "quotes");
    }
    if (quotes.length < take) break;
  }

  after = 0;
  for (;;) {
    const decisions = await db.quoteDecision.findMany({
      where: {
        id: { gt: after }, quote: { shop }, status: { in: ["signed", "invoiced"] },
        OR: [{ architectSignedAt: period }, { architectSignedAt: null, acceptedAt: period }],
      },
      select: {
        id: true, status: true, choices: true, net: true, billing: true,
        revision: { select: { state: true } }, quote: { select: { owner: { select: owner } } },
      },
      orderBy: { id: "asc" }, take,
    });
    for (const d of decisions) {
      after = d.id;
      const billing = readBilling(d.billing);
      const net = billing && Number.isFinite(billing.net) ? billing.net : d.net;
      totals.orders++;
      totals.net += net;
      if (d.status === "invoiced") totals.invoiced++;
      const p = person(d.quote.owner);
      if (p) { p.orders++; p.net += net; }
      const s = readState(d.revision.state);
      if (!s) { totals.skipped++; continue; }
      try {
        count(goods(applyChoices(s, readChoices(d.choices))), "orders");
      } catch {
        // Ne pas substituer la sélection par défaut à un accord illisible.
        totals.skipped++;
      }
    }
    if (decisions.length < take) break;
  }

  const visits = await db.proVisit.findMany({
    where: { user: { role: "architect", house: false }, lastSeenAt: { gte: since }, startedAt: { lte: now } },
    select: { user: { select: owner }, startedAt: true, lastSeenAt: true },
  });
  for (const v of visits) {
    const p = person(v.user);
    if (!p) continue;
    if (!p.visits) totals.active++;
    p.visits++;
    p.time += visitMs(v, since, now);
  }
  return {
    days, since, now, totals, products: [...products.values()],
    brands: [...brands.values()], architects: [...people.values()],
  };
}
