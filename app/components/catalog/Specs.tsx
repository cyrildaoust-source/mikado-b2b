import type { SpecGroup } from "../../domain/specs";
import { useT } from "../../i18n/react";

/**
 * Caractéristiques d'une fiche (Cyril, 04/12/2026 : « mettre les
 * caractéristiques autrement ») : les dimensions en chiffres lisibles
 * d'un coup d'œil, les autres groupes en cartes, les documents en
 * boutons. Sous la photo et la fiche, sur toute la largeur.
 */
export function SpecsBlock({ groups }: { groups: SpecGroup[] }) {
  const { t } = useT();
  const dims = groups.find((g) => /^dimension/i.test(g.title));
  const docs = groups.find(
    (g) => g.specs.length > 0 && g.specs.every((s) => s.url),
  );
  const rest = groups.filter((g) => g !== dims && g !== docs);
  return (
    <section className="product-specs" aria-label={t("Caractéristiques")}>
      <h2>{t("Caractéristiques")}</h2>
      {dims && (
        <div className="spec-dims">
          <h3>{dims.title}</h3>
          <dl>
            {dims.specs.map((s) => (
              <div key={`${s.label}-${s.value}`}>
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {rest.length > 0 && (
        <div className="spec-cards">
          {rest.map((g) => (
            <div key={g.title} className="spec-group">
              <h3>{g.title}</h3>
              <dl>
                {g.specs.map((s) => (
                  <div key={`${s.label}-${s.value}`}>
                    <dt>{s.label}</dt>
                    <dd>
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noreferrer noopener">
                          {s.value}
                        </a>
                      ) : (
                        s.value
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
      {docs && (
        <div className="spec-docs">
          <h3>{docs.title}</h3>
          <div>
            {docs.specs.map((s) => (
              <a
                key={`${s.label}-${s.url}`}
                className="button"
                href={s.url}
                target="_blank"
                rel="noreferrer noopener"
              >
                {s.label}
                <span aria-hidden="true"> ↗</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
