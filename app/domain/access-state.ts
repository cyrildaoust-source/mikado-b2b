// État d'accès d'une personne (relecture 5, défaut 21) : fondé sur sa
// dernière activité réelle, pas seulement sur le mot de passe. Une architecte
// qui s'est connectée par lien ou qui a créé des devis n'est plus
// « Invitation en attente », même sans mot de passe choisi.

export type AccessState =
  | { kind: "revoked" }
  | { kind: "active"; at: Date }
  | { kind: "ready" }
  | { kind: "invited" };

type Input = {
  active: boolean;
  /** Mot de passe choisi. */
  hasPassword: boolean;
  lastLoginAt: Date | string | null;
  /** Dernier devis créé ou modifié à son nom. */
  lastQuoteAt?: Date | string | null;
};

const asDate = (v: Date | string | null | undefined) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Dernière activité connue : connexion ou devis, la plus récente. */
export function lastActivity(u: Pick<Input, "lastLoginAt" | "lastQuoteAt">): Date | null {
  const dates = [asDate(u.lastLoginAt), asDate(u.lastQuoteAt)].filter((d): d is Date => d !== null);
  return dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;
}

export function accessState(u: Input): AccessState {
  if (!u.active) return { kind: "revoked" };
  const at = lastActivity(u);
  if (at) return { kind: "active", at };
  return u.hasPassword ? { kind: "ready" } : { kind: "invited" };
}
