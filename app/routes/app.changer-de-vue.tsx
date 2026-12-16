import { redirect, type ActionFunctionArgs } from "react-router";
import {
  requireUser,
  switchToAdmin,
  switchToArchitect,
} from "../services/auth.server";

export async function loader() {
  return redirect("/app");
}

export async function action({ request }: ActionFunctionArgs) {
  const user = await requireUser(request);
  if (user.fromAdmin) return switchToAdmin(request);
  if (user.role === "admin") {
    const form = await request.formData();
    return switchToArchitect(request, user.id, form.get("vue") === "studio");
  }
  throw new Response("Réservé à Mikado Deco", { status: 403 });
}
