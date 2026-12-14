import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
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
import { emplois, enregistrer, historique, surcharges, type Version } from "../services/regles.server";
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
  GROUPES,
  GROUPES_MESURES,
  HERITE,
  JETONS,
  MESURES,
  OPACITES,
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
  libelle,
  liees,
  lisible,
  minuscule,
  nomCouleur,
  nuances,
  primitiveMesure,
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
  return { enregistrees, versions, emplois: emplois() };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await request.formData();
  let brutes: Surcharges;
  try {
    const v = JSON.parse(String(form.get("regles") ?? "{}"));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    brutes = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)]));
  } catch {
    return { ok: false, refus: [{ cle: "", message: "Envoi illisible : recharge la page." }] };
  }
  const par = c.user?.email ?? c.actor;
  const { refus, avant, apres } = await enregistrer(brutes, par);
  if (refus.length) return { ok: false, refus };
  // Avant et après en entier : l'historique de /mark permet d'y revenir.
  await audit({
    kind: "design.regles",
    actor: par,
    detail: { avant: JSON.stringify(avant), apres: JSON.stringify(apres) },
  });
  return { ok: true, refus: [] as Constat[] };
}


const SECTIONS = [
  ["couleurs", "Couleurs"],
  ["boutons", "Boutons"],
  ["composants", "Champs, pastilles, liens"],
  ["typographie", "Typographie"],
  ["tailles", "Tailles et rayons"],
  ["espacements", "Espacements"],
  ["ombres", "Ombres"],
  ["lisibilite", "Lisibilité"],
  ["fixes", "Règles fixes"],
  ["historique", "Historique"],
  ["code", "Pour le code"],
] as const;

const ID_MESURES: Record<string, string> = {
  Typographie: "typographie",
  "Tailles et rayons": "tailles",
  Espacements: "espacements",
  Ombres: "ombres",
};

const DESCRIPTIONS: Record<string, string> = {
  Marque: "Le bleu Mikado dit ce qu'on peut faire. Il ne sert qu'aux actions.",
  Fonds: "Les surfaces sur lesquelles tout se pose.",
  "Fonds accentués": "Un fond teinté porte toujours sa propre encre : le carré « Aa » montre le couple.",
  Encre: "L'encre dit où l'on est : texte, onglet ou filtre choisis.",
  Filets: "Bordures et séparations.",
  États: "Une couleur par message : erreur, réussite, avertissement, information.",
  Typographie: "Une police pour tout l'outil, et une taille par rôle.",
  "Tailles et rayons": "Hauteurs des commandes et arrondis des formes, montrés sur les vrais éléments.",
  Espacements: "Marges intérieures des boutons et marge de la page.",
  Ombres: "Seuls les menus, fenêtres et pastilles flottent. Clique sur une ombre pour la choisir.",
};

/** Mots que la recherche comprend en plus des noms affichés. */
const SYNONYMES: Record<string, string> = {
  couleurs: "couleur color fond background encre texte bordure filet brand marque",
  composants: "champ input formulaire pastille badge statut lien link onglet tab sélection case checkbox radio",
  lisibilite: "lisible contraste contrast accessibilité wcag",
  fixes: "fixe toujours interdit contrôle règle",
  historique: "historique version restaurer annuler revenir",
  code: "code export fichier json claude développeur",
};

/** Ancre d'une règle, pour aller à elle depuis la liste des problèmes. */
const ancre = (cle: string) => `regle-${cle.replace(/[^\w-]/g, "-")}`;

/** Sans accents ni majuscules : « survol » trouve « Survol », « etat » trouve « état ». */
const plat = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const tech = (variable: string, n: number | undefined) =>
  n === undefined ? variable : `${variable}, citée ${n} fois dans les feuilles de style`;

const pluriel = (n: number, sing: string, plur: string) => `${n} ${n > 1 ? plur : sing}`;

export default function Mark() {
  const { enregistrees, versions, emplois: usages } = useLoaderData<typeof loader>();
  const resultat = useActionData<typeof action>();
  const nav = useNavigation();
  const [s, setS] = useState<Surcharges>(enregistrees);
  const [q, setQ] = useState("");
  const [confirmer, setConfirmer] = useState(false);
  const [recalculer, setRecalculer] = useState(true);
  // Après un enregistrement, la page repart des valeurs en base.
  useEffect(() => {
    setS(enregistrees);
    setConfirmer(false);
  }, [enregistrees]);

  const c = useMemo(() => couleurs(s), [s]);
  const avant = useMemo(() => couleurs(enregistrees), [enregistrees]);
  const refus = useMemo(() => constats(s), [s]);
  const enErreur = useMemo(() => new Set(refus.map((r) => r.cle)), [refus]);
  const style = useMemo(() => styleApercu(s) as CSSProperties, [s]);

  const cles = [...new Set([...Object.keys(s), ...Object.keys(enregistrees)])];
  const changements = cles.filter((k) => s[k] !== enregistrees[k]);
  const modifie = changements.length > 0;
  const enBase = Object.keys(enregistrees).length;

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
  const voit = (...textes: (string | undefined)[]) => !n || textes.some((t) => t && plat(t).includes(n));
  const voitBouton = (b: Bouton) =>
    voit(
      b.nom,
      b.usage,
      b.alias,
      b.classe,
      b.section === "boutons" ? "bouton button" : undefined,
      ...etatsDe(b).flatMap((e) => [e.nom, e.alias]),
      ...PROPRIETES.map((p) => p.nom),
      "fond texte bordure background color border",
    );

  const boutons = BOUTONS.filter((b) => (b.section ?? "boutons") === "boutons" && voitBouton(b));
  const autres = BOUTONS.filter((b) => b.section === "composants" && voitBouton(b));
  const voitCommuns = voit("focus", "clavier", "tab", "désactivé", "disabled", "opacité", COMMUNS.focus.nom);
  const voitCases = voit(SYNONYMES.composants, "case cochée choix");

  const [actif, aller] = useSectionActive();
  const rien = !!n && !contient(n);

  function contient(x: string) {
    return (
      JETONS.some((j) => voit(j.nom, j.role, j.cle, j.groupe)) ||
      boutons.length + autres.length > 0 ||
      voitCommuns ||
      MESURES.some((m) => voit(m.nom, m.note, m.cle, m.groupe)) ||
      Object.values(SYNONYMES).some((t) => plat(t).includes(x)) ||
      FIXES.some((f) => voit(f.regle))
    );
  }

  return (
    <div className="mark" style={style}>
      <header className="mark-tete">
        <Link to="/app" className="mark-retour">
          ← Retour à l'outil
        </Link>
        <div className="mark-tete-ligne">
          <div>
            <h1>Règles du design</h1>
            <p className="mark-chapeau">
              Change une valeur pour la voir ici. Enregistre pour l'appliquer à tout Mikado Pro.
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
        {SECTIONS.map(([id, nom]) => (
          <a
            key={id}
            href={`#${id}`}
            data-section={id}
            aria-current={actif === id ? "true" : undefined}
            onClick={() => aller(id)}
          >
            {nom}
          </a>
        ))}
      </nav>

      <main className="mark-corps">
        {enBase > 0 && !modifie && (
          <div className="mark-bandeau" role="status">
            <strong>
              {pluriel(enBase, "règle réglée ici n'est", "règles réglées ici ne sont")} pas encore dans le code.
            </strong>{" "}
            L'outil {enBase > 1 ? "les" : "l'"}applique déjà, mais les contrôles des PR comparent encore avec
            l'ancienne valeur. <a href="#code">Voir quoi reporter</a>
          </div>
        )}
        {rien && <p className="mark-desc mark-vide">Aucune règle ne correspond à « {q.trim()} ».</p>}

        {JETONS.some((j) => voit(j.nom, j.role, j.cle, j.groupe, SYNONYMES.couleurs)) && (
          <Section id="couleurs" titre="Couleurs">
            <label className="check mark-recalcul">
              <input type="checkbox" checked={recalculer} onChange={(e) => setRecalculer(e.target.checked)} />
              Quand je change une couleur, ses nuances suivent (survol, appuyé, fond doux, bordure)
            </label>
            {GROUPES.map((g) => {
              const liste = JETONS.filter((j) => j.groupe === g && voit(j.nom, j.role, j.cle, g, SYNONYMES.couleurs));
              if (!liste.length) return null;
              return (
                <div key={g} className="mark-groupe">
                  <h3>{g}</h3>
                  <p className="mark-desc">{DESCRIPTIONS[g]}</p>
                  <div className="mark-lignes">
                    {liste.map((j) => (
                      <LigneCouleur
                        key={j.cle}
                        j={j}
                        s={s}
                        c={c}
                        erreur={enErreur.has(cleJeton(j.cle))}
                        emplois={usages[j.variable]}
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
              Chaque case se choisit parmi les couleurs ci-dessus, jamais une couleur libre. Un texte illisible sur son
              fond bloque l'enregistrement.
            </p>
            {boutons.map((b) => (
              <RegleBouton
                key={b.cle}
                b={b}
                s={s}
                c={c}
                enErreur={enErreur}
                ouvert={b.cle === "principal" || !!n}
                emplois={usages[`bouton:${b.cle}`]}
                poser={poser}
                retablir={retablir}
              />
            ))}
            {voitCommuns && <Communs s={s} c={c} enErreur={enErreur} poser={poser} />}
          </Section>
        )}

        {(autres.length > 0 || voitCases) && (
          <Section id="composants" titre="Champs, pastilles, liens">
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
                emplois={usages[`bouton:${b.cle}`]}
                poser={poser}
                retablir={retablir}
              />
            ))}
            {voitCases && <Cases />}
          </Section>
        )}

        {GROUPES_MESURES.map((g) => {
          const liste = MESURES.filter((m) => m.groupe === g && voit(m.nom, m.note, m.cle, g));
          if (!liste.length) return null;
          return (
            <Section key={g} id={ID_MESURES[g] ?? g} titre={g}>
              <p className="mark-desc">{DESCRIPTIONS[g]}</p>
              <div className="mark-mesures">
                {liste.map((m) =>
                  m.apercu === "ombre" ? (
                    <Ombres key={m.cle} m={m} s={s} emplois={usages[`--${m.cle}`]} poser={poser} />
                  ) : (
                    <LigneMesure key={m.cle} m={m} s={s} emplois={usages[`--${m.cle}`]} poser={poser} />
                  ),
                )}
              </div>
            </Section>
          );
        })}

        {voit("Lisibilité", SYNONYMES.lisibilite) && (
          <Section id="lisibilite" titre="Lisibilité">
            <p className="mark-desc">
              Chaque texte doit se lire sur son fond : {virgule(SEUIL)} pour 1 au moins. Ces couples sont vérifiés à
              chaque enregistrement.
            </p>
            <div className="mark-paires">
              {PAIRES.map(([encre, fond]) => {
                const r = contraste(c.get(encre) ?? "", c.get(fond) ?? "");
                return (
                  <div
                    key={`${encre}-${fond}`}
                    className="mark-paire"
                    data-erreur={r < SEUIL || undefined}
                    style={{ background: `var(--${fond})`, color: `var(--${encre})` }}
                  >
                    <strong>{nomCouleur(encre)}</strong>
                    <span>sur {minuscule(nomCouleur(fond))}</span>
                    <span className="mark-ratio">{r < SEUIL ? `Illisible : ${virgule(r)} pour 1` : `${virgule(r)} pour 1`}</span>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {voit("Règles fixes", SYNONYMES.fixes, ...FIXES.map((f) => f.regle)) && (
          <Section id="fixes" titre="Règles fixes">
            <p className="mark-desc">
              Elles ne se règlent pas : le contrôle de chaque PR les impose à tout le code, et refuse ce qui les enfreint.
            </p>
            <ul className="mark-fixes">
              {FIXES.map((f) => (
                <li key={f.controle} title={`Contrôle : ${f.controle}`}>
                  {f.regle}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {voit("Historique", SYNONYMES.historique) && (
          <Section id="historique" titre="Historique">
            <Historique versions={versions} courant={s} enBase={enBase} charger={(r) => setS(r)} />
          </Section>
        )}

        {voit("Pour le code", SYNONYMES.code) && (
          <Section id="code" titre="Pour le code">
            <PourLeCode enregistrees={enregistrees} s={s} />
          </Section>
        )}
      </main>

      <Form method="post" className="mark-barre" aria-live="polite">
        <input type="hidden" name="regles" value={JSON.stringify(s)} />
        <div className="mark-etat">
          {refus.length > 0 ? (
            <Problemes refus={refus} />
          ) : resultat && !resultat.ok ? (
            <span className="mark-refus">{resultat.refus[0]?.message}</span>
          ) : modifie ? (
            <span>
              <strong>{pluriel(changements.length, "changement", "changements")}</strong> à l'essai sur cette page. Le
              reste de l'outil ne change qu'à l'enregistrement.
            </span>
          ) : resultat?.ok ? (
            <span className="mark-ok">Enregistré : tout l'outil suit ces règles.</span>
          ) : (
            <span>Tout l'outil suit ces règles.</span>
          )}
        </div>
        {modifie && (
          <>
            <button type="button" onClick={() => setS(enregistrees)}>
              Annuler les changements
            </button>
            <button type="button" className="primary" disabled={refus.length > 0} onClick={() => setConfirmer(true)}>
              Enregistrer…
            </button>
          </>
        )}
        <Fenetre ouverte={confirmer && modifie} fermer={() => setConfirmer(false)} titre="Appliquer à tout l'outil ?">
          <p className="mark-desc">
            {changements.length > 1 ? "Ces règles changent" : "Cette règle change"} sur tous les écrans de Mikado Pro,
            tout de suite. L'historique permet d'y revenir.
          </p>
          <ul className="mark-diff">
            {changements.map((k) => (
              <li key={k}>
                <span>{libelle(k)}</span>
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
              {nav.state === "submitting" ? "Enregistrement…" : "Appliquer à tout l'outil"}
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
          {changements.length > 1 ? "s" : ""}. En quittant, tu les perds.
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
      for (const el of sections) if (el.getBoundingClientRect().top <= window.innerHeight * 0.25) courant = el.id;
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
    nav.scrollTo({ left: lien.offsetLeft - (nav.clientWidth - lien.offsetWidth) / 2, behavior: "smooth" });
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
        <span className="mark-point" data-vide={v === TRANSPARENT || undefined} style={hex ? { background: hex } : undefined} aria-hidden />
      )}
      {lisible(v)}
    </span>
  );
}

function Problemes({ refus }: { refus: Constat[] }) {
  return (
    <details className="mark-problemes">
      <summary className="mark-refus">
        {pluriel(refus.length, "problème", "problèmes")} à corriger avant d'enregistrer : {refus[0].message}
      </summary>
      <ul>
        {refus.map((r) => (
          <li key={r.cle + r.message}>
            <a href={`#${ancre(r.cle)}`}>{r.message}</a>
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
      {code && <span>Code : {code} · </span>}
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
  emplois,
  recalculer,
  poser,
}: {
  j: JetonCouleur;
  s: Surcharges;
  c: Map<string, string>;
  erreur: boolean;
  emplois?: number;
  recalculer: boolean;
  poser: (cle: string, v: string | null) => void;
}) {
  const cle = cleJeton(j.cle);
  const v = c.get(j.cle)!;
  const change = s[cle] !== undefined;
  const r = j.encre ? contraste(c.get(j.encre) ?? "", v) : 0;
  const suivent = liees(j.cle).map((x) => minuscule(nomCouleur(x)));
  return (
    <div id={ancre(cle)} className="mark-ligne" data-change={change || undefined} data-erreur={erreur || undefined}>
      <label className="mark-pastille" style={{ background: `var(${j.variable})` }} title="Choisir la couleur">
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
        <strong title={tech(j.variable, emplois)}>{j.nom}</strong>
        <span className="mark-role">{j.role}</span>
        {suivent.length > 0 && (
          <span className="mark-note">
            {recalculer ? "Entraîne" : "Ses nuances, non recalculées"} : {suivent.join(", ")}
          </span>
        )}
      </div>
      {j.encre && (
        <span
          className="mark-echantillon"
          style={{ background: `var(${j.variable})`, color: `var(--${j.encre})` }}
          title={`${nomCouleur(j.encre)} sur ${minuscule(j.nom)} : ${virgule(r)} pour 1`}
        >
          Aa
        </span>
      )}
      <div className="mark-valeur">
        <ChampHex label={j.nom} valeur={v} onValide={(x) => poser(j.cle, x)} />
        {change && <Retablir code={j.valeur} onClick={() => poser(j.cle, null)} />}
      </div>
    </div>
  );
}

/** Saisie hexadécimale : une couleur incomplète reste dans le champ, jamais dans les règles. */
function ChampHex({ label, valeur, onValide }: { label: string; valeur: string; onValide: (v: string) => void }) {
  const [brouillon, setBrouillon] = useState(valeur);
  useEffect(() => setBrouillon(valeur), [valeur]);
  const valide = estHex(brouillon);
  return (
    <>
      <input
        className="mark-hex"
        aria-label={`Code couleur : ${label}`}
        aria-invalid={!valide || undefined}
        title="# suivi de 6 caractères, de 0 à 9 et de a à f"
        value={brouillon}
        spellCheck={false}
        maxLength={7}
        onChange={(e) => {
          const x = e.target.value.trim();
          setBrouillon(x);
          if (estHex(x)) onValide(x.toLowerCase());
        }}
        onBlur={() => setBrouillon(valeur)}
      />
      {!valide && <span className="mark-refus">6 caractères après #</span>}
    </>
  );
}

const PROPRIETE_GROUPES: Record<string, string[]> = {
  fond: ["Fonds", "Fonds accentués", "Marque", "Encre", "États"],
  texte: ["Encre", "Marque", "États"],
  filet: ["Filets", "Marque", "Encre", "États"],
};

/** Choix d'une couleur de la charte, rangée par groupe, avec sa pastille. */
function ChoixCouleur({
  id,
  label,
  valeur,
  change,
  erreur,
  propriete,
  herite,
  onChange,
}: {
  id: string;
  label: string;
  valeur: string;
  change: boolean;
  erreur?: boolean;
  propriete: string;
  herite?: boolean;
  onChange: (v: string) => void;
}) {
  const groupes = PROPRIETE_GROUPES[propriete] ?? GROUPES;
  const vide = valeur === TRANSPARENT || valeur === HERITE;
  return (
    <label className="mark-choix" id={id} data-change={change || undefined} data-erreur={erreur || undefined}>
      <span className="mark-choix-nom">{label}</span>
      <span
        className="mark-point"
        data-vide={vide || undefined}
        style={vide ? undefined : { background: `var(--${valeur})` }}
        aria-hidden
      />
      <select value={valeur} onChange={(e) => onChange(e.target.value)}>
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
function Apercu({ b, etat, style }: { b: Bouton; etat: string; style: CSSProperties }) {
  switch (b.cle) {
    case "selection":
      return (
        <span className="mark-faux-onglet" style={style}>
          Sélectionné
        </span>
      );
    case "champ":
      return <input className="mark-faux-champ" readOnly tabIndex={-1} value="Villa Uccle" style={style} aria-hidden />;
    case "pastille": {
      const nom = etatsDe(b).find((e) => e.cle === etat)?.nom ?? b.nom;
      return (
        <span className="badge" style={style}>
          {etat === "neutre" ? "Brouillon" : nom}
        </span>
      );
    }
    case "lien":
      return (
        <span className="mark-faux-lien">
          Voir le{" "}
          <a href="#composants" tabIndex={-1} style={style} onClick={(e) => e.preventDefault()}>
            devis signé
          </a>
        </span>
      );
    default:
      return (
        <button type="button" className={b.classe || undefined} style={style} tabIndex={-1}>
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

const CONSIGNE_VRAI: Record<string, string> = {
  selection: "Les onglets de « Mon compte ».",
  champ: "Clique dans le premier champ ; le second est en erreur.",
  pastille: "Les pastilles des listes de devis et de commandes.",
  lien: "Survole le lien.",
};

function RegleBouton({
  b,
  s,
  c,
  enErreur,
  ouvert,
  emplois,
  poser,
  retablir,
}: {
  b: Bouton;
  s: Surcharges;
  c: Map<string, string>;
  enErreur: Set<string>;
  ouvert: boolean;
  emplois?: number;
  poser: (cle: string, v: string | null) => void;
  retablir: (cles: string[]) => void;
}) {
  const etats = etatsDe(b);
  const souligne = b.cle === "en-ligne" || b.cle === "lien";
  const clesDe = (etat: string) => PROPRIETES.map((p) => cleBouton(b.cle, etat, p.cle));
  const changees = etats.flatMap((e) => clesDe(e.cle)).filter((k) => s[k] !== undefined);
  const erreurs = etats.flatMap((e) => clesDe(e.cle)).filter((k) => enErreur.has(k)).length;
  return (
    <details className="mark-bouton" open={ouvert || undefined} data-erreur={erreurs > 0 || undefined}>
      <summary>
        <span className="mark-bouton-titre">
          <h3>{b.nom}</h3>
          <span className="mark-role">{b.usage}</span>
        </span>
        <span className="mark-bouton-resume">
          {changees.length > 0 && <span className="mark-note">{pluriel(changees.length, "changement", "changements")}</span>}
          {erreurs > 0 && <span className="mark-refus">{pluriel(erreurs, "problème", "problèmes")}</span>}
          <span className="mark-scene-fond" aria-hidden>
            <Apercu
              b={b}
              etat={etats[0].cle}
              style={{
                background: `var(${varBouton(b.cle, etats[0].cle, "fond")})`,
                color: `var(${varBouton(b.cle, etats[0].cle, "texte")})`,
                ...(souligne
                  ? { textDecorationColor: `var(${varBouton(b.cle, etats[0].cle, "filet")})` }
                  : { borderColor: `var(${varBouton(b.cle, etats[0].cle, "filet")})` }),
              }}
            />
          </span>
        </span>
      </summary>
      <div className="mark-bouton-corps">
        {(b.note || changees.length > 0) && (
          <p className="mark-note" title={b.classe ? `Classe CSS : ${b.classe}${emplois ? `, ${emplois} règles` : ""}` : undefined}>
            {b.note}
            {b.note && changees.length > 0 ? " " : ""}
            {changees.length > 0 && (
              <Retablir quoi={`Rétablir tout « ${minuscule(b.nom)} »`} onClick={() => retablir(changees)} />
            )}
          </p>
        )}
        <div className="mark-etats">
          {etats.map((e, i) => {
            const texte = teinte(b, e.cle, "texte", c, s);
            const r = contraste(texte, fondReel(b, e.cle, c, s) ?? "");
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
            const precedent = i > 0 && ["survol", "appuye"].includes(e.cle) ? etats[i - 1] : null;
            const rapport = precedent ? comparer(b, precedent.cle, e.cle, c, s) : "different";
            const changeesEtat = clesDe(e.cle).filter((k) => s[k] !== undefined);
            return (
              <div key={e.cle} className="mark-etat-case" data-change={changeesEtat.length > 0 || undefined}>
                <span className="mark-etat-nom">{e.nom}</span>
                <div className="mark-scene">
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
                  <span className="mark-refus">Texte illisible : {virgule(r)} pour 1, il faut {virgule(SEUIL)}</span>
                ) : rapport === "egal" ? (
                  <span className="mark-note">Identique à « {minuscule(precedent!.nom)} » : rien ne bouge.</span>
                ) : rapport === "proche" ? (
                  <span className="mark-attention">Se distingue à peine de « {minuscule(precedent!.nom)} ».</span>
                ) : null}
                {changeesEtat.length > 0 && (
                  <Retablir quoi="Rétablir cet état" onClick={() => retablir(changeesEtat)} />
                )}
              </div>
            );
          })}
          <div className="mark-etat-case mark-vrai">
            <span className="mark-etat-nom">Dans l'outil</span>
            <VraiComposant b={b} />
            <span className="mark-note">
              {CONSIGNE_VRAI[b.cle] ?? "Survole, clique, ou atteins-le avec Tab : c'est le bouton de l'outil."}
            </span>
          </div>
        </div>
      </div>
    </details>
  );
}

function Communs({
  s,
  c,
  enErreur,
  poser,
}: {
  s: Surcharges;
  c: Map<string, string>;
  enErreur: Set<string>;
  poser: (cle: string, v: string | null) => void;
}) {
  const r = contraste(c.get(focus(s)) ?? "", c.get("surface") ?? "");
  const variantes = BOUTONS.filter((b) => (b.section ?? "boutons") === "boutons");
  return (
    <div className="mark-communs">
      <article className="mark-commun" id={ancre(CLE_FOCUS)} data-erreur={enErreur.has(CLE_FOCUS) || undefined}>
        <h3>{COMMUNS.focus.nom}</h3>
        <p>{COMMUNS.focus.usage}</p>
        <div className="mark-rangee">
          {variantes.map((b) => (
            <button key={b.cle} type="button" className={`${b.classe} mark-focus`.trim()} tabIndex={-1}>
              {b.nom}
            </button>
          ))}
        </div>
        <ChoixCouleur
          id={`${ancre(CLE_FOCUS)}-choix`}
          label="Couleur"
          valeur={focus(s)}
          change={s[CLE_FOCUS] !== undefined}
          propriete="filet"
          onChange={(v) => poser(CLE_FOCUS, v)}
        />
        {r < 3 && <span className="mark-refus">Trop pâle : {virgule(r)} pour 1, il faut {virgule(3)}</span>}
        {s[CLE_FOCUS] !== undefined && (
          <Retablir code={nomCouleur(COMMUNS.focus.jeton)} onClick={() => poser(CLE_FOCUS, null)} />
        )}
      </article>
      <article className="mark-commun" id={ancre(CLE_DESACTIVE)}>
        <h3>{COMMUNS.desactive.nom}</h3>
        <p>{COMMUNS.desactive.usage}</p>
        <div className="mark-rangee">
          {variantes.map((b) => (
            <button key={b.cle} type="button" className={b.classe || undefined} disabled>
              {b.nom}
            </button>
          ))}
        </div>
        <label className="mark-choix" data-change={s[CLE_DESACTIVE] !== undefined || undefined}>
          <span className="mark-choix-nom">Opacité</span>
          <span aria-hidden />
          <select value={desactive(s)} onChange={(e) => poser(CLE_DESACTIVE, e.target.value)}>
            {OPACITES.map((o) => (
              <option key={o.variable} value={o.variable}>
                {lisible(o.variable)}
              </option>
            ))}
          </select>
        </label>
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
    case "control":
    case "compact":
    case "touch":
      return (
        <span className="mark-rangee">
          <button type="button" tabIndex={-1} style={{ minHeight: v, height: v }}>
            Créer un devis
          </button>
          <input readOnly tabIndex={-1} aria-hidden value="Villa Uccle" style={{ minHeight: v, height: v }} />
        </span>
      );
    case "pill":
      return (
        <span className="mark-rangee">
          <button type="button" tabIndex={-1} style={{ borderRadius: v }}>
            Créer un devis
          </button>
          <span className="badge" style={{ borderRadius: v }}>Brouillon</span>
        </span>
      );
    case "radius-field":
      return <input readOnly tabIndex={-1} aria-hidden value="Villa Uccle" style={{ borderRadius: v }} />;
    case "radius-card":
      return <span className="mark-carte" style={{ borderRadius: v }}>Carte</span>;
    case "control-pad":
    case "compact-pad":
      return (
        <button type="button" tabIndex={-1} style={{ paddingInline: v }}>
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
      return m.apercu === "texte" ? <span style={{ fontSize: v }}>{m.exemple}</span> : null;
  }
}

function LigneMesure({
  m,
  s,
  emplois,
  poser,
}: {
  m: Mesure;
  s: Surcharges;
  emplois?: number;
  poser: (cle: string, v: string | null) => void;
}) {
  const cle = cleMesure(m.cle);
  const code = primitiveMesure(m);
  const v = s[cle] ?? code;
  return (
    <div id={ancre(cle)} className="mark-mesure" data-change={s[cle] !== undefined || undefined}>
      <div className="mark-dessin" data-apercu={m.apercu}>
        <DessinMesure m={m} />
      </div>
      <div className="mark-ligne-texte">
        <strong title={tech(`--${m.cle}`, emplois)}>{m.nom}</strong>
        {m.note && <span className="mark-role">{m.note}</span>}
      </div>
      <div className="mark-valeur">
        <select aria-label={m.nom} value={v} onChange={(e) => poser(cle, e.target.value)}>
          {choixMesure(m).map((o) => (
            <option key={o.variable} value={o.variable}>
              {lisible(o.variable)}
              {o.variable === code ? " (code)" : ""}
            </option>
          ))}
        </select>
        {s[cle] !== undefined && <Retablir code={lisible(code)} onClick={() => poser(cle, null)} />}
      </div>
    </div>
  );
}

/** Ombres : des vignettes nommées, on clique sur celle qu'on veut. */
function Ombres({
  m,
  s,
  emplois,
  poser,
}: {
  m: Mesure;
  s: Surcharges;
  emplois?: number;
  poser: (cle: string, v: string | null) => void;
}) {
  const cle = cleMesure(m.cle);
  const code = primitiveMesure(m);
  const v = s[cle] ?? code;
  return (
    <fieldset id={ancre(cle)} className="mark-ombres" data-change={s[cle] !== undefined || undefined}>
      <legend title={tech(`--${m.cle}`, emplois)}>{m.nom}</legend>
      <div className="mark-vignettes">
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
              {o.variable === code ? " (code)" : ""}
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
    <div className="mark-bloc">
      <h3>Cases et choix</h3>
      <p className="mark-desc">Cochées, elles prennent le bleu Mikado.</p>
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
  const date = (iso: string) =>
    new Date(iso).toLocaleString("fr-BE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Brussels" });
  // Deux enregistrements identiques qui se suivent n'en font qu'un.
  const uniques = versions.filter(
    (v, i) => i === 0 || JSON.stringify(v.regles) !== JSON.stringify(versions[i - 1].regles),
  );
  const vide = Object.keys(courant).length === 0;
  return (
    <>
      <p className="mark-desc">
        « Reprendre » remet une version sur la page ; rien ne change dans l'outil avant d'enregistrer.
      </p>
      {(enBase > 0 || !vide) && (
        <div className="mark-rangee">
          <button type="button" disabled={vide} onClick={() => charger({})}>
            {vide ? "Les valeurs du code sont sur la page" : "Reprendre les valeurs du code"}
          </button>
        </div>
      )}
      {uniques.length === 0 ? (
        <p className="mark-desc">Aucun enregistrement pour l'instant : l'outil suit les valeurs du code.</p>
      ) : (
        <ol className="mark-versions">
          {uniques.slice(0, 10).map((v, i) => {
            const pareil = JSON.stringify(v.regles) === JSON.stringify(courant);
            const avant = uniques[i + 1]?.regles ?? {};
            const diff = [...new Set([...Object.keys(v.regles), ...Object.keys(avant)])].filter(
              (k) => v.regles[k] !== avant[k],
            );
            return (
              <li key={v.id}>
                <span className="mark-version-qui">
                  <strong>{date(v.le)}</strong>
                  {v.par && <span className="mark-role">{v.par}</span>}
                  {i === 0 && <s-badge tone="success">En service</s-badge>}
                </span>
                <ul className="mark-version-diff">
                  {diff.length === 0 && <li>Aucun changement</li>}
                  {diff.slice(0, 4).map((k) => (
                    <li key={k}>
                      {libelle(k)} : {lisible(avant[k] ?? valeurCode(k))} → {lisible(v.regles[k] ?? valeurCode(k))}
                    </li>
                  ))}
                  {diff.length > 4 && <li>et {pluriel(diff.length - 4, "autre", "autres")}</li>}
                </ul>
                <button type="button" className="small" disabled={pareil} onClick={() => charger(v.regles)}>
                  {pareil ? "Version affichée" : "Reprendre"}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

function PourLeCode({ enregistrees, s }: { enregistrees: Surcharges; s: Surcharges }) {
  const [copie, setCopie] = useState("");
  const n = Object.keys(enregistrees).length;
  const demande = [
    "Reporte dans le code de mikado-b2b les règles du design réglées sur /mark :",
    "mets à jour app/design/jetons.json et app/design/composants.json avec ces valeurs, puis npm run design:jetons et npm run regles:css, et ouvre une PR.",
    "",
    JSON.stringify(enregistrees, null, 2),
  ].join("\n");
  const { jetons, composants } = useMemo(() => exporter(s), [s]);
  const copier = (nom: string, texte: string) => void navigator.clipboard?.writeText(texte).then(() => setCopie(nom));
  const pl = (sing: string, plur: string) => (n > 1 ? plur : sing);
  return (
    <div className="mark-code">
      {n === 0 ? (
        <p className="mark-desc">Rien à reporter : l'outil suit exactement les règles du code.</p>
      ) : (
        <>
          <p>
            <strong>
              {n} {pl("règle réglée", "règles réglées")} ici
            </strong>{" "}
            {pl("s'applique", "s'appliquent")} déjà à l'outil, mais pas encore dans le code. Pour que les contrôles des
            PR {pl("la", "les")} suivent, copie la demande et colle-la à Claude dans le projet.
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
            <button type="button" className="primary" onClick={() => copier("demande", demande)}>
              {copie === "demande" ? "Demande copiée" : "Copier la demande pour Claude"}
            </button>
          </div>
        </>
      )}
      <details className="mark-fichiers">
        <summary>Fichiers complets, pour un développeur</summary>
        <div className="mark-rangee">
          <button type="button" className="small" onClick={() => copier("jetons", JSON.stringify(jetons, null, 2) + "\n")}>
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
