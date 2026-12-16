import { FOLLOW_UP_DAYS } from "../../domain/dashboard";
import type { DashboardQuote } from "../../services/dashboard.server";

/**
 * « À faire » de l'accueil (constat 12) : une seule liste datée, du plus
 * urgent au moins urgent. Le texte se choisit à l'affichage, par `kind`.
 */
export type TodoKind =
  | "check" // commande à vérifier par Mikado Pro
  | "countersign" // accepté par le client, à contresigner
  | "feedback" // choix et remarques du client, nouvelle version à préparer
  | "expired" // validité dépassée
  | "expiring" // validité qui se termine dans 7 jours au plus
  | "follow-up" // envoyé sans réponse depuis FOLLOW_UP_DAYS jours
  | "send" // PDF prêt, pas encore envoyé
  | "complete"; // brouillon à compléter

/** Verbe affiché devant la ligne : relancer, valider, compléter, envoyer. */
export type TodoVerb = "Relancer" | "Valider" | "Compléter" | "Envoyer";

export type Todo = {
  q: DashboardQuote;
  kind: TodoKind;
  verb: TodoVerb;
  /** Date de la ligne (AAAA-MM-JJ ou ISO) : échéance, ou dernier événement. */
  date: string;
  /** Jours : depuis l'envoi (relance) ou jusqu'à la fin de validité. */
  days?: number;
  rank: number;
};

const EXPIRING_DAYS = 7;
const TODO_LIMIT = 8;

const validityDate = (q: DashboardQuote) => `${q.validity}T12:00:00Z`;

export function todos(quotes: DashboardQuote[]) {
  const out: Todo[] = [];
  const add = (t: Todo) => out.push(t);
  for (const q of quotes) {
    if (q.stage === "check")
      add({ q, kind: "check", verb: "Valider", date: q.updatedAt, rank: 0 });
    // La tâche vient de la décision. Contresigné ou facturé : rien à signer.
    if (q.stage === "accepted" && q.decision?.status === "accepted" && !q.decision.direct)
      add({ q, kind: "countersign", verb: "Valider", date: q.decision.deadline, rank: 0 });
    if (q.feedbackAt)
      add({ q, kind: "feedback", verb: "Compléter", date: q.feedbackAt, rank: 1 });
    if (q.stage === "sent" && q.validity && q.validityLeft !== null && q.validityLeft < 0)
      add({ q, kind: "expired", verb: "Relancer", date: validityDate(q), rank: 1 });
    else if (q.stage === "sent" && q.validity && q.validityLeft !== null && q.validityLeft <= EXPIRING_DAYS)
      add({ q, kind: "expiring", verb: "Relancer", date: validityDate(q), days: q.validityLeft, rank: 2 });
    else if (q.stage === "sent" && q.sentAt && (q.sentDays ?? 0) >= FOLLOW_UP_DAYS)
      add({ q, kind: "follow-up", verb: "Relancer", date: q.sentAt, days: q.sentDays ?? 0, rank: 3 });
    if (q.stage === "ready")
      add({ q, kind: "send", verb: "Envoyer", date: q.updatedAt, rank: 4 });
    else if (q.stage === "draft" && !q.feedbackAt)
      add({ q, kind: "complete", verb: "Compléter", date: q.updatedAt, rank: 5 });
  }
  // À rang égal, le plus ancien d'abord : c'est lui qui attend depuis le plus longtemps.
  out.sort((a, b) => a.rank - b.rank || a.date.localeCompare(b.date));
  return {
    items: out.slice(0, TODO_LIMIT),
    more: out.length > TODO_LIMIT,
    toSign: out.filter((task) => task.kind === "countersign").length,
  };
}
