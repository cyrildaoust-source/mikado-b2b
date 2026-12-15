export function tidy(title: string): string {
  return title
    .replace(/(\d) (?=(?:cm|mm|m|kg|g|l|L|W|V|%)(?![\p{L}\d]))/gu, "$1 ")
    .replace(/ × /g, " × ")
    .replace(/Ø (?=\d)/g, "Ø ");
}
