import { categoryOf, type PriceCategories } from "../../domain/price-categories";

/** Tableau catégorie de prix → tissus, sous le choix de la finition. La ligne
 * de la finition choisie est mise en avant. */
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
              {/* « Re-wool » ne se coupe pas au trait d'union. */}
              <td>{r.materials.map((m) => m.replace(/-/g, "\u2011")).join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
