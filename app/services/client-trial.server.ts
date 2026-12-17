import { lineSchema, newQuote, quoteSchema, fiscalTotals } from "../domain/quote";
import { applyChoices, initialChoices } from "../domain/proposal";
import { DAY } from "../domain/trend";
import { maskEmail } from "../domain/acceptance-confirm";
import { acceptSchema } from "./decision.server";
import { signatureMail } from "./acceptance-confirm.server";
import { clientNotice } from "./client-notice.server";
import { shareMail } from "./share-mail.server";

const number = "TEST-001";
export const trialCode = "284613";

function example() {
  const product = (id: string, name: string, file: string, price: number) => lineSchema.parse({
    id, vendor: "&Tradition", name: "Suspension Flowerpot VP1 - " + name,
    image: "https://cdn.shopify.com/s/files/1/0958/8441/1209/files/andtradition-audit-" + file,
    price, qty: 2, vatRate: 21, discount: 0, detail: "Ø 23 cm",
  });
  return quoteSchema.parse({
    ...newQuote(),
    client: "Camille Martin", firstName: "Camille", lastName: "Martin", email: "camille@example.test",
    project: "Appartement Louise", delivery: "4 à 6 semaines",
    groups: [{
      id: "pendant", section: "Salle à manger", selected: "blue",
      items: [
        product("blue", "Bleu pierre", "59495575454025-transparent.png?v=1789592026", 20000),
        product("red", "Rouge vermillon", "59495573258569-transparent.png?v=1789592026", 22500),
      ],
    }],
    extras: [{
      id: "bulb", parent: "pendant", selected: false, name: "Ampoule LED dimmable",
      price: 1500, qty: 2, vatRate: 21, discount: 0,
    }],
  });
}

// Ne renvoyer au navigateur que l’objet et le rendu, jamais une adresse d’envoi ou une pièce jointe.
function preview(mail: { subject: string; html?: string } | null) {
  if (!mail?.html) throw Error("Aperçu indisponible.");
  return { subject: mail.subject, html: mail.html };
}

export function clientTrial() {
  const state = example();
  return {
    number, state, sentTo: maskEmail(state.email), issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * DAY).toISOString(),
    invitation: preview(shareMail({ state, seller: null, number, url: "#proposition", message: "" })),
    verification: preview(signatureMail("fr", null, number, trialCode)),
  };
}

export function trialSelection(fields: FormData) {
  const input = acceptSchema.safeParse(Object.fromEntries(fields));
  if (!input.success) return null;
  const { firstName, lastName, choices } = input.data;
  const state = applyChoices(example(), choices);
  const { gross, net } = fiscalTotals(state);
  const now = new Date();
  const decision = {
    quote: { number }, revision: { publishedNumber: 1 },
    clientFirstName: firstName, clientLastName: lastName, gross,
    acceptedAt: now, architectSignedAt: now, reopenedAt: now,
  };
  return {
    name: firstName + " " + lastName, choices: initialChoices(state), gross, net,
    accepted: preview(clientNotice("client-accepted", decision, state, null)),
    signed: preview(clientNotice("client-signed", decision, state, null)),
    reopened: preview(clientNotice("client-reopened", decision, state, null)),
  };
}
