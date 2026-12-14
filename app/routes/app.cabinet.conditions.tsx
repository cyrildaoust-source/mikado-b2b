import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { getTermsPdf } from "../services/firm.server";

/** Conditions de vente du bureau : son architecte, ou Mikado Deco avec ?compte=. */
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw new Response("Introuvable", { status: 404 });
  const asked = Number(new URL(request.url).searchParams.get("compte"));
  const id = c.user.role === "admin" && asked > 0 ? asked : c.user.id;
  const terms = await getTermsPdf(id);
  if (!terms) throw new Response("Aucun PDF", { status: 404 });
  return new Response(new Uint8Array(terms.data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${terms.name.replace(/[^\x20-\x7e]|"/g, "") || "conditions-de-vente.pdf"}"`,
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
