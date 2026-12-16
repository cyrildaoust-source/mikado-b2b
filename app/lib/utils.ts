import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

// En production, scripts/design-system/client.ts calcule les conflits des
// classes de l'interface et spécialise ce seul appel pour le navigateur.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
