import { z } from "zod";
import { JETONS, MESURES, resoudre, type Surcharges } from "./regles";

// Le profil externe est lu dans le loader et les outils d’export uniquement.
function schemaProfil() {
  const count = z.number().int().nonnegative();
  const text = z.string().trim().min(1);
  const groups = z.enum(["colors", "typography", "spacing", "shape", "shadows"]);
  return z.object({
    id: z.enum(["web", "pro"]),
    name: text,
    tokens: z
      .array(z.object({ group: groups, name: text, value: text, uses: count }))
      .min(1),
    components: z
      .array(
        z.object({
          name: text,
          source: text,
          selector: text,
          uses: count,
          files: z.array(text),
        }),
      )
      .min(1),
    checks: z
      .array(z.object({ name: text, ok: z.boolean(), detail: text }))
      .min(1),
  });
}

export const brandSystem = /* @__PURE__ */ schemaProfil();

export type BrandSystem = z.infer<typeof brandSystem>;
export type TokenGroup = BrandSystem["tokens"][number]["group"];

export const tokenGroups = [
  ["colors", "couleurs", "Couleurs"],
  ["typography", "typographie", "Typographie"],
  ["shape", "tailles", "Tailles et arrondis"],
  ["spacing", "espacements", "Espacements"],
  ["shadows", "ombres", "Ombres"],
] as const satisfies readonly (readonly [TokenGroup, string, string])[];

export function readWebSystem(value: unknown): BrandSystem {
  const required = ["--paper", "--ink", "--accent", "--serif", "--sans"];
  return brandSystem
    .extend({ id: z.literal("web") })
    .refine(
      ({ tokens }) =>
        required.every((name) => tokens.some((t) => t.name === name)),
      {
        message: "Profil du site incomplet",
        path: ["tokens"],
      },
    )
    .parse(value);
}

type Report = typeof import("virtual:mikado-design").default;

export function proSystem(
  report: Report,
  settings: Surcharges,
  contrasts: number,
): BrandSystem {
  const token = (name: string, group: TokenGroup) => ({
    name,
    group,
    value: resoudre(name, settings),
    uses: report.variables[name] ?? 0,
  });
  return {
    id: "pro",
    name: "Mikado Pro",
    tokens: [
      ...JETONS.map((j) => token(j.variable, "colors")),
      ...MESURES.flatMap((m) => {
        const group = tokenGroups.find(([, , label]) => label === m.groupe);
        return group ? [token(`--${m.cle}`, group[0])] : [];
      }),
    ],
    components: report.composants.map((c) => ({
      name: c.nom,
      selector: c.nom,
      source: `app/components/ui/${c.nom}.tsx`,
      files: c.fichiers,
      uses: c.usages,
    })),
    checks: [
      {
        name: "Composants et styles",
        ok: !report.alertes.length,
        detail: `${report.controles} fichiers React`,
      },
      {
        name: "Contrastes",
        ok: !contrasts,
        detail: contrasts ? `${contrasts} à corriger` : "Aperçu conforme",
      },
      ...report.alertes.map((a) => ({
        name: `${a.fichier} · ligne ${a.ligne}`,
        ok: false,
        detail: a.detail,
      })),
    ],
  };
}
