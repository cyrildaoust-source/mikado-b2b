export function liste(items: readonly string[]): string {
  return new Intl.ListFormat("fr", { style: "long", type: "conjunction" }).format(items);
}
