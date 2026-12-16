import { StatusBadge } from "~/components/StatusBadge";
import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { z } from "zod";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useSearchParams,
  type ShouldRevalidateFunctionArgs,
  useBlocker,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import markCss from "../styles/mark.css?url";
import { context, requireAdmin } from "../services/context.server";
import {
  applicables,
  empreinte,
  enregistrer,
  historique,
  surcharges,
  type Version,
} from "../services/regles.server";
import { pageTitle } from "../domain/brand";
import { proSystem, readWebSystem, tokenGroups, type BrandSystem } from "../domain/brand-system";
import { DesignReview } from "../components/DesignReview";
import { MarkModal } from "../components/MarkModal";
import { Checkbox } from "../components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "../components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Champ } from "../components/form/Champ";
import {
  BOUTONS,
  CLE_DESACTIVE,
  CLE_FOCUS,
  COMMUNS,
  FIXES,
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
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";

/**
 * Règles du design (Cyril, 14/12/2026) : la page où se lisent et se fixent
 * les couleurs, les boutons, la typographie, les tailles et les ombres de
 * tout l'outil. Réservée au compte Mikado Deco. Ce qui s'enregistre ici
 * s'applique partout (root.tsx) ; « Export » le reporte dans app/design/.
 */
export const meta = () => [{ title: pageTitle("Identité visuelle") }];
export const links = () => [{ rel: "stylesheet", href: markCss }];

const Gallery = lazy(() => import("../components/shadcn-gallery/Gallery"));

export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname &&
    ["brand", "composant"].some(key => currentUrl.searchParams.get(key) !== nextUrl.searchParams.get(key))) return false;
  return defaultShouldRevalidate;
}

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
    rapport: (await import("virtual:mikado-design")).default,
    site: readWebSystem((await import("../data/site-brand.json")).default),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  if (new URL(request.url).searchParams.get("brand") === "web") {
    throw new Response("Le site est en lecture seule.", { status: 405 });
  }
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
  const { refus } = await enregistrer(brutes, par, String(form.get("base") ?? ""));
  if (refus.length) return { ok: false, refus };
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
  ["hors", "Composants shadcn"],
  ["couleurs", "Couleurs"],
  ["boutons", "Boutons"],
  ["composants", "Champs et états"],
  ["typographie", "Typographie"],
  ["tailles", "Tailles et arrondis"],
  ["espacements", "Espacements"],
  ["ombres", "Ombres"],
  ["lisibilite", "Lisibilité"],
  ["fixes", "Règles communes"],
  ["historique", "Historique"],
  ["code", "Export"],
] as const;

const ID_MESURES: ReadonlyMap<string, string> = new Map(Object.entries({
  Typographie: "typographie",
  "Tailles et arrondis": "tailles",
  Espacements: "espacements",
  Ombres: "ombres",
}));

const DESCRIPTIONS: ReadonlyMap<string, string> = new Map(Object.entries({
  Marque: "La couleur d’action s’applique aux boutons et aux sélections.",
  Fonds: "Pages, cartes et menus.",
  "Fonds accentués": "Chaque fond est associé à une couleur de texte.",
  Textes: "Titres, texte et légendes.",
  Bordures: "Champs, cartes et séparateurs.",
  "Devis et PDF": "Devis, présentations et fiches fournisseur.",
  États: "Erreur, réussite, avertissement et information.",
  Typographie: "Tailles et graisses par usage.",
  "Tailles et arrondis": "Hauteurs et rayons.",
  Espacements: "Marges des pages et des boutons.",
  Ombres: "Menus et fenêtres.",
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
  const { enregistrees, versions, base, ecartees, aucune, rapport, site } = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const web = params.get("brand") === "web";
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

  const [actif, aller] = useSectionActive(web);
  const system = useMemo(() => web ? site : proSystem(rapport, s, refus.length), [web, site, rapport, s, refus]);
  const webTokens = tokenGroups.map(([group, id, label]) => ({
    id, label, tokens: site.tokens.filter((t) => t.group === group && voit(label, t.name, t.value, group)),
  }));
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
      m.shadcn ? "shadcn" : undefined,
      m.cle.startsWith("t-") || m.cle.endsWith("-font") ? "taille texte police" : undefined,
      m.cle.endsWith("-pad") ? "padding" : undefined,
    ),
  );
  const fixesVues = voit("Règles communes", SYNONYMES.fixes) ? FIXES : FIXES.filter((f) => voit(f.regle));
  const vues = new Map<string, boolean>(Object.entries({
    couleurs: jetonsVus.length > 0,
    boutons: boutons.length > 0 || voitCommuns,
    composants: autres.length > 0 || voitCases,
    lisibilite: voit("Lisibilité", SYNONYMES.lisibilite),
    fixes: fixesVues.length > 0,
    hors: voit("Composants shadcn Tailwind Radix contrôle lint usages", ...rapport.composants.map((c) => c.nom), SYNONYMES.hors) || rapport.composants.some((c) => c.fichiers.some((f) => f.toLowerCase().includes(n))),
    historique: voit("Historique", SYNONYMES.historique),
    code: voit("Export", SYNONYMES.code),
  }));
  for (const g of GROUPES_MESURES) vues.set(ID_MESURES.get(g) ?? g, mesuresVues.some((m) => m.groupe === g));
  if (web) {
    vues.clear();
    vues.set("hors", voit("Composants site web usages contrôle lint", ...site.components.flatMap((item) => [item.name, item.source, item.selector, ...item.files])));
    for (const {id,tokens} of webTokens) vues.set(id, tokens.length > 0);
    vues.set("code", voit("Export", SYNONYMES.code));
  }
  const trouvees = [...vues.values()].filter(Boolean).length;
  const rien = !!n && ![...vues.values()].some(Boolean);
  const composant = params.get("composant");
  if (!web && composant) {
    const loading = <main className="p-8" role="status">Composants…</main>;
    if (!mounted) return loading;
    return (
      <Suspense fallback={loading}>
        <Gallery
          current={composant}
          choose={(id) => {
            if (id !== composant) setParams({ composant: id }, { preventScrollReset: true });
          }}
          draft={style}
          back={<Button asChild size="sm" variant="ghost">
            <Link to="/mark" aria-label="Identité visuelle">←<span className="hidden sm:inline-block">Identité</span></Link>
          </Button>}
        />
      </Suspense>
    );
  }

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
                <h1>Identité visuelle</h1>
                <ToggleGroup
                  type="single"
                  spacing={1}
                  aria-label="Identité à consulter"
                  value={system.id}
                  className="max-w-full flex-wrap sm:flex-nowrap"
                  onValueChange={(id) => {
                    if (!id || id === system.id) return;
                    setQ("");
                    setParams(id === "web" ? { brand: "web" } : {}, { preventScrollReset: true });
                  }}
                >
                  <ToggleGroupItem value="pro" className="px-2 text-xs sm:text-sm">Mikado Pro</ToggleGroupItem>
                  <ToggleGroupItem value="web" className="px-2 text-xs sm:text-sm">Site web</ToggleGroupItem>
                </ToggleGroup>
                {web && <p className="mt-2 text-xs text-muted-foreground">Lecture seule</p>}
                {!web && modifie && <p className="mark-legende">
                  <span data-change>Modifié</span>
                  {!!refus.length && <span data-erreur>À corriger</span>}
                </p>}
              </div>
              <label className="mark-recherche">
                <span className="visually-hidden">Chercher une règle</span>
                <Input
                  type="search"
                  placeholder="Règle ou composant…"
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
                {id === "hors" && web ? "Composants du site" : nom}
              </a>
            ]))}
          </nav>

          <main className="mark-corps">
            {!web && (ecartees.length > 0 || aucune) && (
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
            {!web && recopiees.length > 0 && !modifie && (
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
                <Button variant="secondary" size="sm" type="submit">
                  Ranger
                </Button>
              </Form>
            )}
            {!web && enBase > 0 && !modifie && (
              <div className="mark-bandeau" role="status">
                <strong>
                  {pluriel(enBase, "réglage fait ici s'applique", "réglages faits ici s'appliquent")} déjà à l'outil
                </strong>
                , mais {enBase > 1 ? "ils ne sont" : "il n'est"} pas encore recopié{enBase > 1 ? "s" : ""} dans le code.
                <a href="#code">Exporter les règles</a>
              </div>
            )}
            {rien ? (
              <p className="mark-desc mark-vide" role="status">
                Aucune règle ne correspond à « {q.trim()} ».{" "}
                <Button variant="link" type="button" onClick={() => setQ("")}>
                  Tout afficher
                </Button>{" "}
              </p>
            ) : (
              !!n && (
                <p className="mark-desc mark-compte" role="status">
                  {pluriel(trouvees, "section", "sections")}{" "}
                  <Button variant="link" type="button" onClick={() => setQ("")}>
                    Tout afficher
                  </Button>
                </p>
              )
            )}

            {vues.get("hors") && (
              <Section id="hors" titre={web ? "Composants du site" : "Composants shadcn"}>
                <DesignReview system={system} apercu={web ? {} : style} recherche={n} />
              </Section>
            )}
            {web && webTokens.map(({id, label, tokens}) => tokens.length > 0 && (
              <Section key={id} id={id} titre={label}>
                <ul className="m-0 grid min-w-0 list-none grid-cols-1 gap-4 p-0 lg:grid-cols-2">
                  {tokens.map(({group, name, value, uses}) => (
                    <li className="flex min-w-0 items-center gap-3 wrap-anywhere" key={name}>
                      {group === "colors" && <span aria-hidden className="size-10 shrink-0 rounded-md" style={{ backgroundColor: value }} />}
                      <div className="min-w-0">
                        <span className="block text-sm font-medium">{name}</span>
                        <span className="block text-xs text-muted-foreground">{value} · {pluriel(uses, "usage", "usages")}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </Section>
            ))}
            {!web && vues.get("couleurs") && (
              <Section id="couleurs" titre="Couleurs">
                <label className="check mark-recalcul">
                  <Checkbox checked={recalculer} onCheckedChange={(v) => setRecalculer(v === true)} />
                  Adapter les nuances automatiquement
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

            {vues.get("boutons") && (
              <Section id="boutons" titre="Boutons">
                <p className="mark-desc">
                  Un contraste insuffisant bloque l’enregistrement.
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

            {vues.get("composants") && (
              <Section id="composants" titre="Champs et états">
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
                {voitCases && <a href="#hors">Cases et choix</a>}
              </Section>
            )}

            {!web && GROUPES_MESURES.map((g) => {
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
              <Section id="fixes" titre="Règles communes">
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

            {vues.get("historique") && (
              <Section id="historique" titre="Historique">
                <Historique versions={versions} courant={s} enBase={enBase} charger={(r) => setS(r)} />
              </Section>
            )}

            {vues.get("code") && (
              <Section id="code" titre="Export">
                <ExportProfile system={system} />
                {!web && <PourLeCode enregistrees={aReporter} essai={changements.length} />}
              </Section>
            )}
          </main>

          {!web && <Form
            method="post"
            id="appliquer-regles" className="mark-barre"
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
                <span className="mark-ok">Enregistré</span>
              ) : null}
            </div>
            {modifie && (
              <>
                <Button variant="secondary"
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
                </Button>
                <Button
                  type="button"
                  disabled={refus.length > 0}
                  onClick={() => setConfirmer(true)}
                >
                  Enregistrer…
                </Button>
              </>
            )}
            <Fenetre ouverte={confirmer && modifie} fermer={() => setConfirmer(false)} titre="Appliquer ces règles ?">
              <p className="mark-desc">
                Les changements s’appliquent à Mikado Pro et aux prochains PDF. Les PDF déjà publiés restent inchangés.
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
                <Button variant="secondary" type="button" onClick={() => setConfirmer(false)}>
                  Annuler
                </Button>
                <Button type="submit" form="appliquer-regles" disabled={nav.state !== "idle"}>
                  {nav.state === "submitting" ? "Enregistrement…" : "Appliquer"}
                </Button>
              </div>
            </Fenetre>
          </Form>}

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
              <Button variant="secondary" type="button" onClick={() => blocage.reset?.()}>
                Rester
              </Button>
              <Button variant="destructive" type="button" onClick={() => blocage.proceed?.()}>
                Quitter sans enregistrer
              </Button>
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
function useSectionActive(web: boolean): [string, (id: string) => void] {
  const [actif, setActif] = useState<string>(SECTIONS[0][0]);
  const impose = useRef<{ id: string; jusqua: number } | null>(null);
  useEffect(() => {
    impose.current = null;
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
  }, [web]);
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
  return ouverte ? <MarkModal title={titre} onClose={fermer}>{children}</MarkModal> : null;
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
      <Button variant="link" type="button" onClick={onClick}>
        {quoi}
      </Button>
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
      <Input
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
      <NativeSelect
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
      </NativeSelect>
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

const variante = (cle: string) => {
  switch (cle) {
    case "principal": return "default";
    case "tertiaire": return "ghost";
    case "en-ligne": return "link";
    case "danger": return "destructive";
    default: return "secondary";
  }
};

function Apercu({ b, etat, style }: { b: Bouton; etat: string; style: CSSProperties }) {
  switch (b.cle) {
    case "selection":
      return (
        <span className="mark-faux-onglet" style={style}>
          {etat === "choisi" ? "Choisi" : "Autre choix"}
        </span>
      );
    case "champ":
      return <span className="mark-faux-champ flex h-9 items-center rounded-md px-3 text-sm" style={style}>Villa Uccle</span>;
    case "pastille": {
      const nom = etatsDe(b).find((e) => e.cle === etat)?.nom ?? b.nom;
      return (
        <span className="badge" style={style}>
          {nom}
        </span>
      );
    }
    case "navigation":
      return (
        <span className="mark-faux-nav" style={style}>
          Devis
        </span>
      );
    case "lien":
      return (
        <span className="mark-faux-lien">
          Voir le{" "}
          <span className="underline" style={style}>devis signé</span>
        </span>
      );
    default:
      return (
        <Button asChild variant={variante(b.cle)} style={style}>
          <span>{b.nom}</span>
        </Button>
      );
  }
}

/** Le vrai composant, sans style ajouté : il suit la règle comme partout dans l'outil. */
function VraiComposant({ b }: { b: Bouton }) {
  switch (b.cle) {
    case "selection":
      return <ToggleGroup type="single" defaultValue="bureau" aria-label="Compte">
        <ToggleGroupItem value="profil">Profil</ToggleGroupItem>
        <ToggleGroupItem value="bureau">Bureau</ToggleGroupItem>
      </ToggleGroup>;
    case "champ":
      return (
        <div className="mark-vrais-champs">
          <Champ label="Nom du client">
            <Input defaultValue="Villa Uccle" />
          </Champ>
          <Champ label="Adresse e-mail" erreur="Cette adresse n'a pas de @.">
            <Input defaultValue="client.be" />
          </Champ>
        </div>
      );
    case "pastille":
      return (
        <div className="mark-rangee">
          <StatusBadge>Brouillon</StatusBadge>
          <StatusBadge tone="success">Accepté</StatusBadge>
          <StatusBadge tone="warning">À vérifier</StatusBadge>
          <StatusBadge tone="critical">Refusé</StatusBadge>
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
          <Button type="button" variant={variante(b.cle)}>
            {b.nom}
          </Button>
          <Button type="button" variant={variante(b.cle)} disabled>
            Désactivé
          </Button>
        </div>
      );
  }
}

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
        <p className="mark-glisse mark-note">{etats.length + 1} états</p>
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
          <div className="mark-etat-case">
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
            <Button key={b.cle} type="button" variant={variante(b.cle)} className="mark-focus" tabIndex={-1} aria-hidden>
              {b.nom}
            </Button>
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
            <Button key={b.cle} type="button" variant={variante(b.cle)} disabled aria-hidden>
              {b.nom}
            </Button>
          ))}
        </div>
        <label className="mark-choix mark-choix-seul" data-change={s[CLE_DESACTIVE] !== undefined || undefined}>
          <span className="mark-choix-nom">Opacité</span>
          <NativeSelect
            aria-label={`${COMMUNS.desactive.nom} : opacité`}
            value={desactive(s)}
            onChange={(e) => poser(CLE_DESACTIVE, e.target.value)}
          >
            {OPACITES_DESACTIVE.map((o) => (
              <option key={o.variable} value={o.variable}>
                {lisible(o.variable)}
              </option>
            ))}
          </NativeSelect>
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
          <Button variant="secondary" type="button" tabIndex={-1} aria-hidden style={{ minHeight: v, height: v }}>
            Créer un devis
          </Button>
          <Input readOnly tabIndex={-1} aria-hidden value="Villa Uccle" style={{ minHeight: v, height: v }} />
        </span>
      );
    case "pill":
      return (
        <span className="mark-rangee">
          <Button variant="secondary" type="button" tabIndex={-1} aria-hidden style={{ borderRadius: v }}>
            Créer un devis
          </Button>
          <Button variant="secondary" type="button" tabIndex={-1} aria-hidden style={{ borderRadius: v }}>
            Annuler
          </Button>
        </span>
      );
    case "radius-field":
      return <Input readOnly tabIndex={-1} aria-hidden value="Villa Uccle" style={{ borderRadius: v }} />;
    case "radius-card":
      return (
        <span className="mark-carte" style={{ borderRadius: v }}>
          Carte
        </span>
      );
    case "control-pad":
    case "compact-pad":
      return (
        <Button variant="secondary" type="button" tabIndex={-1} aria-hidden style={{ paddingInline: v }}>
          Créer un devis
        </Button>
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
      </div>
      <div className="mark-dessin" data-apercu={m.apercu} style={apercu}>
        <DessinMesure m={m} />
      </div>
      <div className="mark-valeur">
        <NativeSelect aria-label={m.nom} value={v} onChange={(e) => poser(cle, e.target.value)}>
          {choixMesure(m).map((o) => (
            <option key={o.variable} value={o.variable}>
              {lisible(o.variable)}
              {o.variable === code ? " (d'origine)" : ""}
            </option>
          ))}
        </NativeSelect>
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
      <RadioGroup className="mark-vignettes" aria-label={m.nom} value={v} onValueChange={(valeur) => poser(cle, valeur)} style={apercu}>
        {choixMesure(m).map((o) => (
          <label key={o.variable} className="mark-vignette" data-choisi={o.variable === v || undefined}>
            <RadioGroupItem value={o.variable} />
            <span className="mark-vignette-forme" style={{ boxShadow: `var(${o.variable})` }} />
            <span>
              {lisible(o.variable)}
              {o.variable === code ? " (d'origine)" : ""}
            </span>
          </label>
        ))}
      </RadioGroup>
      {s[cle] !== undefined && <Retablir code={lisible(code)} onClick={() => poser(cle, null)} />}
    </fieldset>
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
          <Button variant="secondary" type="button" disabled={vide} onClick={() => charger({})}>
            {vide ? "Les valeurs d'origine sont sur la page" : "Reprendre les valeurs d'origine"}
          </Button>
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
                  {i === 0 && <StatusBadge tone="success">En service</StatusBadge>}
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
                <Button variant="secondary" size="sm"
                  type="button"
                  disabled={surLaPage(v.regles)}
                  onClick={() => charger(v.regles)}
                >
                  {surLaPage(v.regles) ? "Sur la page" : "Reprendre"}
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      {uniques.length > 10 && (
        <Button variant="link" type="button" onClick={() => setTout(!tout)}>
          {tout ? "Voir les dix dernières" : `Voir les ${uniques.length} versions`}
        </Button>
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
        <p className="mark-desc">Les règles sont à jour.</p>
      ) : (
        <>
          <p>
            <strong>
              {n} {pl("règle réglée", "règles réglées")} ici
            </strong>{" "}
            {pl("s'applique", "s'appliquent")} déjà à l'outil, mais pas encore dans le code. Copie les modifications pour les intégrer au projet.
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
            <Button variant="secondary" type="button" onClick={() => copier("demande", demande)}>
              {copie === "demande" ? "Demande copiée" : "Copier les modifications"}
            </Button>
          </div>
        </>
      )}
      <details className="mark-fichiers">
        <summary>Fichiers JSON</summary>
        <div className="mark-rangee">
          <Button variant="secondary" size="sm"
            type="button"
            onClick={() => copier("jetons", JSON.stringify(jetons, null, 2) + "\n")}
          >
            {copie === "jetons" ? "Copié" : "Copier app/design/jetons.json"}
          </Button>
          <Button variant="secondary" size="sm"
            type="button"
            onClick={() => copier("composants", JSON.stringify(composants, null, 2) + "\n")}
          >
            {copie === "composants" ? "Copié" : "Copier app/design/composants.json"}
          </Button>
        </div>
      </details>
    </div>
  );
}

function ExportProfile({ system }: { system: BrandSystem }) {
  const json = JSON.stringify(system, null, 2);
  return (
    <Button asChild variant="secondary" className="w-fit">
      <a href={`data:application/json;charset=utf-8,${encodeURIComponent(json)}`} download={`mikado-${system.id}.json`}>Télécharger le profil JSON</a>
    </Button>
  );
}
