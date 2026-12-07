import { tidy } from "../domain/typography";
import { useEffect, useState } from "react";
import { Link, redirect, type LoaderFunctionArgs } from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { pageTitle } from "../domain/brand";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice } from "../components/ProPrice";
import { sized } from "../components/catalog/image";
import {
  clearSelection,
  readSelection,
  removePicked,
  sampleRequest,
  type Picked,
} from "../lib/selection";

// Constat 49 : comparer des variantes et demander des échantillons, sans
// créer de devis. La sélection reste dans ce navigateur ; les prix suivent le
// mode d'affichage choisi (public ou pro).

export const meta = () => [{ title: pageTitle("Sélection") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!canCreateQuotes(c)) throw redirect("/app");
  return null;
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" });

export default function Selection() {
  const [items, setItems] = useState<Picked[] | null>(null);
  const [samples, setSamples] = useState<Set<string>>(new Set());
  const [before, setBefore] = useState("");
  const [project, setProject] = useState("");
  useEffect(() => {
    const sync = () => setItems(readSelection());
    sync();
    window.addEventListener("mikado-selection", sync);
    return () => window.removeEventListener("mikado-selection", sync);
  }, []);
  if (items === null) return <main className="workspace" aria-busy="true" />;
  const chosen = items.filter((p) => samples.has(p.variantId));
  return (
    <main className="workspace selection-page">
      <header className="list-header">
        <div>
          <h1>Sélection à comparer</h1>
          <p className="muted">
            Les finitions mises de côté depuis le catalogue, telles qu'elles
            étaient à l'ajout. Gardées dans ce navigateur. Les prix suivent
            l'affichage choisi ici.
          </p>
        </div>
        <PriceViewMenu />
        {items.length > 0 && (
          <div className="selection-actions">
            <button type="button" onClick={() => window.print()}>
              Imprimer
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => clearSelection()}
            >
              Tout retirer
            </button>
          </div>
        )}
      </header>
      {items.length === 0 ? (
        <section className="list-card empty-state">
          <p>
            <strong>Rien à comparer pour l'instant.</strong>
          </p>
          <p className="muted">
            Sur une fiche du <Link to="/app/catalogue">catalogue</Link>,
            choisissez une finition puis « Ajouter à la sélection à comparer ».
          </p>
        </section>
      ) : (
        <>
          <div className="selection-grid" role="list">
            {items.map((p) => (
              <article
                key={p.variantId}
                className="selection-card"
                role="listitem"
              >
                {p.image && (
                  <img src={sized(p.image, 400)} alt="" loading="lazy" />
                )}
                <div className="selection-body">
                  <span className="muted">{p.vendor}</span>
                  <Link
                    to={`/app/catalogue/${p.productId}?variante=${p.variantId.split("/").pop()}`}
                  >
                    <strong>{tidy(p.title)}</strong>
                  </Link>
                  {p.finish && <span>{p.finish}</span>}
                  <dl>
                    <dt>Réf.</dt>
                    <dd>{p.sku || "—"}</dd>
                    <dt>Dimensions</dt>
                    <dd>{p.dimensions ? tidy(p.dimensions) : "non renseignées"}</dd>
                    <dt>Prix</dt>
                    <dd>
                      <CataloguePrice cents={p.price} className="inline" />
                    </dd>
                    <dt>Délai</dt>
                    <dd>{p.lead}</dd>
                  </dl>
                  <small className="muted">Ajouté le {day(p.addedAt)}</small>
                  <div className="selection-row-actions">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={samples.has(p.variantId)}
                        onChange={(e) => {
                          const next = new Set(samples);
                          if (e.target.checked) next.add(p.variantId);
                          else next.delete(p.variantId);
                          setSamples(next);
                        }}
                      />
                      Échantillon
                    </label>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => removePicked(p.variantId)}
                    >
                      Retirer
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <section
            className="list-card selection-samples"
            aria-labelledby="samples-title"
          >
            <h2 id="samples-title">Demander des échantillons</h2>
            <p className="muted">
              Cochez « Échantillon » sur les finitions voulues. La demande part
              par e-mail à Mikado Deco, avec la date de retour souhaitée.
            </p>
            <div className="invoice-form">
              <label>
                Projet
                <input
                  value={project}
                  maxLength={120}
                  onChange={(e) => setProject(e.target.value)}
                />
              </label>
              <label>
                Retour souhaité avant le
                <input
                  type="date"
                  value={before}
                  onChange={(e) => setBefore(e.target.value)}
                />
              </label>
              {chosen.length ? (
                <a
                  className="button"
                  href={sampleRequest(chosen, before, project)}
                >
                  Demander {chosen.length} échantillon
                  {chosen.length > 1 ? "s" : ""}
                </a>
              ) : (
                <span className="muted">Aucune finition cochée.</span>
              )}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
