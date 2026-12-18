import { findDimensions } from "./dimensions";
export { findDimensions } from "./dimensions";
import { proPrice, publicUnitPrice, isCataloguePrice } from "./pro";
import { expandLine, extraKind, lineTotal, quoteSections, type QuoteState } from "./quote";

export type SheetMode = "chantier" | "interne";

export type SheetRow = {
  piece: string;
  type: "Produit" | "Élément de lot" | "Option" | "Prestation";
  produit: string;
  finition: string;
  marque: string;
  reference: string;
  quantite: number;
  dimensions: string;
  prixClient?: number;
  coutPro?: number | null;
};

export function splitFinish(name: string) {
  const i = name.indexOf(" - ");
  return i < 0 ? { produit: name, finition: "" } : { produit: name.slice(0, i), finition: name.slice(i + 3) };
}

type AnyLine = QuoteState["groups"][number]["items"][number];

function row(
  piece: string,
  type: SheetRow["type"],
  l: AnyLine | Omit<AnyLine, "parts">,
  mode: SheetMode,
  discount: number | null,
): SheetRow {
  const r: SheetRow = {
    piece,
    type,
    ...splitFinish(l.name),
    marque: l.vendor ?? "",
    reference: l.sku || l.manualRef || "",
    quantite: l.qty,
    dimensions: findDimensions(l.name, l.detail ?? ""),
  };
  if (mode === "interne") {
    if (!l.pendingQuote) r.prixClient = lineTotal(l);
    r.coutPro =
      discount !== null && type !== "Prestation" && isCataloguePrice(l)
        ? proPrice(publicUnitPrice(l) * l.qty, discount)
        : null;
    if (!isCataloguePrice(l) && !l.variantId && l.unitCost !== undefined)
      r.coutPro = l.unitCost * l.qty;
  }
  return r;
}

export function sheetRows(s: QuoteState, mode: SheetMode, discount: number | null): SheetRow[] {
  const rows: SheetRow[] = [];
  for (const section of quoteSections(s)) {
    for (const g of section.groups) {
      const l = g.items.find((i) => i.id === g.selected);
      if (!l) continue;
      if (l.parts?.length) {
        const parts = expandLine(l).map((p) => row(section.title, "Élément de lot", p, mode, discount));
        const lot: SheetRow = { ...row(section.title, "Produit", l, mode, discount), reference: "", dimensions: "" };
        if (mode === "interne") {
          const costs = parts.map((p) => p.coutPro);
          const known = costs.flatMap((c) => (c === null || c === undefined ? [] : [c]));
          lot.coutPro = known.length === costs.length ? known.reduce((a, b) => a + b, 0) : null;
          for (const p of parts) p.prixClient = p.coutPro = undefined;
        }
        rows.push(lot, ...parts);
      } else rows.push(row(section.title, "Produit", l, mode, discount));
      for (const e of s.extras.filter((x) => x.selected && x.parent === g.id && !x.deliveryFee))
        rows.push(row(section.title, "Option", e, mode, discount));
    }
  }

  for (const e of s.extras.filter((x) => x.selected && extraKind(s, x) === "service")) {
    rows.push(row("Prestations", "Prestation", e, mode, discount));
  }

  return rows;
}
