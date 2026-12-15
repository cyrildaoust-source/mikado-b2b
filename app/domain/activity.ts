/**
 * Suivi d'usage de l'outil pro (Cyril, 02/12/2026) : quand chaque architecte
 * se connecte, combien de temps elle reste, ce qu'elle fait et où elle
 * s'arrête. Fonctions pures, sans base ; le service les nourrit
 * (app/services/activity.server.ts).
 */

/** Signal envoyé par l'onglet ouvert et visible. */
export const HEARTBEAT_MS = 60_000;
/** Sans signal pendant 30 minutes, la visite suivante est une nouvelle visite. */
export const VISIT_GAP_MS = 30 * 60_000;
/** Durée de conservation du suivi, en mois. */
export const RETENTION_MONTHS = 12;
/** Fenêtre des chiffres de la vue d'ensemble. */
export const WINDOW_DAYS = 30;
/** Une architecte sans visite depuis ce nombre de jours est signalée. */
export const QUIET_DAYS = 7;

export type Device = "phone" | "tablet" | "desktop";

export function deviceOf(userAgent: string): Device {
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|(android(?!.*mobile))/.test(ua)) return "tablet";
  if (/iphone|ipod|android|mobile/.test(ua)) return "phone";
  return "desktop";
}

export const DEVICE_LABEL: Record<string, string> = {
  phone: "Téléphone",
  tablet: "Tablette",
  desktop: "Ordinateur",
};

/**
 * Chemin gardé : une page de l'outil, sans paramètres (une recherche saisie
 * n'est pas conservée). Toute autre valeur est refusée.
 */
export function cleanPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.split(/[?#]/)[0];
  if (!/^\/app(\/[\w\-./%]*)?$/.test(path) || path.length > 200) return null;
  return path.replace(/\/+$/, "") || "/app";
}

/** Nom de la page, lisible par Cyril. */
export function pageLabel(path: string): string {
  const p = path.replace(/\/+$/, "") || "/app";
  if (p === "/app") return "Accueil";
  if (p === "/app/devis") return "Mes devis";
  if (p === "/app/catalogue") return "Catalogue";
  if (p.startsWith("/app/catalogue/")) return "Fiche produit";
  if (/^\/app\/quotes\/\d+\/moodboard/.test(p)) return "Mood board";
  if (/^\/app\/quotes\/\d+\/carnet/.test(p)) return "Carnet";
  if (/^\/app\/quotes\/\d+/.test(p)) return "Devis";
  if (p.startsWith("/app/cabinet")) return "Mon cabinet";
  if (p.startsWith("/app/parrainage")) return "Parrainage";
  return p.replace(/^\/app\//, "");
}

/** « 1 h 05 », « 12 min », « moins d'une minute ». */
export function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "moins d'une minute";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60),
    m = min % 60;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

/** Durée d'une visite : du premier au dernier signal. */
export const visitMs = (v: { startedAt: Date; lastSeenAt: Date }) =>
  Math.max(0, v.lastSeenAt.getTime() - v.startedAt.getTime());

/**
 * Visites d'un architecte, une date par visite (relecture 7, défaut 5) : une
 * par session suivie, et une par jour où l'architecte s'est montrée
 * (connexion, devis modifié) sans session suivie ce jour-là. « Dernière
 * visite », « Architectes venus » et « Visites » lisent ainsi la même
 * présence : une visite datée compte toujours dans le nombre.
 */
export function visitDates(
  sessions: { lastSeenAt: Date }[],
  presence: (Date | null | undefined)[],
  now: Date,
): Date[] {
  const day = (d: Date) => Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  const covered = new Set(sessions.map((v) => day(v.lastSeenAt)));
  const extra = new Map<number, Date>();
  for (const at of presence) {
    if (!at || at.getTime() > now.getTime()) continue;
    const k = day(at);
    if (covered.has(k)) continue;
    const kept = extra.get(k);
    if (!kept || at > kept) extra.set(k, at);
  }
  return [...sessions.map((v) => v.lastSeenAt), ...extra.values()];
}

/** La visite en cours se prolonge-t-elle, ou faut-il en ouvrir une autre ? */
export const continues = (lastSeenAt: Date, now: Date) =>
  now.getTime() - lastSeenAt.getTime() < VISIT_GAP_MS;

// --------------------------------------------------------------------------
// Parcours
// --------------------------------------------------------------------------

export const STEPS = [
  { key: "invited", label: "Accès créé" },
  { key: "opened", label: "Compte ouvert" },
  { key: "catalogue", label: "Catalogue parcouru" },
  { key: "quote", label: "Devis créé" },
  { key: "product", label: "Produit ajouté" },
  { key: "pdf", label: "PDF figé" },
  { key: "link", label: "Lien envoyé au client" },
  { key: "viewed", label: "Lien ouvert (lecteur non vérifié)" },
  { key: "accepted", label: "Accepté par le client" },
  { key: "signed", label: "Contresigné" },
  // Après la signature (14/12/2026, addendum de l'étude de marché) : compter
  // aussi la facture de Mikado Deco, la commande chez la marque, le
  // paiement (solde dû avant livraison) et la livraison.
  { key: "invoiced", label: "Facturé par Mikado Deco" },
  { key: "ordered", label: "Commandé chez la marque" },
  { key: "paid", label: "Facture réglée" },
  { key: "delivered", label: "Livré au client" },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];
/** Date de la première fois où l'étape a été franchie, ou null. */
export type Journey = Record<StepKey, Date | null>;

export type JourneyStep = {
  key: StepKey;
  label: string;
  at: Date | null;
};

export function journeySteps(j: Journey): JourneyStep[] {
  return STEPS.map((s) => ({ key: s.key, label: s.label, at: j[s.key] }));
}

/** Nombre d'étapes franchies à la suite depuis le début du parcours. */
export function reached(j: Journey): number {
  let n = 0;
  for (const s of STEPS) {
    if (!j[s.key]) break;
    n++;
  }
  return n;
}

export type Halt = {
  /** Dernière étape franchie, null si aucune. */
  last: JourneyStep | null;
  /** Étape suivante, pas encore franchie ; null si le parcours est complet. */
  next: JourneyStep | null;
  /** Jours depuis la dernière étape franchie. */
  days: number | null;
};

const DAY = 86_400_000;
const daysBetween = (a: Date, b: Date) =>
  Math.max(0, Math.floor((b.getTime() - a.getTime()) / DAY));

/** Où l'architecte s'est arrêtée dans le parcours. */
export function halt(j: Journey, now: Date): Halt {
  const steps = journeySteps(j);
  // Étape franchie la plus avancée, même après un trou (compte ouvert avant
  // le suivi) : la suivante est la prochaine encore à franchir après elle.
  let far = -1;
  steps.forEach((s, i) => {
    if (s.at) far = i;
  });
  const last = far >= 0 ? steps[far] : null;
  return {
    last,
    next: steps.slice(far + 1).find((s) => !s.at) ?? null,
    days: last?.at ? daysBetween(last.at, now) : null,
  };
}

/**
 * Architectes arrivés au moins jusqu'à chaque étape. Une étape plus avancée
 * vaut passage par toutes celles d'avant : un compte ouvert avant le suivi
 * n'a pas de date d'ouverture, un devis accepté en rendez-vous n'a pas de
 * lien envoyé (relectures du 14/12/2026, constat 17, et du 15/12/2026,
 * défaut 21). L'entonnoir ne remonte donc jamais d'une étape à la suivante.
 */
export function funnel(journeys: Journey[]) {
  const far = journeys.map((j) => {
    let last = -1;
    STEPS.forEach((s, i) => {
      if (j[s.key]) last = i;
    });
    return last;
  });
  return STEPS.map((s, i) => ({
    key: s.key,
    label: s.label,
    count: far.filter((f) => f >= i).length,
  }));
}

/** Étapes clés de l'entonnoir de la page Activité ; les autres au clic. */
export const KEY_STEPS: StepKey[] = ["opened", "quote", "link", "accepted", "paid"];

/** « Prochaine étape : ouvrir son compte. » */
export const NEXT_STEP: Record<StepKey, string> = {
  invited: "créer son accès",
  opened: "ouvrir son compte",
  catalogue: "parcourir le catalogue",
  quote: "créer un devis",
  product: "ajouter un produit à un devis",
  pdf: "figer un PDF",
  link: "envoyer le lien au client",
  viewed: "lien à ouvrir par le client",
  accepted: "acceptation du client",
  signed: "contresigner l'acceptation",
  invoiced: "facture de Mikado Deco",
  ordered: "commande chez la marque",
  paid: "règlement de la facture",
  delivered: "livraison au client",
};

// --------------------------------------------------------------------------
// Signaux
// --------------------------------------------------------------------------

export type Signal = { tone: "warn" | "error" | "info"; text: string };

/**
 * Ce qui mérite un regard : un accès jamais ouvert, une architecte silencieuse,
 * des erreurs, des échecs de connexion, un devis resté vide.
 */
export function signals(input: {
  journey: Journey;
  lastSeen: Date | null;
  errors: number;
  failedLogins: number;
  emptyQuotes: number;
  now: Date;
}): Signal[] {
  const { journey, lastSeen, errors, failedLogins, emptyQuotes, now } = input;
  const out: Signal[] = [];
  if (!journey.opened && journey.invited) {
    const d = daysBetween(journey.invited, now);
    if (d >= 2)
      out.push({
        tone: "warn",
        text: `Accès jamais ouvert, créé il y a ${d} jours`,
      });
  }
  if (journey.opened && lastSeen && daysBetween(lastSeen, now) >= QUIET_DAYS)
    out.push({
      tone: "warn",
      text: `Aucune visite depuis ${daysBetween(lastSeen, now)} jours`,
    });
  if (failedLogins >= 2)
    out.push({
      tone: "warn",
      text: `${failedLogins} échecs de connexion`,
    });
  if (errors)
    out.push({
      tone: "error",
      text: errors > 1 ? `${errors} pages d'erreur` : "1 page d'erreur",
    });
  if (emptyQuotes)
    out.push({
      tone: "info",
      text:
        emptyQuotes > 1
          ? `${emptyQuotes} devis restés vides`
          : "1 devis resté vide",
    });
  return out;
}

/** Pages les plus vues, de la plus fréquente à la moins fréquente. */
export function topPages(paths: string[], limit = 6) {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const l = pageLabel(p);
    counts.set(l, (counts.get(l) || 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

/** Suite des pages d'une visite, sans répéter deux fois la même d'affilée. */
export function trail(paths: string[]) {
  const out: string[] = [];
  for (const p of paths) {
    const l = pageLabel(p);
    if (out[out.length - 1] !== l) out.push(l);
  }
  return out;
}
