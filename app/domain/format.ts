export function dashed(name: string): string {
  const out = name
    .replace(/\s+\/\s+/g, " - ")
    .replace(/\s+-\s+Default Title\s*$/i, "");
  return out.trim() || name;
}

export const money = (c: number) =>
  new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" }).format(
    c / 100,
  );
