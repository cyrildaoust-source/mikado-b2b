/**
 * Champ d'un formulaire de fenêtre (relecture 2, défaut 9) : libellé 14 px
 * au-dessus, 6 px entre libellé et champ, 16 px entre deux champs (la
 * classe `lt-form` du formulaire). Le libellé englobe le contrôle : un clic
 * dessus donne le focus au champ ou ouvre le calendrier.
 *
 *   <FormField label="Payé le"><DateInput name="paidOn" /></FormField>
 */
import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export const FIELD_CLASS = "grid gap-1.5 text-sm font-medium text-foreground";

export function FormField({
  label,
  hint,
  children,
  className,
}: {
  label: ReactNode;
  /** Mention courte après le libellé (« facultatif »), atténuée. */
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label data-slot="form-field" className={cn(FIELD_CLASS, className)}>
      <span>
        {label}
        {hint && <span className="font-normal text-muted-foreground"> · {hint}</span>}
      </span>
      {children}
    </label>
  );
}
