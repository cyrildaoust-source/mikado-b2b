import { parseWithZod } from "@conform-to/zod/v4";
import { z } from "zod";
import { EMAIL_MESSAGE } from "./form-messages";

const newUser = z.object({
  firstName: z.string().trim().min(1, "Indiquez le prénom.").max(70),
  lastName: z.string().trim().min(1, "Indiquez le nom.").max(70),
  email: z.string().trim().min(1, "Indiquez l'adresse e-mail, comme nom@cabinet.be.").email(EMAIL_MESSAGE).max(250),
  kind: z.enum(["architect", "house"]).default("architect"),
});

export function parseInvitation(form: FormData) {
  return parseWithZod(form, { schema: newUser, disableAutoCoercion: true });
}
