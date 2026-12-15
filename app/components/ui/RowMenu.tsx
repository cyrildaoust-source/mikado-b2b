import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Menu « ⋯ » : les gestes rares d'une ligne ou d'un écran, rangés derrière un
 * seul bouton. Se ferme au clic dehors, à Échap et après un choix. Fermé, il
 * ne garde ni ses boutons ni d'écouteur sur la page (150 lignes = 150 menus).
 */
export function RowMenu({
  label,
  children,
  className = "",
  summary = "⋯",
}: {
  label: string;
  children: ReactNode;
  className?: string;
  summary?: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const details = ref.current;
    if (!open || !details) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        details.open = false;
        details.querySelector<HTMLElement>("summary")?.focus();
        return;
      }
      if (!details.contains(e.target as Node)) details.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <details
      ref={ref}
      className={["action-menu row-menu", className].filter(Boolean).join(" ")}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("button, a") && !target.closest("summary"))
          e.currentTarget.open = false;
      }}
    >
      <summary aria-label={label} title={label}>
        {typeof summary === "string" ? <span aria-hidden="true">{summary}</span> : summary}
      </summary>
      {open && (
        <div className="row-menu-list" role="group" aria-label={label}>
          {children}
        </div>
      )}
    </details>
  );
}
