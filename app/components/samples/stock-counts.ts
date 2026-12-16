import { z } from "zod";

// La validation des quantités ne sert qu’à l’ouverture d’une famille en magasin.
export const stockCounts = z.record(z.string(), z.number());
