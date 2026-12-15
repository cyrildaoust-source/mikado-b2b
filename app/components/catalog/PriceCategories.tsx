import { categoryOf, type PriceCategories } from "../../domain/price-categories";

const NON_BREAKING_HYPHEN = "‑";
const noHyphenBreak = (material: string) => material.replace(/-/g, NON_BREAKING_HYPHEN);

export function PriceCategoriesTable({
  categories,
  finish,
}: {
  categories: PriceCategories;
  finish: string;
}) {
  const current = categoryOf(categories, finish);
  return (
    <section className="price-categories" aria-labelledby="price-categories-title">
      <h2 id="price-categories-title">{categories.title}</h2>
      <table>
        <tbody>
          {categories.rows.map((r, i) => (
            <tr key={r.label} aria-current={i === current ? "true" : undefined}>
              <th scope="row">{r.label.replace(/\s+catégorie\s+/i, " cat. ")}</th>
              <td>{r.materials.map(noHyphenBreak).join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
