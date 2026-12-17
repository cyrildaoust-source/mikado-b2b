import { literalFold } from "./search-fold";

type Account = {
  id: number;
  name: string;
  email: string;
  officeOf: string | null;
  active: boolean;
  ready: boolean;
  toVerify: boolean;
  welcomeFailed: boolean;
};

const filters = [
  { key: "tous", label: "Tous", match: () => true },
  { key: "actifs", label: "Activés", match: (a: Account) => a.active && a.ready },
  { key: "invites", label: "À activer", match: (a: Account) => a.active && !a.ready },
  { key: "retires", label: "Retirés", match: (a: Account) => !a.active },
  { key: "attention", label: "À traiter", match: (a: Account) => a.active && (a.toVerify || a.welcomeFailed) },
];

// Les compteurs portent sur tous les accès, même si on ne voit que la première page.
// Un lien depuis une fiche bureau doit toujours retrouver le compte désigné.
export function accessList<T extends Account>(rows: T[], params: URLSearchParams) {
  const target = Number(params.get("compte"));
  const direct = rows.some((row) => row.id === target);
  const query = direct ? "" : (params.get("q") ?? "").trim().slice(0, 250);
  const terms = literalFold(query).split(/\s+/);
  const selected = direct ? filters[0] : filters.find((f) => f.key === params.get("etat")) ?? filters[0];
  const options = filters.map(({ key, label, match }) => ({ key, label, count: rows.filter(match).length }));
  const matches = rows.filter((row) => {
    if (!selected.match(row)) return false;
    if (!query) return true;
    const text = literalFold([row.name, row.email, row.officeOf].join(" "));
    return terms.every((term) => text.includes(term));
  });
  return { matches, query, filter: selected.key, options, target: direct ? target : null };
}
