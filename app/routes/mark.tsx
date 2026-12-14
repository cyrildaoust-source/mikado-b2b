import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import markCss from "../styles/mark.css?url";
import { context, requireAdmin } from "../services/context.server";
import { enregistrer, surcharges } from "../services/regles.server";
import { audit } from "../services/audit-log.server";
import { pageTitle } from "../domain/brand";
import {
  BOUTONS,
  COMMUNS,
  ETATS,
  GROUPES,
  JETONS,
  PROPRIETES,
  SEUIL,
  TRANSPARENT,
  cleBouton,
  cleJeton,
  constats,
  contraste,
  couleurs,
  declarationsBoutons,
  exporter,
  valeurBouton,
  varBouton,
  type Bouton,
  type Constat,
  type Surcharges,
} from "../domain/regles";

/**
 * Règles du design (Cyril, 14/12/2026) : la page où se lisent et se fixent
 * les couleurs, les boutons et leurs états. Réservée au compte Mikado Deco.
 * Ce qui s'enregistre ici s'applique à tout l'outil (root.tsx) ; l'export
 * reporte les valeurs dans app/design/ pour que le code et les contrôles des
 * PR les suivent.
 */
export const meta = () => [{ title: pageTitle("Règles du design") }];
export const links = () => [{ rel: "stylesheet", href: markCss }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  let enregistrees: Surcharges = {};
  try {
    enregistrees = await surcharges();
  } catch {
    // Table pas encore créée : la page montre les valeurs du code.
  }
  return { enregistrees };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await request.formData();
  let brutes: Surcharges;
  try {
    const v = JSON.parse(String(form.get("regles") ?? "{}"));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    brutes = Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, String(x)]),
    );
  } catch {
    return {
      ok: false,
      refus: [{ cle: "", message: "Envoi illisible : recharge la page." }],
    };
  }
  const refus = await enregistrer(brutes, c.user?.email ?? c.actor);
  if (refus.length) return { ok: false, refus };
  await audit({
    kind: "design.regles",
    actor: c.user?.email ?? c.actor,
    detail: { regles: Object.keys(brutes).length },
  });
  return { ok: true, refus: [] as Constat[] };
}

const virgule = (n: number) => String(n).replace(".", ",");

export default function Mark() {
  const { enregistrees } = useLoaderData<typeof loader>();
  const resultat = useActionData<typeof action>();
  const nav = useNavigation();
  const [s, setS] = useState<Surcharges>(enregistrees);
  // Après un enregistrement, la page repart des valeurs en base.
  useEffect(() => setS(enregistrees), [enregistrees]);

  const c = useMemo(() => couleurs(s), [s]);
  const refus = useMemo(() => constats(s), [s]);
  const modifie = JSON.stringify(s) !== JSON.stringify(enregistrees);
  const nombre = Object.keys(s).filter((k) => {
    if (k.startsWith("jeton:"))
      return JETONS.find((j) => cleJeton(j.cle) === k)?.valeur !== s[k];
    return true;
  }).length;

  // Aperçu en direct : la page entière prend les valeurs en cours.
  const style = useMemo(() => {
    const v: Record<string, string> = {};
    for (const j of JETONS) v[j.variable] = c.get(j.cle)!;
    for (const [k, x] of declarationsBoutons(s)) v[k] = x;
    return v as CSSProperties;
  }, [c, s]);

  const poser = (cle: string, valeur: string | null) =>
    setS((prev) => {
      const next = { ...prev };
      if (valeur === null) delete next[cle];
      else next[cle] = valeur;
      return next;
    });

  return (
    <div className="mark" style={style}>
      <header className="mark-tete">
        <Link to="/app" className="mark-retour">
          ← Retour à l'outil
        </Link>
        <h1>Règles du design</h1>
        <p className="mark-chapeau">
          Une seule règle par couleur et par bouton. Ce que tu changes ici
          s'aperçoit tout de suite sur cette page, s'applique à tout l'outil à
          l'enregistrement, et s'exporte vers le code (app/design/).
        </p>
      </header>

      <nav className="mark-sommaire" aria-label="Sections">
        <a href="#couleurs">Couleurs</a>
        <a href="#boutons">Boutons</a>
        <a href="#formes">Formes</a>
        <a href="#composants">Composants</a>
        <a href="#export">Exporter vers le code</a>
      </nav>

      <main className="mark-corps">
        <section id="couleurs" className="mark-section">
          <h2>Couleurs</h2>
          <p className="mark-note">
            Deux couleurs, deux rôles : le bleu Mikado dit ce qu'on peut faire,
            l'encre dit où l'on est.
          </p>
          {GROUPES.map((g) => (
            <div key={g} className="mark-groupe">
              <h3>{g}</h3>
              <div className="mark-jetons">
                {JETONS.filter((j) => j.groupe === g).map((j) => {
                  const v = c.get(j.cle)!;
                  const change = v !== j.valeur;
                  return (
                    <div
                      key={j.cle}
                      className="mark-jeton"
                      data-change={change || undefined}
                    >
                      <span
                        className="mark-pastille"
                        style={{ background: `var(${j.variable})` }}
                        aria-hidden
                      />
                      <div className="mark-jeton-texte">
                        <strong>{j.cle}</strong>
                        <code>{j.variable}</code>
                        <span className="mark-role">{j.role}</span>
                      </div>
                      <div className="mark-jeton-valeur">
                        <input
                          type="color"
                          aria-label={`Couleur ${j.cle}`}
                          value={
                            /^#[0-9a-f]{6}$/i.test(v)
                              ? v.toLowerCase()
                              : j.valeur
                          }
                          onChange={(e) =>
                            poser(cleJeton(j.cle), e.target.value)
                          }
                        />
                        <input
                          className="mark-hex"
                          aria-label={`Valeur ${j.cle}`}
                          value={s[cleJeton(j.cle)] ?? j.valeur}
                          spellCheck={false}
                          onChange={(e) =>
                            poser(cleJeton(j.cle), e.target.value)
                          }
                        />
                        {change && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => poser(cleJeton(j.cle), null)}
                          >
                            Revenir à {j.valeur}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        <section id="boutons" className="mark-section">
          <h2>Boutons</h2>
          <p className="mark-note">
            Chaque case choisit un jeton de couleur, jamais une valeur libre. Le
            texte doit rester lisible sur son fond ({virgule(SEUIL)} pour 1 au
            moins) : sinon l'enregistrement est refusé.
          </p>
          {BOUTONS.map((b) => (
            <RegleBouton key={b.cle} b={b} s={s} c={c} poser={poser} />
          ))}
          <div className="mark-communs">
            <div>
              <h3>{COMMUNS.focus.nom}</h3>
              <p>{COMMUNS.focus.usage}</p>
              <button type="button" className="primary mark-focus">
                Au clavier
              </button>
            </div>
            <div>
              <h3>{COMMUNS.desactive.nom}</h3>
              <p>{COMMUNS.desactive.usage}</p>
              <div className="mark-rangee">
                <button type="button" className="primary" disabled>
                  Principal
                </button>
                <button type="button" disabled>
                  Secondaire
                </button>
              </div>
            </div>
          </div>
        </section>

        <section id="formes" className="mark-section">
          <h2>Formes</h2>
          <p className="mark-note">
            Valeurs lues dans l'outil, telles qu'elles s'affichent maintenant.
          </p>
          <div className="mark-formes">
            <Forme
              nom="Commande"
              variable="--control"
              regle="Hauteur d'un bouton, d'un champ (44 px au doigt)."
              mode="hauteur"
            />
            <Forme
              nom="Commande compacte"
              variable="--compact"
              regle="Bouton dans une ligne ou un en-tête de carte."
              mode="hauteur"
            />
            <Forme
              nom="Pilule"
              variable="--pill"
              regle="Tout ce qui se clique : boutons, onglets, filtres."
              mode="rayon"
            />
            <Forme
              nom="Champ"
              variable="--radius-field"
              regle="Champs de saisie."
              mode="rayon"
            />
            <Forme
              nom="Carte"
              variable="--radius-card"
              regle="Cartes et panneaux."
              mode="rayon"
            />
          </div>
        </section>

        <section id="composants" className="mark-section">
          <h2>Composants</h2>
          <div className="mark-composants">
            <label>
              Champ à remplir
              <input placeholder="Nom du client" />
            </label>
            <label className="check">
              <input type="checkbox" defaultChecked /> Case cochée
            </label>
            <div
              className="mark-onglets"
              role="tablist"
              aria-label="Exemple d'onglets"
            >
              <a href="#composants" aria-current="page">
                Sélectionné
              </a>
              <a href="#composants">Autre onglet</a>
            </div>
            <p>
              Un <a href="#composants">lien dans le texte</a> prend la couleur
              de l'encre.
            </p>
          </div>
        </section>

        <section id="export" className="mark-section">
          <h2>Exporter vers le code</h2>
          <p className="mark-note">
            Pour que le code et les contrôles des PR suivent tes réglages :
            recopier ces deux fichiers dans app/design/, puis lancer{" "}
            <code>npm run regles:css</code>. Une fois fusionné, « Revenir aux
            valeurs du code » efface la surcharge sans rien changer à l'écran.
          </p>
          <Export s={s} />
        </section>
      </main>

      <Form method="post" className="mark-barre" aria-live="polite">
        <input type="hidden" name="regles" value={JSON.stringify(s)} />
        <span className="mark-etat">
          {refus.length ? (
            <span className="mark-refus">{refus[0].message}</span>
          ) : resultat && !resultat.ok ? (
            <span className="mark-refus">{resultat.refus[0]?.message}</span>
          ) : modifie ? (
            "Changements pas encore enregistrés : ils ne se voient que sur cette page."
          ) : resultat?.ok ? (
            "Enregistré : l'outil suit ces règles."
          ) : nombre ? (
            `${nombre} règle${nombre > 1 ? "s" : ""} diffère${nombre > 1 ? "nt" : ""} du code.`
          ) : (
            "Toutes les règles suivent le code."
          )}
        </span>
        {Object.keys(s).length > 0 && (
          <button type="button" className="tertiary" onClick={() => setS({})}>
            Revenir aux valeurs du code
          </button>
        )}
        {modifie && (
          <button type="button" onClick={() => setS(enregistrees)}>
            Annuler
          </button>
        )}
        <button
          className="primary"
          disabled={!modifie || refus.length > 0 || nav.state !== "idle"}
        >
          {nav.state === "submitting"
            ? "Enregistrement…"
            : "Enregistrer pour tout l'outil"}
        </button>
      </Form>
    </div>
  );
}

function RegleBouton({
  b,
  s,
  c,
  poser,
}: {
  b: Bouton;
  s: Surcharges;
  c: Map<string, string>;
  poser: (cle: string, v: string | null) => void;
}) {
  const options = [TRANSPARENT, ...JETONS.map((j) => j.cle)];
  return (
    <article className="mark-bouton">
      <header>
        <h3>{b.nom}</h3>
        <code>{b.classe ? `<button class="${b.classe}">` : "<button>"}</code>
        <p>{b.usage}</p>
        {b.note && <p className="mark-note">{b.note}</p>}
      </header>
      <div className="mark-etats">
        {ETATS.map((e) => {
          const texte = c.get(valeurBouton(b, e.cle, "texte", s));
          const f = valeurBouton(b, e.cle, "fond", s);
          const fond = c.get(f === TRANSPARENT ? "surface" : f);
          const r = texte && fond ? contraste(texte, fond) : 0;
          const enLigne = b.cle === "en-ligne";
          const apercu: CSSProperties = {
            background: `var(${varBouton(b.cle, e.cle, "fond")})`,
            color: `var(${varBouton(b.cle, e.cle, "texte")})`,
            ...(enLigne
              ? {
                  textDecorationColor: `var(${varBouton(b.cle, e.cle, "filet")})`,
                }
              : { borderColor: `var(${varBouton(b.cle, e.cle, "filet")})` }),
          };
          return (
            <div key={e.cle} className="mark-etat-case">
              <span className="mark-etat-nom">{e.nom}</span>
              <div className="mark-apercu">
                <button
                  type="button"
                  className={b.classe || undefined}
                  style={apercu}
                  tabIndex={-1}
                >
                  {b.nom}
                </button>
              </div>
              {PROPRIETES.map((p) => {
                const cle = cleBouton(b.cle, e.cle, p.cle);
                const v = valeurBouton(b, e.cle, p.cle, s);
                return (
                  <label key={p.cle} className="mark-prop">
                    <span>
                      {enLigne && p.cle === "filet" ? "Soulignement" : p.nom}
                    </span>
                    <select
                      value={v}
                      data-change={s[cle] !== undefined || undefined}
                      onChange={(ev) =>
                        poser(
                          cle,
                          ev.target.value === b.etats[e.cle][p.cle]
                            ? null
                            : ev.target.value,
                        )
                      }
                    >
                      {options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
              <span
                className={
                  r >= SEUIL ? "mark-contraste" : "mark-contraste mark-refus"
                }
              >
                Contraste {r ? virgule(r) : "—"} pour 1
              </span>
            </div>
          );
        })}
        <div className="mark-etat-case">
          <span className="mark-etat-nom">En vrai</span>
          <div className="mark-apercu">
            <button type="button" className={b.classe || undefined}>
              {b.nom}
            </button>
          </div>
          <span className="mark-note">
            Passe la souris, clique : c'est le bouton de l'outil.
          </span>
        </div>
      </div>
    </article>
  );
}

function Forme({
  nom,
  variable,
  regle,
  mode,
}: {
  nom: string;
  variable: string;
  regle: string;
  mode: "hauteur" | "rayon";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [valeur, setValeur] = useState("");
  useEffect(() => {
    if (ref.current)
      setValeur(
        getComputedStyle(ref.current).getPropertyValue(variable).trim(),
      );
  }, [variable]);
  return (
    <div className="mark-forme" ref={ref}>
      <span
        className="mark-forme-dessin"
        aria-hidden
        style={
          mode === "hauteur"
            ? { height: `var(${variable})` }
            : { borderRadius: `var(${variable})` }
        }
      />
      <strong>{nom}</strong>
      <code>
        {variable} {valeur && `· ${valeur}`}
      </code>
      <span className="mark-role">{regle}</span>
    </div>
  );
}

function Export({ s }: { s: Surcharges }) {
  const { jetons, composants } = useMemo(() => exporter(s), [s]);
  const [copie, setCopie] = useState("");
  const fichiers = [
    ["app/design/jetons.json", JSON.stringify(jetons, null, 2) + "\n"],
    ["app/design/composants.json", JSON.stringify(composants, null, 2) + "\n"],
  ] as const;
  return (
    <div className="mark-export">
      {fichiers.map(([nom, texte]) => (
        <details key={nom}>
          <summary>
            {nom}
            <button
              type="button"
              className="small"
              onClick={(e) => {
                e.preventDefault();
                void navigator.clipboard
                  ?.writeText(texte)
                  .then(() => setCopie(nom));
              }}
            >
              {copie === nom ? "Copié" : "Copier"}
            </button>
          </summary>
          <pre>{texte}</pre>
        </details>
      ))}
    </div>
  );
}
