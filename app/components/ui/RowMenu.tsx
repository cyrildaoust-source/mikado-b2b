import { useEffect, useRef, type ReactNode } from "react";

/**
 * Menu « ⋯ » : les gestes rares d'une ligne ou d'un écran, rangés derrière un
 * seul bouton. Se ferme au clic dehors, à Échap et après un choix.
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
  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const close = (e: Event) => {
      if (!details.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        details.open = false;
        details.querySelector<HTMLElement>("summary")?.focus();
        return;
      }
      if (!details.contains(e.target as Node)) details.open = false;
    };
    const chosen = (e: Event) => {
      const target = e.target as HTMLElement;
      if (target.closest("button, a") && !target.closest("summary"))
        details.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    details.addEventListener("click", chosen);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
      details.removeEventListener("click", chosen);
    };
  }, []);
  return (
    <details ref={ref} className={["action-menu row-menu", className].filter(Boolean).join(" ")}>
      <summary aria-label={label} title={label}>
        {typeof summary === "string" ? <span aria-hidden="true">{summary}</span> : summary}
      </summary>
      <div className="row-menu-list" role="group" aria-label={label}>
        {children}
      </div>
    </details>
  );
}
