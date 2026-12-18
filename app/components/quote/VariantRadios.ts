import { lazy } from "react";
import * as ServerRadio from "../ui/radio-group";

// Le HTML contient tous les choix. Seuls les devis avec plusieurs variantes
// chargent les contrôles radio dans le navigateur.
export const RadioGroup = import.meta.env?.SSR !== false ? ServerRadio.RadioGroup
  : lazy(() => import("../ui/radio-group").then((m) => ({ default: m.RadioGroup })));
export const RadioGroupItem = import.meta.env?.SSR !== false ? ServerRadio.RadioGroupItem
  : lazy(() => import("../ui/radio-group").then((m) => ({ default: m.RadioGroupItem })));
