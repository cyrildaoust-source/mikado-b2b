export const HEARTBEAT_MS = 60_000;
export const VISIT_GAP_MS = 30 * 60_000;
export const RETENTION_MONTHS = 12;
export const WINDOW_DAYS = 30;
export const QUIET_DAYS = 7;

export type Device = "phone" | "tablet" | "desktop";

export function deviceOf(userAgent: string): Device {
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|(android(?!.*mobile))/.test(ua)) return "tablet";
  if (/iphone|ipod|android|mobile/.test(ua)) return "phone";
  return "desktop";
}

export const DEVICE_LABEL: ReadonlyMap<string, string> = new Map(Object.entries({
  phone: "Téléphone",
  tablet: "Tablette",
  desktop: "Ordinateur",
}));

/**
 * Chemin gardé : une page de l'outil, sans paramètres (une recherche saisie
 * n'est pas conservée). Toute autre valeur est refusée.
 */
export function cleanPath(raw: string): string | null {
  const path = raw.split(/[?#]/)[0];
  if (!/^\/app(\/[\w\-./%]*)?$/.test(path) || path.length > 200) return null;
  return path.replace(/\/+$/, "") || "/app";
}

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

export function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "moins d'une minute";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60),
    m = min % 60;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

type Visit = { startedAt: Date; lastSeenAt: Date };

export function visitMs(v: Visit, since?: Date, until?: Date) {
  const start = Math.max(v.startedAt.getTime(), since?.getTime() ?? -Infinity);
  const end = Math.min(v.lastSeenAt.getTime(), until?.getTime() ?? Infinity);
  return Math.max(0, end - start);
}

/** Estimation sur les visites existantes, de l'ouverture d'une page à la suivante
 * ou au dernier signal de la visite. Une erreur interrompt aussi l'intervalle. */
export function projectTimes(
  visits: (Visit & { events: { kind: string; path: string; at: Date }[] })[],
  since: Date,
  now: Date,
) {
  const times = new Map<number, number>();
  for (const { startedAt, lastSeenAt, events } of visits) {
    const start = Math.max(startedAt.getTime(), since.getTime());
    const end = Math.min(lastSeenAt.getTime(), now.getTime());
    for (const [i, event] of events.entries()) {
      if (event.kind !== "page") continue;
      const match = /^\/app\/quotes\/(\d+)(?:\/(?:moodboard|carnet))?$/.exec(event.path);
      if (!match) continue;
      const id = Number(match[1]);
      if (!Number.isSafeInteger(id) || id < 1) continue;
      const next = events[i + 1]?.at.getTime() ?? end;
      const elapsed = Math.min(end, next) - Math.max(start, event.at.getTime());
      if (elapsed > 0) times.set(id, (times.get(id) ?? 0) + elapsed);
    }
  }
  return times;
}

export const continues = (lastSeenAt: Date, now: Date) =>
  now.getTime() - lastSeenAt.getTime() < VISIT_GAP_MS;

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
  { key: "invoiced", label: "Facturé par Mikado Deco" },
  { key: "ordered", label: "Commandé chez la marque" },
  { key: "paid", label: "Facture réglée" },
  { key: "delivered", label: "Livré au client" },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];
export type Journey = Record<StepKey, Date | null>;

export type JourneyStep = {
  key: StepKey;
  label: string;
  at: Date | null;
};

export function journeySteps(j: Journey): JourneyStep[] {
  return STEPS.map((s) => ({ key: s.key, label: s.label, at: j[s.key] }));
}

export function reached(j: Journey): number {
  let n = 0;
  for (const s of STEPS) {
    if (!j[s.key]) break;
    n++;
  }
  return n;
}

export type Halt = {
  last: JourneyStep | null;
  next: JourneyStep | null;
  days: number | null;
};

const DAY = 86_400_000;
const daysBetween = (a: Date, b: Date) =>
  Math.max(0, Math.floor((b.getTime() - a.getTime()) / DAY));

export function halt(j: Journey, now: Date): Halt {
  const steps = journeySteps(j),
    n = reached(j);
  const last = n ? steps[n - 1] : null;
  return {
    last,
    next: steps[n] ?? null,
    days: last?.at ? daysBetween(last.at, now) : null,
  };
}

export function funnel(journeys: Journey[]) {
  return STEPS.map((s, i) => ({
    key: s.key,
    label: s.label,
    count: journeys.filter((j) => reached(j) > i).length,
  }));
}

export type Signal = { tone: "warn" | "error" | "info"; text: string };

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

export function trail(paths: string[]) {
  const out: string[] = [];
  for (const p of paths) {
    const l = pageLabel(p);
    if (out[out.length - 1] !== l) out.push(l);
  }
  return out;
}
