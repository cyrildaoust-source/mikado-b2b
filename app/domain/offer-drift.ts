import { expandLine, grossUnit, lineTax, lineTotal, type Line, type QuoteState } from "./quote";

function visibleLine(group: string, l: Line) {
  const area = l.areaPricing;

  return [group, l.name, l.sku, l.variantId, l.qty, l.price, l.discount, lineTotal(l), lineTax(l),
    area?.show ? [area.hundredths, area.unit, area.unitCents, grossUnit(l) !== null]
      : area?.show === false ? null : area?.hundredths,
    l.manualDelivery, l.manualRef, l.manualPhoto || l.manualColor, !l.variantId && l.detail];
}

export function offerFingerprint(s: QuoteState) {
  const lines = [
    ...s.groups.flatMap((g) =>
      g.items.flatMap((i) =>
        expandLine(i).map((l) => visibleLine(g.id, l)),
      ),
    ),
    ...s.extras.map((l) => visibleLine("extra", l)),
  ];
  return JSON.stringify(lines);
}

export const offerChanged = (sent: QuoteState, draft: QuoteState) =>
  offerFingerprint(sent) !== offerFingerprint(draft);

export function liveOlderLink(input: {
  status: string;
  version: number;
  ready: boolean;
  share: { replaced: boolean; expired: boolean; version: number } | null;
}) {
  const { status, version, ready, share } = input;
  return (
    status === "draft" &&
    !ready &&
    !!share &&
    !share.replaced &&
    !share.expired &&
    share.version !== version
  );
}
