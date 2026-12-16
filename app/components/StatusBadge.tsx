import type { ReactNode } from "react";
import { Badge } from "./ui/badge";

export function StatusBadge({
  children,
  tone = "info",
}: {
  children: ReactNode;
  tone?: "info" | "success" | "warning" | "critical";
}) {
  return (
    <Badge
      variant="secondary"
      data-tone={tone}
      className="max-w-full rounded-md text-left whitespace-normal"
    >
      {children}
    </Badge>
  );
}
