import { proDeposit } from "../domain/pro-deposit";

export function smallProjectMax(): number | null {
  const raw = (process.env.PRO_SMALL_PROJECT_MAX_EUR || "").trim();
  const eur = Number(raw.replace(",", "."));
  return raw && Number.isFinite(eur) && eur > 0 ? Math.round(eur * 100) : null;
}

export function proDepositFor(net: number) {
  return proDeposit(net, smallProjectMax());
}
