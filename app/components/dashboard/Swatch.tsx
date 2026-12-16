const MATERIALS = ["lin", "chene", "travertin", "laiton", "marbre"];
export function materialOf(name: string) {
  const n = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return MATERIALS.find((m) => n.includes(m)) ?? null;
}
export function Swatch({ name, small }: { name: string; small?: boolean }) {
  const m = materialOf(name);
  return (
    <span
      className={`mat mat-${m ?? "autre"}${small ? " mat-small" : ""}`}
      aria-hidden="true"
    >
      {!m && name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
