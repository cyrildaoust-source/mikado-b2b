import { redirect, type LoaderFunctionArgs } from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { listStock, vendorProposals } from "../services/sample-stock.server";
import { norm, parseKind, stockCsv, stockKey } from "../domain/sample-stock";

// Liste à remplir d'une marque, en CSV pour Excel (11/12/2026) : toutes les
// couleurs ou finitions du catalogue, « oui » devant celles qui sont en main.

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user || c.user.role !== "admin" || canCreateQuotes(c)) throw redirect("/app");
  const vendor = (new URL(request.url).searchParams.get("marque") || "").slice(0, 150);
  if (!vendor) throw redirect("/app/echantillons/magasin");
  const [proposals, stock] = await Promise.all([vendorProposals(c.admin, vendor), listStock(vendor)]);
  const held = new Map(stock.map((r) => [r.key, r]));
  const shown = new Set(proposals.map((p) => stockKey(p.model, p.finish)));
  const rows = [
    ...proposals.map((p) => {
      const h = held.get(stockKey(p.model, p.finish));
      return { ...p, held: !!h, reference: h?.reference ?? "", note: h?.note ?? "" };
    }),
    ...stock
      .filter((r) => !shown.has(r.key))
      .map((r) => ({ model: r.model, finish: r.finish, group: r.group, kind: parseKind(r.kind), held: true, reference: r.reference, note: r.note })),
  ];
  const name = norm(vendor).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "marque";
  return new Response(stockCsv(vendor, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="echantillons-${name}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
