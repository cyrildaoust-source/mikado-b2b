// En cours de frappe, le champ peut être vide ou se terminer par le séparateur.
export function isMoneyDraft(value: string) {
  return /^\d*(?:[.,]\d{0,2})?$/.test(value);
}

// Accepter un montant copié depuis le devis (« 1 234,50 € »). Valider le
// groupement avant de retirer les espaces pour ne pas fusionner deux prix.
export function pastedMoney(text: string): string | null {
  const raw = text.trim().replace(/€$/, "").trimEnd();
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$|^[.,]\d{1,2}$/.test(raw))
    return null;
  return raw.replace(/[ \u00a0\u202f]/g, "");
}
