import type { ManualUnit } from "../../domain/manual-pricing";
import type { Line } from "../../domain/quote";

export type ManualPreset = NonNullable<Line["manualPreset"]>;

type Preset = {
  id: ManualPreset;
  label: string;
  description: string;
  unit: ManualUnit | null;
  material?: ManualUnit;
  labour?: boolean;
  subcontract?: boolean;
};

// Les modèles proposent des unités et des postes de coût, jamais de tarif.
export const presets: readonly Preset[] = [
  { id: "custom", label: "Ligne libre", description: "", unit: null },
  {
    id: "paint", label: "Peinture et pose", unit: "m2", material: "l", labour: true,
    description: "Fourniture et application de peinture.",
  },
  {
    id: "paintOnly", label: "Peinture seule", unit: "l", material: "l",
    description: "Fourniture de peinture sans pose.",
  },
  {
    id: "wallpaper", label: "Papier peint et pose", unit: null, material: "roll", labour: true,
    description: "Fourniture et pose de papier peint.",
  },
  {
    id: "installation", label: "Pose seule", unit: "m2", labour: true,
    description: "Pose de papier peint fourni par le client.",
  },
  {
    id: "joinery", label: "Menuiserie", unit: null, material: "m2", labour: true,
    description: "Menuiserie sur mesure.",
  },
  {
    id: "plumbing", label: "Plomberie", unit: null, subcontract: true,
    description: "Travaux de plomberie.",
  },
  {
    id: "upholstery", label: "Tapisserie", unit: null, material: "m", labour: true,
    description: "Réfection d’un siège.",
  },
  {
    id: "curtains", label: "Rideaux", unit: null, material: "m", labour: true,
    description: "Confection de rideaux sur mesure.",
  },
];
