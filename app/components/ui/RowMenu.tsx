import { isValidElement, useState, type ReactNode } from "react";
import { placeMenu } from "../useMenus";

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
  const [open, setOpen] = useState(false);
  return (
    <details
      className={["action-menu row-menu", className].filter(Boolean).join(" ")}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      onClick={(e) => {
        const target = e.target;
        if (target instanceof Element && target.closest("button, a") && !target.closest("summary"))
          e.currentTarget.open = false;
      }}
    >
      <summary aria-label={label} title={label}>
        {isValidElement(summary) ? summary : <span aria-hidden="true">{summary}</span>}
      </summary>
      {open && (
        <div ref={placeMenu} className="row-menu-list" role="group" aria-label={label}>
          {children}
        </div>
      )}
    </details>
  );
}
