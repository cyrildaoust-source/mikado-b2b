import { expandLine, lineTax, lineTotal, type QuoteState } from "./quote";

export function offerFingerprint(s: QuoteState) {
  const lines = [
    ...s.groups.flatMap((g) =>
      g.items.flatMap((i) =>
        expandLine(i).map((l) => [g.id, l.name, l.sku, l.variantId, l.qty, l.price, l.discount, lineTotal(l), lineTax(l), l.areaPricing?.hundredths]),
      ),
    ),
    ...s.extras.map((l) => ["extra", l.name, l.sku, l.variantId, l.qty, l.price, l.discount, lineTotal(l), lineTax(l), l.areaPricing?.hundredths]),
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
