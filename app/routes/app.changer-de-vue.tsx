import { redirect, type ActionFunctionArgs } from "react-router";
import { isStandalone } from "../services/mode.server";
import {
  requireUser,
  switchToAdmin,
  switchToArchitect,
} from "../services/auth.server";

export async function loader() {
  return redirect("/app");
}

export async function action({ request }: ActionFunctionArgs) {
  if (!isStandalone()) return redirect("/app");
  const user = await requireUser(request);
  if (user.fromAdmin) return switchToAdmin(request);
  if (user.role === "admin") return switchToArchitect(request, user.id);
  throw new Response("Réservé à Mikado Deco", { status: 403 });
}
