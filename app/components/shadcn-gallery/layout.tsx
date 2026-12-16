import {
  createContext,
  useContext,
  type CSSProperties,
  type ReactNode,
} from "react";
import colors from "tailwindcss/colors";
import { cn } from "~/lib/utils";

export const neutral: CSSProperties & Record<string, string> = {
  "--surface": colors.white,
  "--ink": colors.neutral[950],
  "--ink-2": colors.neutral[800],
  "--ink-3": colors.neutral[600],
  "--field": colors.neutral[100],
  "--line": colors.neutral[200],
  "--mikado": colors.neutral[900],
  "--danger": colors.red[600],
  "--sur-accent": colors.white,
  "--bouton-principal-fond": colors.neutral[900],
  "--bouton-principal-texte": colors.neutral[50],
  "--bouton-secondaire-fond": colors.neutral[100],
  "--bouton-secondaire-texte": colors.neutral[900],
  "--bouton-tertiaire-survol-texte": colors.neutral[900],
  "--bouton-champ-filet": colors.neutral[200],
  "--bouton-focus": colors.neutral[400],
};

export const Palette = createContext<CSSProperties>({});
export const usePalette = () => useContext(Palette);

export function Group({
  title,
  children,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section className="grid min-w-0 gap-4">
      <h2 className="m-0 text-base font-semibold">{title}</h2>
      <div
        className={cn(
          "grid min-w-0 grid-cols-1 items-start gap-x-6 gap-y-5",
          wide ? "lg:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3",
        )}
      >
        {children}
      </div>
    </section>
  );
}

export function Sample({
  name,
  children,
  full,
}: {
  name: string;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <div
      data-example={name}
      className={cn("grid min-w-0 gap-2", full && "col-span-full")}
    >
      <span className="text-sm text-muted-foreground">{name}</span>
      <div className="flex min-h-10 min-w-0 flex-wrap items-center gap-3">
        {children}
      </div>
    </div>
  );
}

export const focusSample = "border-ring ring-3 ring-ring/50";
export const sides = {
  top: "En haut",
  right: "À droite",
  bottom: "En bas",
  left: "À gauche",
} as const;
export const directions = ["top", "right", "bottom", "left"] as const;
export const variants = [
  "default",
  "secondary",
  "outline",
  "ghost",
  "destructive",
  "link",
] as const;
export const sizes = [
  "xs",
  "sm",
  "default",
  "lg",
  "icon-xs",
  "icon-sm",
  "icon",
  "icon-lg",
] as const;
