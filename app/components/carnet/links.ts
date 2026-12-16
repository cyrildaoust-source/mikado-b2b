export const fileUrl = (notebook: string) => (file: string) => `/app/carnets/${notebook}/fichier/${file}`;

export function projectLabel(q: { number: string | null; title: string } | null) {
  if (!q) return "";

  return [q.number, q.title].filter(Boolean).join(" · ");
}
