import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { z } from "zod";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useBlocker,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import markCss from "../styles/mark.css?url";
import { context, requireAdmin } from "../services/context.server";
import {
  applicables,
  boutonsAPart,
  empreinte,
  enregistrer,
  historique,
  surcharges,
  type Version,
} from "../services/regles.server";
import { audit } from "../services/audit-log.server";
import { pageTitle } from "../domain/brand";
import { AccountTabs } from "../components/account/AccountTabs";
import { Champ } from "../components/form/Champ";
import {
  BOUTONS,
  CLE_DESACTIVE,
  CLE_FOCUS,
  COMMUNS,
  FIXES,
  horsReglesParEcran,
  nomTeinte,
  GROUPES,
  GROUPES_MESURES,
  HERITE,
  JETONS,
  MESURES,
  OPACITES_DESACTIVE,
  PAIRES,
  PROPRIETES,
  SEUIL,
  TRANSPARENT,
  choixMesure,
  cleBouton,
  cleJeton,
  cleMesure,
  constats,
  contraste,
  couleurs,
  desactive,
  distincts,
  estHex,
  etatsDe,
  exporter,
  focus,
  fondReel,
  FONDS_AUTOUR,
  libelle,
  liees,
  lisible,
  minuscule,
  nomCouleur,
  nuances,
  primitiveMesure,
  PROPRIETE_GROUPES,
  styleApercu,
  valeurBouton,
  valeurCode,
  varBouton,
  virgule,
  type Bouton,
  type Constat,
  type JetonCouleur,
  type Mesure,
  type Surcharges,
} from "../domain/regles";

/**
 * Règles du design (Cyril, 14/12/2026) : la page où se lisent et se fixent
 * les couleurs, les boutons, la typographie, les tailles et les ombres de
 * tout l'outil. Réservée au compte Mikado Deco. Ce qui s'enregistre ici
 * s'applique partout (root.tsx) ; « Pour le code » le reporte dans app/design/.
 */
export const meta = () => [{ title: pageTitle("Règles du design") }];
export const links = () => [{ rel: "stylesheet", href: markCss }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  let enregistrees: Surcharges = {};
  let versions: Version[] = [];
  try {
    [enregistrees, versions] = await Promise.all([surcharges(), historique()]);
  } catch {
    // Table pas encore créée : la page montre les valeurs du code.
  }
  const { ecartees, aucune } = applicables(enregistrees);
  return {
    enregistrees,
    versions,
    base: empreinte(enregistrees),
    ecartees,
    aucune,
    aPart: boutonsAPart(),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await request.formData();
  let brutes: Surcharges;
  try {
    const v = z.record(z.string(), z.unknown()).parse(JSON.parse(String(form.get("regles") ?? "{}")));
    brutes = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)]));
  } catch {
    return {
      ok: false,
      refus: [{ cle: "", message: "Envoi illisible : recharge la page." }],
    };
  }
  const par = c.user?.email ?? c.actor;
  const { refus, avant, apres } = await enregistrer(brutes, par, String(form.get("base") ?? ""));
  if (refus.length) return { ok: false, refus };
  // Avant et après en entier : l'historique de /mark permet d'y revenir.
  await audit({
    kind: "design.regles",
    actor: par,
    detail: { avant: JSON.stringify(avant), apres: JSON.stringify(apres) },
  });
  const aucun: Constat[] = [];
  return { ok: true, refus: aucun };
}

/**
 * Valeurs en cours d'essai : posées sur les seules zones d'aperçu, jamais sur
 * la page elle-même, pour que l'éditeur reste lisible quoi qu'on essaie.
 */
const ApercuStyle = createContext<CSSProperties>({});
/** Éléments posés sur le fond de page, pas sur une carte. */
const SUR_LA_PAGE = new Set(["navigation", "selection"]);
/** Messages des règles qui ne passent pas, par clé : chacun s'affiche sous sa carte. */
const Messages = createContext<Map<string, string[]>>(new Map());

/** Les problèmes d'une règle, sous la carte qui la règle. */
function MessagesErreur({ cles }: { cles: string[] }) {
  const tous = useContext(Messages);
  const liste = cles.flatMap((k) => tous.get(k) ?? []);
  return liste.map((m) => (
    <span key={m} className="mark-refus">
      {m}
    </span>
  ));
}
const useApercu = () => useContext(ApercuStyle);

const SECTIONS = [
  ["couleurs", "Couleurs"],
  ["boutons", "Boutons"],
  ["composants", "Onglets, champs, pastilles et liens"],
  ["typographie", "Typographie"],
  ["tailles", "Tailles et arrondis"],
  ["espacements", "Espacements"],
  ["ombres", "Ombres"],
  ["lisibilite", "Lisibilité"],
  ["fixes", "Règles que tout respecte"],
  ["hors", "Pas encore réglable"],
  ["historique", "Historique"],
  ["code", "Pour le code"],
] as const;

const ID_MESURES: ReadonlyMap<string, string> = new Map(Object.entries({
  Typographie: "typographie",
  "Tailles et arrondis": "tailles",
  Espacements: "espacements",
  Ombres: "ombres",
}));

const DESCRIPTIONS: ReadonlyMap<string, string> = new Map(Object.entries({
  Marque:
    "La couleur d'action (d'origine le bleu Mikado) marque ce qui se clique pour avancer : bouton principal, case cochée. Avec la case ci-dessus cochée, ses nuances de survol et d'appui la suivent. Elle ne peut pas ressembler au rouge, au vert ou à l'orange des messages.",
  Fonds: "Les surfaces sur lesquelles tout se pose.",
  "Fonds accentués": "Un fond teinté porte toujours son propre texte : le carré « Aa » montre le couple.",
  Textes: "Les couleurs du texte. Le texte principal marque aussi ce qui est choisi : onglet, filtre, langue.",
  Bordures: "Bordures des champs, des cartes et des boutons, et filets qui séparent.",
  "Devis et PDF":
    "Le devis à l'écran, son PDF et les présentations PDF (inspiration, fiche fournisseur) : textes, gris et filets propres aux documents, posés sur le fond du document.",
  États: "Une couleur par message : erreur, réussite, avertissement, information.",
  Typographie:
    "Une police pour tout l'outil, et une taille par rôle. Les titres de page et de section suivent presque partout ; le texte courant et celui des boutons, sur une partie des écrans seulement (voir « Pas encore réglable »).",
  "Tailles et arrondis":
    "Hauteurs des commandes et arrondis des formes, montrés sur les vrais éléments. Sur une partie des écrans seulement : beaucoup de boutons et de champs anciens gardent leur hauteur et leur arrondi (voir « Pas encore réglable »).",
  Espacements:
    "Marges intérieures des boutons et marge de la page, sur une partie des écrans seulement (voir « Pas encore réglable »).",
  Ombres: "Seuls les menus, les fenêtres et quelques boutons ronds flottent. Clique sur une ombre pour la choisir.",
}));

/** Mots ignorés par la recherche. */
const PETITS_MOTS = new Set([
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "a",
  "au",
  "aux",
  "d",
  "l",
  "un",
  "une",
  "et",
  "pour",
]);

/** Mots que la recherche comprend en plus des noms affichés. */
const SYNONYMES = {
  couleurs: "couleur color teinte brand code hex",
  composants: "champ input formulaire pastille badge statut lien link onglet tab sélection case checkbox radio",
  lisibilite: "lisible contraste contrast accessibilité wcag",
  fixes: "fixe toujours interdit contrôle règle",
  hors: "marge hauteur arrondi ombre taille pdf en-tête pied page acceptation initiales compteur matières vignette tablette téléphone largeur shadcn interligne trait épaisseur durée animation transition plan z-index rupture icône espacement tableau infobulle bandeau message ancien hors réglable",
  historique: "historique version restaurer annuler revenir",
  code: "code export fichier json claude développeur",
};

/** Même contenu, quel que soit l'ordre des clés. */
const empreinteClient = (r: Surcharges) => JSON.stringify(Object.entries(r).sort(([a], [b]) => a.localeCompare(b)));

/** Ancre d'une règle, pour aller à elle depuis la liste des problèmes. */
const ancre = (cle: string) => `regle-${cle.replace(/[^\w-]/g, "-")}`;

/** Sans accents ni majuscules : « survol » trouve « Survol », « etat » trouve « état ». */
const plat = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const pluriel = (n: number, sing: string, plur: string) => `${n} ${n > 1 ? plur : sing}`;

export default function Mark() {
  const { enregistrees, versions, base, ecartees, aucune, aPart } = useLoaderData<typeof loader>();
  const resultat = useActionData<typeof action>();
  const nav = useNavigation();
  const [s, setS] = useState<Surcharges>(enregistrees);
  const [q, setQ] = useState("");
  const [confirmer, setConfirmer] = useState(false);
  const [recalculer, setRecalculer] = useState(true);
  const [annuler, setAnnuler] = useState(false);
  // Après un enregistrement, la page repart des valeurs en base.
  useEffect(() => {
    setS(enregistrees);
    setConfirmer(false);
  }, [enregistrees]);

  const c = useMemo(() => couleurs(s), [s]);
  const avant = useMemo(() => couleurs(enregistrees), [enregistrees]);
  const refus = useMemo(() => constats(s), [s]);
  const enErreur = useMemo(() => new Set(refus.map((r) => r.cle)), [refus]);
  const messages = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const r of refus) m.set(r.cle, [...(m.get(r.cle) ?? []), r.message]);
    return m;
  }, [refus]);
  const style = useMemo(
    // SAFETY: styleApercu ne rend que des variables CSS (--x), que React pose telles quelles dans style.
    () => styleApercu(s, enregistrees) as CSSProperties,
    [s, enregistrees],
  );

  const cles = [...new Set([...Object.keys(s), ...Object.keys(enregistrees)])];
  const changements = cles.filter((k) => s[k] !== enregistrees[k]);
  const modifie = changements.length > 0;
  // Nuances recalculées d'office avec leur couleur de base, signalées dans la fenêtre.
  const suiveurs = new Map(
    changements
      .filter((k) => k.startsWith("jeton:"))
      .flatMap((k) => liees(k.slice(6)).map((x) => [cleJeton(x), nomCouleur(k.slice(6))] as const)),
  );
  const nuancesSuivies = changements.filter((k) => suiveurs.has(k)).length;
  // Un réglage égal au code a été recopié : il ne reste en base que pour l'historique, à ranger.
  const recopiees = Object.keys(enregistrees).filter((k) => valeurCode(k) === enregistrees[k]);
  const aReporter = Object.fromEntries(Object.entries(enregistrees).filter(([k]) => !recopiees.includes(k)));
  const enBase = Object.keys(aReporter).length;

  // Quitter la page avec des changements non enregistrés : on demande.
  const blocage = useBlocker(
    ({ currentLocation, nextLocation }) => modifie && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!modifie) return;
    const retenir = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", retenir);
    return () => window.removeEventListener("beforeunload", retenir);
  }, [modifie]);

  const poser = (cle: string, valeur: string | null) =>
    setS((prev) => {
      const next = { ...prev };
      if (valeur === null || valeur === valeurCode(cle)) delete next[cle];
      else next[cle] = valeur;
      return next;
    });
  const retablir = (liste: string[]) =>
    setS((prev) => {
      const next = { ...prev };
      for (const k of liste) delete next[k];
      return next;
    });
  /** Une couleur change : ses nuances liées suivent, si la case est cochée. */
  const poserCouleur = (cle: string, hex: string | null) =>
    setS((prev) => {
      const next = { ...prev };
      const k = cleJeton(cle);
      if (hex === null || hex === valeurCode(k)) delete next[k];
      else next[k] = hex;
      if (recalculer) {
        if (hex === null || hex === valeurCode(k)) for (const n of liees(cle)) delete next[cleJeton(n)];
        else
          for (const [n, v] of Object.entries(nuances(cle, hex))) {
            if (v === valeurCode(n)) delete next[n];
            else next[n] = v;
          }
      }
      return next;
    });

  const n = plat(q.trim());
  // Chaque mot cherché doit commencer un mot : « ord » ne trouve pas « bordure ».
  // Les petits mots d'une phrase (« taille du texte ») ne filtrent rien ; un pluriel trouve son singulier.
  const mots = n
    .split(/[^\p{L}\p{N}]+/u)
    .filter((m) => m && !PETITS_MOTS.has(m))
    .map((m) => (m.length > 3 && m.endsWith("s") ? m.slice(0, -1) : m));
  const voit = (...textes: (string | undefined)[]) =>
    !n ||
    // Les mots peuvent venir de textes différents d'une même règle : « texte gris ».
    ((debuts) => mots.every((m) => debuts.some((d) => d.startsWith(m))))(
      textes.flatMap((t) => (t ? plat(t).split(/[^\p{L}\p{N}]+/u) : [])),
    );
  const voitBouton = (b: Bouton) =>
    voit(
      b.nom,
      b.usage,
      b.alias,
      b.classe,
      b.section === "boutons" ? "bouton button" : undefined,
      ...etatsDe(b).flatMap((e) => [e.nom, e.alias]),
      ...PROPRIETES.map((p) => p.nom),
      "fond texte bordure couleur background color border",
    );

  const boutons = BOUTONS.filter((b) => (b.section ?? "boutons") === "boutons" && voitBouton(b));
  const autres = BOUTONS.filter((b) => b.section === "composants" && voitBouton(b));
  const voitCommuns = voit(
    "focus clavier tab désactivé disabled opacité transparence halo",
    COMMUNS.focus.nom,
    COMMUNS.focus.usage,
  );
  const voitCases = voit(SYNONYMES.composants, "case cochée cocher choix");

  const [actif, aller] = useSectionActive();
  const jetonsVus = JETONS.filter((j) =>
    voit(
      j.nom,
      j.role,
      j.cle,
      j.groupe,
      nomTeinte(c.get(j.cle) ?? ""),
      // « bleue » trouve « bleu ».
      plat(nomTeinte(c.get(j.cle) ?? ""))
        .split(" ")
        .map((w) => `${w}e`)
        .join(" "),
      c.get(j.cle),
      SYNONYMES.couleurs,
    ),
  );
  const mesuresVues = MESURES.filter((m) =>
    voit(
      m.nom,
      m.note,
      m.cle,
      m.groupe,
      /radius/.test(m.cle) || m.cle === "pill" ? "arrondi coin rayon" : undefined,
      m.graisse || m.cle.startsWith("graisse") ? "gras graisse" : undefined,
      m.shadcn ? "à trancher shadcn" : undefined,
      m.cle.startsWith("t-") || m.cle.endsWith("-font") ? "taille texte police" : undefined,
      m.cle.endsWith("-pad") ? "padding" : undefined,
    ),
  );
  const fixesVues = voit("Règles que tout respecte", SYNONYMES.fixes) ? FIXES : FIXES.filter((f) => voit(f.regle));
  const vues = new Map<string, boolean>(Object.entries({
    couleurs: jetonsVus.length > 0,
    boutons: boutons.length > 0 || voitCommuns,
    composants: autres.length > 0 || voitCases,
    lisibilite: voit("Lisibilité", SYNONYMES.lisibilite),
    fixes: fixesVues.length > 0,
    hors: voit("Pas encore réglable ce qui ne se règle pas ici", SYNONYMES.hors),
    historique: voit("Historique", SYNONYMES.historique),
    code: voit("Pour le code", SYNONYMES.code),
  }));
  for (const g of GROUPES_MESURES) vues.set(ID_MESURES.get(g) ?? g, mesuresVues.some((m) => m.groupe === g));
  const trouvees = [...vues.values()].filter(Boolean).length;
  const rien = !!n && ![...vues.values()].some(Boolean);

  return (
    <ApercuStyle.Provider value={style}>
      <Messages.Provider value={messages}>
        <div className="mark">
          <header className="mark-tete">
            <Link to="/app" className="mark-retour">
              ← Retour à l'outil
            </Link>
            <div className="mark-tete-ligne">
              <div>
                <h1>Règles du design</h1>
                <p className="mark-chapeau">
                  Change une valeur pour la voir ici. Enregistre pour l'appliquer à Mikado Pro, à la page en ligne des
                  devis et aux PDF produits ensuite (devis, présentations). Le PDF d'un devis déjà publié garde ses
                  couleurs ; sa page en ligne prend les nouvelles. Ce qui ne se règle pas encore ici est listé dans{" "}
                  <a href="#hors">Pas encore réglable</a>.
                </p>
                <p className="mark-legende">
                  <span data-change>Trait bleu : valeur changée</span>
                  <span data-erreur>Trait rouge : à corriger avant d'enregistrer</span>
                </p>
              </div>
              <label className="mark-recherche">
                <span className="visually-hidden">Chercher une règle</span>
                <input
                  type="search"
                  placeholder="Chercher : survol, pastille, rayon…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </label>
            </div>
          </header>

          <nav className="mark-sommaire" aria-label="Sections">
            {SECTIONS.flatMap(([id, nom]) => (!vues.get(id) ? [] : [
              <a
                key={id}
                href={`#${id}`}
                data-section={id}
                aria-current={actif === id ? "true" : undefined}
                onClick={() => aller(id)}
              >
                {nom}
              </a>
            ]))}
          </nav>

          <main className="mark-corps">
            {(ecartees.length > 0 || aucune) && (
              <div className="mark-bandeau" data-grave role="alert">
                {aucune ? (
                  <strong>L'outil n'applique aucune des règles enregistrées ici et garde les valeurs du code</strong>
                ) : (
                  <strong>
                    L'outil n'applique pas {pluriel(ecartees.length, "règle enregistrée", "règles enregistrées")}
                  </strong>
                )}{" "}
                : le code a changé depuis. {ecartees.map((regle) => regle.message).join(" · ")}. Corrige
                {aucune || ecartees.length > 1 ? " ces règles" : " cette règle"} puis enregistre
                {aucune ? "." : " ; les autres règles s'appliquent normalement."}
              </div>
            )}
            {recopiees.length > 0 && !modifie && (
              <Form method="post" className="mark-bandeau mark-bandeau-ok" role="status">
                <input type="hidden" name="regles" value={JSON.stringify(aReporter)} />
                <input type="hidden" name="base" value={base} />
                <span>
                  <strong>
                    {pluriel(recopiees.length, "réglage fait ici est", "réglages faits ici sont")} maintenant dans le
                    code
                  </strong>
                  . Range-{recopiees.length > 1 ? "les" : "le"} pour que les prochains changements du code s'appliquent
                  ; rien ne change à l'écran.
                </span>{" "}
                <button type="submit" className="small">
                  Ranger
                </button>
              </Form>
            )}
            {enBase > 0 && !modifie && (
              <div className="mark-bandeau" role="status">
                <strong>
                  {pluriel(enBase, "réglage fait ici s'applique", "réglages faits ici s'appliquent")} déjà à l'outil
                </strong>
                , mais {enBase > 1 ? "ils ne sont" : "il n'est"} pas encore recopié{enBase > 1 ? "s" : ""} dans le code.
                Demande à Claude de le faire depuis <a href="#code">Pour le code</a>, pour que les prochaines
                modifications du code
                {enBase > 1 ? " les" : " le"} respectent.
              </div>
            )}
            {rien ? (
              <p className="mark-desc mark-vide" role="status">
                Aucune règle ne correspond à « {q.trim()} ».{" "}
                <button type="button" className="text-button" onClick={() => setQ("")}>
                  Tout afficher
                </button>{" "}
                Un élément de l'outil qui ne change pas est peut-être dans{" "}
                <a
                  href="#hors"
                  onClick={(e) => {
                    e.preventDefault();
                    setQ("");
                    requestAnimationFrame(() => document.getElementById("hors")?.scrollIntoView());
                  }}
                >
                  Pas encore réglable
                </a>
                .
              </p>
            ) : (
              !!n && (
                <p className="mark-desc mark-compte" role="status">
                  « {q.trim()} » : {pluriel(trouvees, "section affichée", "sections affichées")}, les autres sont
                  masquées.{" "}
                  <button type="button" className="text-button" onClick={() => setQ("")}>
                    Tout afficher
                  </button>
                </p>
              )
            )}

            {vues.get("couleurs") && (
              <Section id="couleurs" titre="Couleurs">
                <label className="check mark-recalcul">
                  <input type="checkbox" checked={recalculer} onChange={(e) => setRecalculer(e.target.checked)} />
                  Quand je change une couleur, ses nuances suivent (survol, appuyé, fond teinté, bordure)
                </label>
                {GROUPES.map((g) => {
                  const liste = jetonsVus.filter((j) => j.groupe === g);
                  if (!liste.length) return null;
                  return (
                    <div key={g} className="mark-groupe">
                      <h3>{g}</h3>
                      <p className="mark-desc">{DESCRIPTIONS.get(g)}</p>
                      <div className="mark-lignes">
                        {liste.map((j) => (
                          <LigneCouleur
                            key={j.cle}
                            j={j}
                            s={s}
                            c={c}
                            erreur={enErreur.has(cleJeton(j.cle))}
                            recalculer={recalculer}
                            poser={poserCouleur}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </Section>
            )}

            {(boutons.length > 0 || voitCommuns) && (
              <Section id="boutons" titre="Boutons">
                <p className="mark-desc">
                  Chaque case se choisit parmi les couleurs ci-dessus, jamais une couleur libre. Un texte illisible sur
                  son fond bloque l'enregistrement. Un bouton « actif » a trois sens : appuyé (pendant le clic,
                  ci-dessous), choisi (onglet, langue, option enfoncée : dans{" "}
                  <a href="#bouton-selection">Onglets, langues et options</a>) et page en cours (dans le menu de
                  gauche).
                </p>
                {boutons.map((b) => (
                  <RegleBouton
                    key={b.cle}
                    b={b}
                    s={s}
                    c={c}
                    enErreur={enErreur}
                    ouvert={b.cle === "principal" || !!n}
                    poser={poser}
                    retablir={retablir}
                  />
                ))}
                {voitCommuns && <Communs s={s} enErreur={enErreur} poser={poser} />}
              </Section>
            )}

            {(autres.length > 0 || voitCases) && (
              <Section id="composants" titre="Onglets, champs, pastilles et liens">
                <p className="mark-desc">
                  Les règles des autres éléments de l'outil, chacune montrée sur le vrai composant.
                </p>
                {autres.map((b) => (
                  <RegleBouton
                    key={b.cle}
                    b={b}
                    s={s}
                    c={c}
                    enErreur={enErreur}
                    ouvert={!!n}
                    poser={poser}
                    retablir={retablir}
                  />
                ))}
                {voitCases && <Cases />}
              </Section>
            )}

            {GROUPES_MESURES.map((g) => {
              const liste = mesuresVues.filter((m) => m.groupe === g);
              if (!liste.length) return null;
              return (
                <Section key={g} id={ID_MESURES.get(g) ?? g} titre={g}>
                  <p className="mark-desc">{DESCRIPTIONS.get(g)}</p>
                  <div className="mark-mesures">
                    {liste.map((m) =>
                      m.apercu === "ombre" ? (
                        <Ombres key={m.cle} m={m} s={s} poser={poser} />
                      ) : (
                        <LigneMesure key={m.cle} m={m} s={s} poser={poser} />
                      ),
                    )}
                  </div>
                </Section>
              );
            })}

            {vues.get("lisibilite") && (
              <Section id="lisibilite" titre="Lisibilité">
                <p className="mark-desc">
                  Chaque texte doit se lire sur son fond : {virgule(SEUIL)} pour 1 au moins. Ces couples sont vérifiés à
                  chaque enregistrement.
                </p>
                <div className="mark-paires" style={style}>
                  {PAIRES.map(([encre, fond]) => {
                    const r = contraste(c.get(encre) ?? "", c.get(fond) ?? "");
                    return (
                      <div
                        key={`${encre}-${fond}`}
                        className="mark-paire"
                        data-erreur={r < SEUIL || undefined}
                        style={{
                          background: `var(--${fond})`,
                          color: `var(--${encre})`,
                        }}
                      >
                        <strong>{nomCouleur(encre)}</strong>
                        <span>posé sur : {minuscule(nomCouleur(fond))}</span>
                        <span className="mark-ratio">
                          {r < SEUIL ? `Illisible : ${virgule(r)} pour 1` : `${virgule(r)} pour 1`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Section>
            )}

            {vues.get("fixes") && (
              <Section id="fixes" titre="Règles que tout respecte">
                <p className="mark-desc">Elles ne se règlent pas ici. Chacune dit ce qui la fait respecter.</p>
                <ul className="mark-fixes">
                  {fixesVues.map((f) => (
                    <li key={f.regle}>
                      <span>{f.regle}</span>
                      <span className="mark-note">{f.controle}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {vues.get("hors") && (
              <Section id="hors" titre="Pas encore réglable">
                <HorsReglage aPart={aPart} />
              </Section>
            )}

            {vues.get("historique") && (
              <Section id="historique" titre="Historique">
                <Historique versions={versions} courant={s} enBase={enBase} charger={(r) => setS(r)} />
              </Section>
            )}

            {vues.get("code") && (
              <Section id="code" titre="Pour le code">
                <PourLeCode enregistrees={aReporter} essai={changements.length} />
              </Section>
            )}
          </main>

          <Form
            method="post"
            className="mark-barre"
            data-vide={(!modifie && refus.length === 0 && !resultat) || undefined}
          >
            <input type="hidden" name="regles" value={JSON.stringify(s)} />
            <input type="hidden" name="base" value={base} />
            <div className="mark-etat" aria-live="polite">
              {refus.length > 0 ? (
                <Problemes refus={refus} />
              ) : resultat && !resultat.ok ? (
                <span className="mark-refus">{resultat.refus[0]?.message}</span>
              ) : modifie ? (
                <span>
                  <strong>{pluriel(changements.length, "changement", "changements")}</strong>
                  {nuancesSuivies > 0 &&
                    ` (dont ${pluriel(nuancesSuivies, "nuance recalculée", "nuances recalculées")})`}{" "}
                  à l'essai sur cette page. Le reste de l'outil ne change qu'à l'enregistrement.
                </span>
              ) : resultat?.ok ? (
                <span className="mark-ok">
                  Enregistré. Les couleurs s'appliquent à l'outil, sauf quelques exceptions, et les tailles en partie :
                  voir <a href="#hors">Pas encore réglable</a>.
                </span>
              ) : (
                <span>
                  Les couleurs s'appliquent à l'outil, sauf quelques exceptions, et les tailles en partie : voir{" "}
                  <a href="#hors">Pas encore réglable</a>.
                </span>
              )}
            </div>
            {modifie && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (annuler) {
                      setS(enregistrees);
                      setAnnuler(false);
                    } else setAnnuler(true);
                  }}
                  onBlur={() => setAnnuler(false)}
                >
                  {annuler
                    ? `Oui, annuler ${pluriel(changements.length, "changement", "changements")}`
                    : "Annuler les changements"}
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={refus.length > 0}
                  onClick={() => setConfirmer(true)}
                >
                  Enregistrer…
                </button>
              </>
            )}
            <Fenetre ouverte={confirmer && modifie} fermer={() => setConfirmer(false)} titre="Appliquer ces règles ?">
              <p className="mark-desc">
                {changements.length > 1 ? "Ces règles changent" : "Cette règle change"} dans Mikado Pro et les PDF
                produits ensuite, dans la minute. Le PDF d'un devis déjà publié garde ses couleurs ; sa page en ligne
                prend les nouvelles
                {changements.some((k) => k.startsWith("mesure:"))
                  ? " ; une taille, un arrondi ou une ombre seulement sur les écrans déjà branchés"
                  : ""}
                . L'historique permet d'y revenir.
              </p>
              <ul className="mark-diff">
                {changements.map((k) => (
                  <li key={k}>
                    <span>
                      {libelle(k)}
                      {suiveurs.has(k) && <span className="mark-note"> (suit {minuscule(suiveurs.get(k)!)})</span>}
                    </span>
                    <Valeur v={enregistrees[k] ?? valeurCode(k)} c={avant} barre />
                    <span aria-hidden>→</span>
                    <Valeur v={s[k] ?? valeurCode(k)} c={c} />
                  </li>
                ))}
              </ul>
              <div className="mark-rangee mark-fenetre-actions">
                <button type="button" onClick={() => setConfirmer(false)}>
                  Revenir à la page
                </button>
                <button className="primary" disabled={nav.state !== "idle"}>
                  {nav.state === "submitting" ? "Enregistrement…" : "Appliquer"}
                </button>
              </div>
            </Fenetre>
          </Form>

          <Fenetre
            ouverte={blocage.state === "blocked"}
            fermer={() => blocage.reset?.()}
            titre="Quitter sans enregistrer ?"
          >
            <p className="mark-desc">
              {pluriel(changements.length, "changement n'est", "changements ne sont")} pas enregistré
              {changements.length > 1 ? "s" : ""}. En quittant, tu {changements.length > 1 ? "les" : "le"} perds.
            </p>
            <div className="mark-rangee mark-fenetre-actions">
              <button type="button" onClick={() => blocage.reset?.()}>
                Rester sur la page
              </button>
              <button type="button" className="danger" onClick={() => blocage.proceed?.()}>
                Quitter sans enregistrer
              </button>
            </div>
          </Fenetre>
        </div>
      </Messages.Provider>
    </ApercuStyle.Provider>
  );
}

/**
 * Section active du sommaire : la dernière dont le titre est passé sous le
 * haut de l'écran, ou la dernière de la page quand on est tout en bas. Un clic
 * dans le sommaire l'impose le temps du défilement.
 */
function useSectionActive(): [string, (id: string) => void] {
  const [actif, setActif] = useState<string>(SECTIONS[0][0]);
  const impose = useRef<{ id: string; jusqua: number } | null>(null);
  useEffect(() => {
    let image = 0;
    const calculer = () => {
      image = 0;
      if (impose.current && Date.now() < impose.current.jusqua) return;
      impose.current = null;
      const sections = [...document.querySelectorAll<HTMLElement>(".mark-section")];
      if (!sections.length) return;
      const bas = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8;
      let courant = sections[0].id;
      for (const el of sections) if (el.getBoundingClientRect().top <= window.innerHeight * 0.4) courant = el.id;
      setActif(bas ? sections[sections.length - 1].id : courant);
    };
    const planifier = () => {
      if (!image) image = requestAnimationFrame(calculer);
    };
    calculer();
    window.addEventListener("scroll", planifier, { passive: true });
    window.addEventListener("resize", planifier);
    return () => {
      window.removeEventListener("scroll", planifier);
      window.removeEventListener("resize", planifier);
      cancelAnimationFrame(image);
    };
  }, []);
  // Au téléphone, le sommaire défile de côté : l'onglet actif reste visible.
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".mark-sommaire");
    const lien = nav?.querySelector<HTMLElement>(`[data-section="${actif}"]`);
    if (!nav || !lien || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollTo({
      left: lien.offsetLeft - (nav.clientWidth - lien.offsetWidth) / 2,
      behavior: "smooth",
    });
  }, [actif]);
  const aller = (id: string) => {
    impose.current = { id, jusqua: Date.now() + 1000 };
    setActif(id);
  };
  return [actif, aller];
}

function Section({ id, titre, children }: { id: string; titre: string; children: ReactNode }) {
  return (
    <section id={id} className="mark-section" aria-labelledby={`${id}-titre`}>
      <h2 id={`${id}-titre`}>{titre}</h2>
      {children}
    </section>
  );
}

/** Fenêtre modale : Échap ou un clic à côté la ferment. */
function Fenetre({
  ouverte,
  fermer,
  titre,
  children,
}: {
  ouverte: boolean;
  fermer: () => void;
  titre: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useRef(`fenetre-${Math.random().toString(36).slice(2, 8)}`).current;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ouverte && !d.open) d.showModal();
    if (!ouverte && d.open) d.close();
  }, [ouverte]);
  return (
    <dialog
      ref={ref}
      className="mark-fenetre"
      aria-labelledby={id}
      onClose={fermer}
      onClick={(e) => {
        if (e.target === ref.current) fermer();
      }}
    >
      <h2 id={id}>{titre}</h2>
      {children}
    </dialog>
  );
}

/** Une valeur de règle lisible, précédée de sa couleur quand c'en est une. */
function Valeur({ v, c, barre }: { v: string; c: Map<string, string>; barre?: boolean }) {
  const hex = estHex(v) ? v : c.get(v);
  return (
    <span className={barre ? "mark-avant" : "mark-apres"}>
      {(hex || v === TRANSPARENT) && (
        <span
          className="mark-point"
          data-vide={v === TRANSPARENT || undefined}
          style={hex ? { background: hex } : undefined}
          aria-hidden
        />
      )}
      {lisible(v)}
    </span>
  );
}

function Problemes({ refus }: { refus: Constat[] }) {
  return (
    <details className="mark-problemes">
      <summary className="mark-refus">
        {pluriel(refus.length, "problème", "problèmes")} à corriger avant d'enregistrer : voir la liste
      </summary>
      <ul>
        {refus.map((r) => (
          <li key={r.cle + r.message}>
            <a
              href={`#${ancre(r.cle)}`}
              onClick={(e) => {
                const cible = document.getElementById(ancre(r.cle));
                if (!cible) return;
                e.preventDefault();
                // La liste se referme : sur téléphone, elle couvrirait le champ atteint.
                e.currentTarget.closest("details")?.removeAttribute("open");
                // Un volet fermé s'ouvre, puis le champ fautif prend le focus.
                cible.closest("details")?.setAttribute("open", "");
                cible.scrollIntoView({ block: "center" });
                (cible.querySelector<HTMLElement>("select, input") ?? cible).focus({ preventScroll: true });
              }}
            >
              {r.message}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Lien « Rétablir » sous une valeur changée, avec la valeur du code. */
function Retablir({ code, onClick, quoi = "Rétablir" }: { code?: string; onClick: () => void; quoi?: string }) {
  return (
    <span className="mark-retablir">
      {code && <span>D'origine : {code} · </span>}
      <button type="button" className="text-button" onClick={onClick}>
        {quoi}
      </button>
    </span>
  );
}

function LigneCouleur({
  j,
  s,
  c,
  erreur,
  recalculer,
  poser,
}: {
  j: JetonCouleur;
  s: Surcharges;
  c: Map<string, string>;
  erreur: boolean;
  recalculer: boolean;
  poser: (cle: string, v: string | null) => void;
}) {
  const cle = cleJeton(j.cle);
  const v = c.get(j.cle)!;
  const change = s[cle] !== undefined;
  const r = j.encre ? contraste(c.get(j.encre) ?? "", v) : 0;
  const suivent = liees(j.cle).map((x) => minuscule(nomCouleur(x)));
  const apercu = useApercu();
  return (
    <div id={ancre(cle)} className="mark-ligne" data-change={change || undefined} data-erreur={erreur || undefined}>
      <label className="mark-pastille" style={{ ...apercu, background: `var(${j.variable})` }}>
        <input
          type="color"
          className="visually-hidden"
          aria-label={`Couleur : ${j.nom}`}
          value={estHex(v) ? v : j.valeur}
          onChange={(e) => poser(j.cle, e.target.value)}
        />
        <span className="mark-crayon" aria-hidden>
          ✎
        </span>
      </label>
      <div className="mark-ligne-texte">
        <strong>{j.nom}</strong>
        <span className="mark-role">{j.role}</span>
        {suivent.length > 0 && (
          <span className="mark-note">
            {recalculer ? "Entraîne" : "Ses nuances, non recalculées"} : {suivent.join(", ")}
          </span>
        )}
      </div>
      {j.encre && (
        <span className="mark-echantillon-bloc">
          <span
            className="mark-echantillon"
            style={{
              ...apercu,
              background: `var(${j.variable})`,
              color: `var(--${j.encre})`,
            }}
            aria-hidden
          >
            Aa
          </span>
          <span className={r < SEUIL ? "mark-refus" : "mark-note"}>{virgule(r)} pour 1</span>
        </span>
      )}
      {!j.encre && <span className="mark-echantillon-bloc" aria-hidden />}
      <div className="mark-valeur">
        <ChampHex label={j.nom} valeur={v} onValide={(x) => poser(j.cle, x)} />
        {change && <Retablir code={j.valeur} onClick={() => poser(j.cle, null)} />}
      </div>
      <div className="mark-ligne-erreurs">
        <MessagesErreur cles={[cle]} />
      </div>
    </div>
  );
}

/** Code saisi sans dièse, en majuscules ou en trois chiffres : la couleur en #rrggbb, sinon null. */
function hexLu(brut: string): string | null {
  let x = brut.trim().toLowerCase();
  if (!x.startsWith("#")) x = `#${x}`;
  if (/^#[0-9a-f]{3}$/.test(x)) x = `#${x.slice(1).replace(/./g, "$&$&")}`;
  return estHex(x) ? x : null;
}

/** Saisie hexadécimale : une couleur incomplète reste dans le champ, jamais dans les règles. */
function ChampHex({ label, valeur, onValide }: { label: string; valeur: string; onValide: (v: string) => void }) {
  const [brouillon, setBrouillon] = useState(valeur);
  // Le message d'erreur attend qu'on quitte le champ : « #2a6f » en cours de frappe n'est pas une faute.
  const [sorti, setSorti] = useState(true);
  useEffect(() => setBrouillon(valeur), [valeur]);
  const lu = hexLu(brouillon);
  const valide = lu !== null;
  return (
    <>
      <input
        className="mark-hex"
        aria-label={`Code couleur : ${label}`}
        aria-invalid={(sorti && !valide) || undefined}
        value={brouillon}
        spellCheck={false}
        maxLength={8}
        onFocus={() => setSorti(false)}
        onChange={(e) => {
          const x = e.target.value.trim();
          setBrouillon(x);
          // Six chiffres s'appliquent aussitôt ; la forme courte à trois chiffres attend la sortie du champ.
          const h = hexLu(x);
          if (h && x.replace("#", "").length === 6) onValide(h);
        }}
        onBlur={() => {
          setSorti(true);
          if (lu) {
            setBrouillon(lu);
            if (lu !== valeur) onValide(lu);
          }
        }}
      />
      {sorti && !valide && (
        <span className="mark-refus">
          Pas une couleur (six chiffres ou lettres de a à f, comme 1a2b3c) : la règle reste {valeur}
        </span>
      )}
    </>
  );
}

/** Choix d'une couleur de la charte, rangée par groupe, avec sa pastille. */
function ChoixCouleur({
  id,
  label,
  valeur,
  change,
  erreur,
  propriete,
  herite,
  contexte,
  onChange,
}: {
  id: string;
  label: string;
  valeur: string;
  change: boolean;
  erreur?: boolean;
  propriete: string;
  herite?: boolean;
  contexte?: string;
  onChange: (v: string) => void;
}) {
  const groupes = PROPRIETE_GROUPES.get(propriete) ?? GROUPES;
  const vide = valeur === TRANSPARENT || valeur === HERITE;
  const apercu = useApercu();
  return (
    <label className="mark-choix" id={id} data-change={change || undefined} data-erreur={erreur || undefined}>
      <span className="mark-choix-nom">{label}</span>
      <span
        className="mark-point"
        data-vide={vide || undefined}
        style={vide ? undefined : { ...apercu, background: `var(--${valeur})` }}
        aria-hidden
      />
      <select
        value={valeur}
        aria-label={contexte ? `${contexte} : ${minuscule(label)}` : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {propriete !== "texte" && <option value={TRANSPARENT}>Aucun</option>}
        {herite && <option value={HERITE}>{nomCouleur(HERITE)}</option>}
        {groupes.map((g) => (
          <optgroup key={g} label={g}>
            {JETONS.filter((j) => j.groupe === g).map((j) => (
              <option key={j.cle} value={j.cle}>
                {j.nom}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/** Couleur réellement vue d'une case : un fond transparent montre la carte, un texte hérité l'encre. */
function teinte(b: Bouton, etat: string, prop: string, c: Map<string, string>, s: Surcharges) {
  const v = valeurBouton(b, etat, prop, s);
  if (prop === "fond" || v === TRANSPARENT) return fondReel(b, etat, c, s) ?? "";
  if (v === HERITE) return c.get("ink") ?? "";
  return c.get(v) ?? "";
}

function comparer(b: Bouton, a: string, z: string, c: Map<string, string>, s: Surcharges) {
  const egal = PROPRIETES.every((p) => valeurBouton(b, a, p.cle, s) === valeurBouton(b, z, p.cle, s));
  if (egal) return "egal";
  const proche = PROPRIETES.every((p) => !distincts(teinte(b, a, p.cle, c, s), teinte(b, z, p.cle, c, s)));
  return proche ? "proche" : "different";
}

/** Le composant lui-même, dans l'état montré, pour l'aperçu d'une case. */
/** Onglets et menu n'ont pas de bordure : leur filet se dessine en trait intérieur, comme dans l'outil. */
const enTrait = ({ borderColor, ...reste }: CSSProperties): CSSProperties => ({
  ...reste,
  boxShadow: `inset 0 0 0 var(--trait-1) ${borderColor ?? "transparent"}`,
});

function Apercu({ b, etat, style }: { b: Bouton; etat: string; style: CSSProperties }) {
  switch (b.cle) {
    case "selection":
      return (
        <span className="mark-faux-onglet" style={enTrait(style)}>
          {etat === "choisi" ? "Choisi" : "Autre choix"}
        </span>
      );
    case "champ":
      return <input className="mark-faux-champ" readOnly tabIndex={-1} value="Villa Uccle" style={style} aria-hidden />;
    case "pastille": {
      const nom = etatsDe(b).find((e) => e.cle === etat)?.nom ?? b.nom;
      return (
        <span className="badge" style={enTrait(style)}>
          {nom}
        </span>
      );
    }
    case "navigation":
      return (
        <span className="mark-faux-nav" style={enTrait(style)}>
          Devis
        </span>
      );
    case "lien":
      return (
        <span className="mark-faux-lien">
          Voir le{" "}
          <a href="#composants" tabIndex={-1} aria-hidden style={style} onClick={(e) => e.preventDefault()}>
            devis signé
          </a>
        </span>
      );
    default:
      return (
        <button type="button" className={b.classe || undefined} style={style} tabIndex={-1} aria-hidden>
          {b.nom}
        </button>
      );
  }
}

/** Le vrai composant, sans style ajouté : il suit la règle comme partout dans l'outil. */
function VraiComposant({ b }: { b: Bouton }) {
  switch (b.cle) {
    case "selection":
      return <AccountTabs current="cabinet" />;
    case "champ":
      return (
        <div className="mark-vrais-champs">
          <Champ label="Nom du client">
            <input defaultValue="Villa Uccle" />
          </Champ>
          <Champ label="Adresse e-mail" erreur="Cette adresse n'a pas de @.">
            <input defaultValue="client.be" />
          </Champ>
        </div>
      );
    case "pastille":
      return (
        <div className="mark-rangee">
          <s-badge>Brouillon</s-badge>
          <s-badge tone="success">Accepté</s-badge>
          <s-badge tone="warning">À vérifier</s-badge>
          <s-badge tone="critical">Refusé</s-badge>
        </div>
      );
    case "navigation":
      return (
        <div className="pro-app mark-faux-app">
          <nav className="pro-nav" aria-label="Exemple de menu">
            <div className="pro-nav-links">
              <a href="#composants" className="active" onClick={(e) => e.preventDefault()}>
                Devis
              </a>
              <a href="#composants" onClick={(e) => e.preventDefault()}>
                Catalogue
              </a>
              <a href="#composants" onClick={(e) => e.preventDefault()}>
                Commandes
              </a>
            </div>
          </nav>
        </div>
      );
    case "lien":
      return (
        <p className="mark-phrase">
          Le client a ouvert le <a href="#composants">devis signé</a> hier soir.
        </p>
      );
    default:
      return (
        <div className="mark-rangee">
          <button type="button" className={b.classe || undefined}>
            {b.nom}
          </button>
          <button type="button" className={b.classe || undefined} disabled>
            Désactivé
          </button>
        </div>
      );
  }
}

const CONSIGNE_VRAI: ReadonlyMap<string, string> = new Map(Object.entries({
  selection: "Les onglets de « Mon compte ».",
  champ: "Clique dans le premier champ ; le second est en erreur.",
  pastille: "Les pastilles des listes de devis et de commandes.",
  lien: "Survole le lien.",
  navigation: "Le vrai menu : survole Catalogue ou Commandes.",
}));

function RegleBouton({
  b,
  s,
  c,
  enErreur,
  ouvert,
  poser,
  retablir,
}: {
  b: Bouton;
  s: Surcharges;
  c: Map<string, string>;
  enErreur: Set<string>;
  ouvert: boolean;
  poser: (cle: string, v: string | null) => void;
  retablir: (cles: string[]) => void;
}) {
  const etats = etatsDe(b);
  // Le résumé montre l'état qui se voit : le choisi d'un onglet, la page en cours du menu.
  const vitrine = (etats.find((e) => e.cle === "choisi" || e.cle === "actif") ?? etats[0]).cle;
  const souligne = b.cle === "en-ligne" || b.cle === "lien";
  const clesDe = (etat: string) => PROPRIETES.map((p) => cleBouton(b.cle, etat, p.cle));
  const changees = etats.flatMap((e) => clesDe(e.cle)).filter((k) => s[k] !== undefined);
  const erreurs = etats.flatMap((e) => clesDe(e.cle)).filter((k) => enErreur.has(k)).length;
  const apercuStyle = useApercu();
  return (
    <details
      id={`bouton-${b.cle}`}
      className="mark-bouton"
      open={ouvert || undefined}
      data-erreur={erreurs > 0 || undefined}
      // Sur téléphone, une seule scène : celle où l'élément vit vraiment.
      data-fond={SUR_LA_PAGE.has(b.cle) ? "page" : "carte"}
    >
      <summary>
        <span className="mark-bouton-titre">
          <strong className="mark-h3">{b.nom}</strong>
          <span className="mark-role">{b.usage}</span>
        </span>
        <span className="mark-bouton-resume">
          {changees.length > 0 && (
            <span className="mark-note">{pluriel(changees.length, "changement", "changements")}</span>
          )}
          {erreurs > 0 && <span className="mark-refus">{pluriel(erreurs, "problème", "problèmes")}</span>}
          <span className="mark-scene-fond" aria-hidden style={apercuStyle}>
            <Apercu
              b={b}
              etat={vitrine}
              style={{
                background: `var(${varBouton(b.cle, vitrine, "fond")})`,
                color: `var(${varBouton(b.cle, vitrine, "texte")})`,
                ...(souligne
                  ? {
                      textDecorationColor: `var(${varBouton(b.cle, vitrine, "filet")})`,
                    }
                  : {
                      borderColor: `var(${varBouton(b.cle, vitrine, "filet")})`,
                    }),
              }}
            />
          </span>
        </span>
      </summary>
      <div className="mark-bouton-corps">
        {(b.note || changees.length > 0) && (
          <p className="mark-note">
            {b.note}
            {b.note && changees.length > 0 ? " " : ""}
            {changees.length > 0 && (
              <Retablir quoi={`Rétablir tout « ${minuscule(b.nom)} »`} onClick={() => retablir(changees)} />
            )}
          </p>
        )}
        {(b.section ?? "boutons") === "boutons" && (
          <p className="mark-note">
            Contour au clavier et désactivé : communs à tous les boutons,{" "}
            <a href={`#${ancre(CLE_FOCUS)}`}>réglés plus bas</a>.
          </p>
        )}
        <p className="mark-glisse mark-note">Glisse de côté pour voir les {etats.length + 1} cases.</p>
        <div className="mark-etats">
          {etats.map((e, i) => {
            const texte = teinte(b, e.cle, "texte", c, s);
            // Le pire des deux fonds : une carte, le fond de page.
            const [pire, r] = FONDS_AUTOUR.map(
              (f) => [f, contraste(texte, fondReel(b, e.cle, c, s, f) ?? "")] as const,
            ).reduce((a, x) => (x[1] < a[1] ? x : a));
            const sansFond = valeurBouton(b, e.cle, "fond", s) === TRANSPARENT;
            const apercu: CSSProperties = {
              background: `var(${varBouton(b.cle, e.cle, "fond")})`,
              color: `var(${varBouton(b.cle, e.cle, "texte")})`,
              ...(souligne
                ? {
                    textDecorationLine: "underline",
                    textDecorationColor: `var(${varBouton(b.cle, e.cle, "filet")})`,
                  }
                : { borderColor: `var(${varBouton(b.cle, e.cle, "filet")})` }),
            };
            // Le halo du champ en saisie suit le contour au clavier, comme dans l'outil.
            if (b.cle === "champ" && e.cle === "focus") apercu.boxShadow = "0 0 0 var(--espace-3) var(--mikado-ring)";
            if (b.cle === "champ" && e.cle === "erreur")
              apercu.boxShadow = `0 0 0 var(--espace-1) var(${varBouton(b.cle, e.cle, "filet")})`;
            const precedent = i > 0 && ["survol", "appuye", "actif"].includes(e.cle) ? etats[i - 1] : null;
            const rapport = precedent ? comparer(b, precedent.cle, e.cle, c, s) : "different";
            const changeesEtat = clesDe(e.cle).filter((k) => s[k] !== undefined);
            return (
              <div key={e.cle} className="mark-etat-case" data-change={changeesEtat.length > 0 || undefined}>
                <span className="mark-etat-nom">{e.nom}</span>
                <div className="mark-scene" style={apercuStyle}>
                  <figure className="mark-scene-fond">
                    <Apercu b={b} etat={e.cle} style={apercu} />
                    <figcaption>Sur une carte</figcaption>
                  </figure>
                  <figure className="mark-scene-fond" data-retrait>
                    <Apercu b={b} etat={e.cle} style={apercu} />
                    <figcaption>Sur le fond de page</figcaption>
                  </figure>
                </div>
                {PROPRIETES.map((p) => {
                  const cle = cleBouton(b.cle, e.cle, p.cle);
                  return (
                    <ChoixCouleur
                      key={p.cle}
                      id={ancre(cle)}
                      label={souligne && p.cle === "filet" ? "Souligné" : p.nom}
                      contexte={`${b.nom}, ${minuscule(e.nom)}`}
                      valeur={valeurBouton(b, e.cle, p.cle, s)}
                      change={s[cle] !== undefined}
                      erreur={enErreur.has(cle)}
                      propriete={p.cle}
                      herite={b.cle === "lien" && p.cle === "texte"}
                      onChange={(v) => poser(cle, v)}
                    />
                  );
                })}
                {r < SEUIL ? (
                  <span className="mark-refus">
                    Texte illisible
                    {sansFond ? (pire === "ground" ? " sur le fond de page" : " sur une carte") : ""} : {virgule(r)}{" "}
                    pour 1, il faut {virgule(SEUIL)}
                  </span>
                ) : rapport === "egal" ? (
                  <span className="mark-note">Identique à « {minuscule(precedent!.nom)} » : rien ne bouge.</span>
                ) : rapport === "proche" ? (
                  <span className="mark-attention">Se distingue à peine de « {minuscule(precedent!.nom)} ».</span>
                ) : null}
                <MessagesErreur cles={[cleBouton(b.cle, e.cle, "fond"), cleBouton(b.cle, e.cle, "filet")]} />
                {changeesEtat.length > 0 && (
                  <Retablir quoi="Rétablir cet état" onClick={() => retablir(changeesEtat)} />
                )}
              </div>
            );
          })}
          <div className="mark-etat-case mark-vrai">
            <span className="mark-etat-nom">Dans l'outil</span>
            {/* Les vrais onglets et le vrai menu sont des liens : ici, on les essaie sans quitter la page. */}
            <div
              className="mark-vrai-zone"
              style={apercuStyle}
              onClickCapture={(e) => {
                if (e.target instanceof Element && e.target.closest("a[href]")) e.preventDefault();
              }}
            >
              <VraiComposant b={b} />
            </div>
            <span className="mark-note">
              {CONSIGNE_VRAI.get(b.cle) ??
                "Survole-le ou touche-le, clique, ou atteins-le avec Tab : c'est le vrai bouton de l'outil."}
            </span>
          </div>
        </div>
      </div>
    </details>
  );
}

function Communs({
  s,
  enErreur,
  poser,
}: {
  s: Surcharges;
  enErreur: Set<string>;
  poser: (cle: string, v: string | null) => void;
}) {
  const variantes = BOUTONS.filter((b) => (b.section ?? "boutons") === "boutons");
  const apercu = useApercu();
  return (
    <div className="mark-communs">
      <article className="mark-commun" id={ancre(CLE_FOCUS)} data-erreur={enErreur.has(CLE_FOCUS) || undefined}>
        <h3>{COMMUNS.focus.nom}</h3>
        <p>{COMMUNS.focus.usage}</p>
        <div className="mark-rangee mark-rangee-focus" style={apercu}>
          {variantes.map((b) => (
            <button key={b.cle} type="button" className={`${b.classe} mark-focus`.trim()} tabIndex={-1} aria-hidden>
              {b.nom}
            </button>
          ))}
        </div>
        <ChoixCouleur
          id={`${ancre(CLE_FOCUS)}-choix`}
          label="Couleur"
          contexte={COMMUNS.focus.nom}
          valeur={focus(s)}
          change={s[CLE_FOCUS] !== undefined}
          propriete="filet"
          onChange={(v) => poser(CLE_FOCUS, v)}
        />
        <MessagesErreur cles={[CLE_FOCUS]} />
        {s[CLE_FOCUS] !== undefined && (
          <Retablir code={nomCouleur(COMMUNS.focus.jeton)} onClick={() => poser(CLE_FOCUS, null)} />
        )}
      </article>
      <article className="mark-commun" id={ancre(CLE_DESACTIVE)}>
        <h3>{COMMUNS.desactive.nom}</h3>
        <p>{COMMUNS.desactive.usage}</p>
        <div className="mark-rangee" style={apercu}>
          {variantes.map((b) => (
            <button key={b.cle} type="button" className={b.classe || undefined} disabled aria-hidden>
              {b.nom}
            </button>
          ))}
        </div>
        <label className="mark-choix mark-choix-seul" data-change={s[CLE_DESACTIVE] !== undefined || undefined}>
          <span className="mark-choix-nom">Opacité</span>
          <select
            aria-label={`${COMMUNS.desactive.nom} : opacité`}
            value={desactive(s)}
            onChange={(e) => poser(CLE_DESACTIVE, e.target.value)}
          >
            {OPACITES_DESACTIVE.map((o) => (
              <option key={o.variable} value={o.variable}>
                {lisible(o.variable)}
              </option>
            ))}
          </select>
        </label>
        <MessagesErreur cles={[CLE_DESACTIVE]} />
        {s[CLE_DESACTIVE] !== undefined && (
          <Retablir code={lisible(`--${COMMUNS.desactive.jeton}`)} onClick={() => poser(CLE_DESACTIVE, null)} />
        )}
      </article>
    </div>
  );
}

/** Aperçu d'une mesure sur le vrai élément qu'elle règle. */
function DessinMesure({ m }: { m: Mesure }) {
  const v = `var(--${m.cle})`;
  switch (m.cle) {
    case "font":
      return <span style={{ fontFamily: v }}>{m.exemple}</span>;
    case "graisse-400":
    case "graisse-500":
    case "graisse-600":
      return <span style={{ fontWeight: v }}>{m.exemple}</span>;
    case "control":
    case "compact":
    case "touch":
      return (
        <span className="mark-rangee">
          <button type="button" tabIndex={-1} aria-hidden style={{ minHeight: v, height: v }}>
            Créer un devis
          </button>
          <input readOnly tabIndex={-1} aria-hidden value="Villa Uccle" style={{ minHeight: v, height: v }} />
        </span>
      );
    case "pill":
      return (
        <span className="mark-rangee">
          <button type="button" tabIndex={-1} aria-hidden style={{ borderRadius: v }}>
            Créer un devis
          </button>
          <button type="button" tabIndex={-1} aria-hidden style={{ borderRadius: v }}>
            Annuler
          </button>
        </span>
      );
    case "radius-field":
      return <input readOnly tabIndex={-1} aria-hidden value="Villa Uccle" style={{ borderRadius: v }} />;
    case "radius-card":
      return (
        <span className="mark-carte" style={{ borderRadius: v }}>
          Carte
        </span>
      );
    case "control-pad":
    case "compact-pad":
      return (
        <button type="button" tabIndex={-1} aria-hidden style={{ paddingInline: v }}>
          Créer un devis
        </button>
      );
    case "gutter":
      return (
        <span className="mark-gouttiere">
          <span style={{ width: v }} />
          <span>Contenu de la page</span>
        </span>
      );
    default:
      return m.apercu === "texte" ? (
        <span
          style={{
            fontSize: v,
            fontWeight: m.graisse ? `var(--${m.graisse})` : undefined,
          }}
        >
          {m.exemple}
        </span>
      ) : null;
  }
}

function LigneMesure({ m, s, poser }: { m: Mesure; s: Surcharges; poser: (cle: string, v: string | null) => void }) {
  const cle = cleMesure(m.cle);
  const code = primitiveMesure(m);
  const v = s[cle] ?? code;
  const apercu = useApercu();
  const messages = useContext(Messages);
  return (
    <div
      id={ancre(cle)}
      className="mark-mesure"
      data-change={s[cle] !== undefined || undefined}
      data-erreur={messages.has(cle) || undefined}
    >
      <div className="mark-ligne-texte">
        <strong>{m.nom}</strong>
        {m.note && <span className="mark-role">{m.note}</span>}
        {m.shadcn && (
          <span className="mark-attention">
            À trancher : les composants shadcn/ui utilisent {m.shadcn}, l'outil {lisible(primitiveMesure(m))}.
          </span>
        )}
      </div>
      <div className="mark-dessin" data-apercu={m.apercu} style={apercu}>
        <DessinMesure m={m} />
      </div>
      <div className="mark-valeur">
        <select aria-label={m.nom} value={v} onChange={(e) => poser(cle, e.target.value)}>
          {choixMesure(m).map((o) => (
            <option key={o.variable} value={o.variable}>
              {lisible(o.variable)}
              {o.variable === code ? " (d'origine)" : ""}
            </option>
          ))}
        </select>
        {s[cle] !== undefined && <Retablir code={lisible(code)} onClick={() => poser(cle, null)} />}
        <MessagesErreur cles={[cle]} />
      </div>
    </div>
  );
}

/** Ombres : des vignettes nommées, on clique sur celle qu'on veut. */
function Ombres({ m, s, poser }: { m: Mesure; s: Surcharges; poser: (cle: string, v: string | null) => void }) {
  const cle = cleMesure(m.cle);
  const code = primitiveMesure(m);
  const v = s[cle] ?? code;
  const apercu = useApercu();
  return (
    <fieldset id={ancre(cle)} className="mark-ombres" data-change={s[cle] !== undefined || undefined}>
      <legend>{m.nom}</legend>
      <div className="mark-vignettes" style={apercu}>
        {choixMesure(m).map((o) => (
          <label key={o.variable} className="mark-vignette" data-choisi={o.variable === v || undefined}>
            <input
              type="radio"
              className="visually-hidden"
              name={cle}
              checked={o.variable === v}
              onChange={() => poser(cle, o.variable)}
            />
            <span className="mark-vignette-forme" style={{ boxShadow: `var(${o.variable})` }} />
            <span>
              {lisible(o.variable)}
              {o.variable === code ? " (d'origine)" : ""}
            </span>
          </label>
        ))}
      </div>
      {s[cle] !== undefined && <Retablir code={lisible(code)} onClick={() => poser(cle, null)} />}
    </fieldset>
  );
}

function Cases() {
  return (
    <div className="mark-bloc" style={useApercu()}>
      <h3>Cases et choix</h3>
      <p className="mark-desc">Cochées, elles prennent la couleur d'action. Elles n'ont pas de règle propre.</p>
      <div className="mark-rangee">
        <label className="check">
          <input type="checkbox" defaultChecked /> Case cochée
        </label>
        <label className="check">
          <input type="checkbox" /> Case vide
        </label>
        <label className="check">
          <input type="radio" name="mark-radio" defaultChecked /> Choix retenu
        </label>
        <label className="check">
          <input type="radio" name="mark-radio" /> Autre choix
        </label>
      </div>
    </div>
  );
}

function HorsReglage({ aPart }: { aPart: Record<string, number> }) {
  const ecrans = horsReglesParEcran(aPart);
  return (
    <div className="mark-hors">
      <p className="mark-desc">
        Ces éléments suivent l'outil tel qu'il est programmé. Pour les changer, demande-le à Claude. Une vérification
        automatique empêche d'en ajouter de nouveaux : couleur de bouton, taille de texte, hauteur, marge, arrondi ou
        ombre posés à la main.
      </p>
      <h3>Tailles, marges, arrondis et ombres des anciens écrans</h3>
      <p>
        Les couleurs ci-dessus s'appliquent presque partout (exceptions ci-dessous). Les tailles de texte, les hauteurs
        des boutons et des champs, les marges, les arrondis et les ombres, en partie seulement : beaucoup d'écrans faits
        avant cette page (cartes du catalogue, Mon compte, Marques, listes) gardent les leurs. Tu as demandé que l'outil
        prenne les tailles, marges et arrondis des nouveaux composants (shadcn/ui), seules les couleurs venant de la
        marque : ces écrans les prendront un par un, avec ce passage. Hauteurs des boutons et des champs, marges
        intérieures, arrondis, texte courant et petit texte d'origine sont déjà ceux de shadcn, sauf le texte des
        boutons et la hauteur compacte, marqués « À trancher ». Les titres, la marge de page, la cible au doigt et
        l'ombre des menus sont propres à l'outil : shadcn n'en fixe pas. Les aperçus de cette page montrent les
        composants d'aujourd'hui : ils changeront de forme avec ce passage, pas de couleurs.
      </p>
      <p>
        <strong>À trancher avec toi :</strong> une fois l'outil passé à shadcn, une taille réglée ici doit-elle encore
        s'appliquer à ses composants, ou shadcn garde-t-il toujours les siennes ? Tant que ce n'est pas décidé, une
        taille réglée ici ne touche que les écrans déjà branchés.
      </p>
      <h3>Des boutons qui ne suivent pas encore ces règles</h3>
      <p>
        Des boutons faits avant cette page gardent des couleurs posées à la main : icônes (crayon, corbeille, croix),
        articles des menus déroulants, sélecteur de prix, quantité − +, bouton qui replie le menu, le + du catalogue,
        Agrandir et vignettes des photos, boutons noirs des écrans d'administration, pièces du moodboard, quelques liens
        bleus des pages de connexion et de mot de passe. Le sélecteur de prix et les outils des carnets et des
        moodboards, qu'on enfonce d'un clic, gardent aussi leur propre style.
      </p>
      <details className="mark-fichiers">
        <summary>Écran par écran</summary>
        <ul className="mark-diff">
          {ecrans.map(([e, n]) => (
            <li key={e}>
              <span>{e}</span>
              <span>{pluriel(n, "couleur", "couleurs")}</span>
            </li>
          ))}
        </ul>
      </details>
      <h3>Ce qui reste fixe</h3>
      <ul className="mark-fixes">
        <li>
          Chaque couleur ci-dessus accepte n'importe quel code. Les autres teintes du code (illustrations,
          transparences, anciens écrans) ne se règlent pas ici. Quelques détails gardent une teinte fixe : initiales du
          compte, compteurs des onglets de commandes, vignettes des marques, petits gris de la fiche de devis, barre du
          bas du catalogue, libellés des matières. Dans les PDF, l'en-tête, le pied de page et la page d'acceptation
          ajoutée au devis signé restent en noir et gris fixes.
        </li>
        <li>La hauteur des lignes de texte, l'espace entre les lettres, l'épaisseur des traits.</li>
        <li>
          L'épaisseur (2 px) et l'écart (2 px) du contour qui montre où est le clavier ; seule sa couleur se règle.
        </li>
        <li>Un bouton désactivé garde les couleurs de son bouton ; seule sa transparence se règle.</li>
        <li>
          Les espaces propres à chaque écran (entre deux blocs, autour d'une photo, dans les champs et les cartes) et la
          taille des icônes. Seules la marge des boutons et celle de la page se règlent plus haut, dans Espacements.
        </li>
        <li>
          La vitesse des animations, et les largeurs d'écran où la mise en page passe en tablette ou en téléphone.
        </li>
        <li>
          Les bandeaux de message, les tableaux et les bulles d'aide : ils prennent les couleurs ci-dessus, sans règle à
          eux.
        </li>
      </ul>
    </div>
  );
}

function Historique({
  versions,
  courant,
  enBase,
  charger,
}: {
  versions: Version[];
  courant: Surcharges;
  enBase: number;
  charger: (r: Surcharges) => void;
}) {
  const [tout, setTout] = useState(false);
  const date = (iso: string) =>
    new Date(iso).toLocaleString("fr-BE", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Europe/Brussels",
    });
  // Deux enregistrements identiques qui se suivent n'en font qu'un.
  const uniques = versions.filter(
    (v, i) => i === 0 || JSON.stringify(v.regles) !== JSON.stringify(versions[i - 1].regles),
  );
  const vide = Object.keys(courant).length === 0;
  // Toute version égale à la page est « sur la page », pas seulement la première trouvée.
  const surLaPage = (r: Surcharges) => empreinteClient(r) === empreinteClient(courant);
  const liste = tout ? uniques : uniques.slice(0, 10);
  return (
    <>
      <p className="mark-desc">
        Les derniers enregistrements, trente au plus. « Reprendre » remet une version sur la page ; rien ne change dans
        l'outil avant d'enregistrer.
      </p>
      {(enBase > 0 || !vide) && (
        <div className="mark-rangee">
          <button type="button" disabled={vide} onClick={() => charger({})}>
            {vide ? "Les valeurs d'origine sont sur la page" : "Reprendre les valeurs d'origine"}
          </button>
        </div>
      )}
      {uniques.length === 0 ? (
        <p className="mark-desc">Aucun enregistrement pour l'instant : l'outil suit les valeurs d'origine.</p>
      ) : (
        <ol className="mark-versions">
          {liste.map((v, i) => {
            const avant = uniques[i + 1]?.regles ?? {};
            const diff = [...new Set([...Object.keys(v.regles), ...Object.keys(avant)])].filter(
              (k) => v.regles[k] !== avant[k],
            );
            const cAvant = couleurs(avant);
            const cApres = couleurs(v.regles);
            const ligne = (k: string) => (
              <li key={k}>
                {libelle(k)} : <Valeur v={avant[k] ?? valeurCode(k)} c={cAvant} barre />
                {" → "}
                <Valeur v={v.regles[k] ?? valeurCode(k)} c={cApres} />
              </li>
            );
            return (
              <li key={v.id}>
                <span className="mark-version-qui">
                  <strong>{date(v.le)}</strong>
                  {v.par && <span className="mark-role">{v.par}</span>}
                  {i === 0 && <s-badge tone="success">En service</s-badge>}
                </span>
                <ul className="mark-version-diff">
                  {Object.keys(v.regles).length === 0 && (
                    <li>
                      <strong>Retour aux valeurs d'origine</strong>
                      {diff.length > 0 && ", ce qui a annulé :"}
                    </li>
                  )}
                  {diff.slice(0, 4).map(ligne)}
                  {diff.length > 4 && (
                    <li>
                      <details>
                        <summary>et {pluriel(diff.length - 4, "autre", "autres")}</summary>
                        <ul className="mark-version-diff">{diff.slice(4).map(ligne)}</ul>
                      </details>
                    </li>
                  )}
                </ul>
                <button
                  type="button"
                  className="small"
                  disabled={surLaPage(v.regles)}
                  onClick={() => charger(v.regles)}
                >
                  {surLaPage(v.regles) ? "Sur la page" : "Reprendre"}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {uniques.length > 10 && (
        <button type="button" className="text-button" onClick={() => setTout(!tout)}>
          {tout ? "Voir les dix dernières" : `Voir les ${uniques.length} versions`}
        </button>
      )}
    </>
  );
}

/** Ce qui est enregistré, jamais l'essai en cours : le code reçoit ce que l'outil applique. */
function PourLeCode({ enregistrees, essai }: { enregistrees: Surcharges; essai: number }) {
  const [copie, setCopie] = useState("");
  const n = Object.keys(enregistrees).length;
  const demande = [
    "Reporte dans le code de mikado-b2b les règles du design réglées sur /mark :",
    "mets à jour app/design/jetons.json et app/design/composants.json avec ces valeurs, puis npm run design:jetons et npm run regles:css, et ouvre une PR.",
    "Une fois la PR fusionnée, je reviendrai sur /mark pour ranger ces réglages (bouton « Ranger »).",
    "",
    JSON.stringify(enregistrees, null, 2),
  ].join("\n");
  const { jetons, composants } = useMemo(() => exporter(enregistrees), [enregistrees]);
  const copier = (nom: string, texte: string) => void navigator.clipboard?.writeText(texte).then(() => setCopie(nom));
  const pl = (sing: string, plur: string) => (n > 1 ? plur : sing);
  return (
    <div className="mark-code">
      {essai > 0 && (
        <p className="mark-note">
          {pluriel(essai, "changement à l'essai n'est", "changements à l'essai ne sont")} pas compté
          {essai > 1 ? "s" : ""} ici : enregistre d'abord.
        </p>
      )}
      {n === 0 ? (
        <p className="mark-desc">Rien à reporter : l'outil suit exactement les règles du code.</p>
      ) : (
        <>
          <p>
            <strong>
              {n} {pl("règle réglée", "règles réglées")} ici
            </strong>{" "}
            {pl("s'applique", "s'appliquent")} déjà à l'outil, mais pas encore dans le code. Pour que les prochaines
            modifications du code {pl("la", "les")} respectent, copie la demande et colle-la à Claude dans le projet.
          </p>
          <ul className="mark-diff">
            {Object.keys(enregistrees).map((k) => (
              <li key={k}>
                <span>{libelle(k)}</span>
                <span className="mark-avant">{lisible(valeurCode(k))}</span>
                <span aria-hidden>→</span>
                <strong>{lisible(enregistrees[k])}</strong>
              </li>
            ))}
          </ul>
          <div className="mark-rangee">
            <button type="button" onClick={() => copier("demande", demande)}>
              {copie === "demande" ? "Demande copiée" : "Copier la demande pour Claude"}
            </button>
          </div>
        </>
      )}
      <details className="mark-fichiers">
        <summary>Fichiers complets, pour un développeur</summary>
        <div className="mark-rangee">
          <button
            type="button"
            className="small"
            onClick={() => copier("jetons", JSON.stringify(jetons, null, 2) + "\n")}
          >
            {copie === "jetons" ? "Copié" : "Copier app/design/jetons.json"}
          </button>
          <button
            type="button"
            className="small"
            onClick={() => copier("composants", JSON.stringify(composants, null, 2) + "\n")}
          >
            {copie === "composants" ? "Copié" : "Copier app/design/composants.json"}
          </button>
        </div>
      </details>
    </div>
  );
}
