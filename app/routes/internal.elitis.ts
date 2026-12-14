import type { LoaderFunctionArgs } from "react-router";
import { requireInternal } from "../services/internal.server";
import { elitisMissing, importElitis } from "../services/library.server";

export const config = { maxDuration: 300 };

export async function loader({ request }: LoaderFunctionArgs) {
  await requireInternal(request);
  const url = new URL(request.url);
  const headers = { "Cache-Control": "no-store" };
  const from = Number(url.searchParams.get("from") || "0");
  const count = Number(url.searchParams.get("count") || "40");
  if (!Number.isInteger(from) || from < 0 || !Number.isInteger(count) || count < 1 || count > 80) {
    return Response.json({ error: "Paramètres invalides." }, { status: 400, headers });
  }
  try {
    if (url.searchParams.get("missing") === "1") return Response.json(await elitisMissing(), { headers });
    return Response.json(await importElitis(from, count, url.searchParams.get("dry") === "1"), { headers });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Import impossible." }, { status: 502, headers });
  }
}
