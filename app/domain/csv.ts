/** Une cellule qui commence par = + - @ ou une tabulation n'est jamais lue
 *  comme une formule ; un nombre négatif seul (une marge) reste un nombre. */
export function csvCell(v: string | number | null | undefined) {
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t) && !/^-\d+(,\d+)?$/.test(t)) t = `'${t}`;
  return /[";\r\n]/.test(t) || t !== t.trim() ? `"${t.replace(/"/g, '""')}"` : t;
}
