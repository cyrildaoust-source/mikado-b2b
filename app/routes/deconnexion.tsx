import { redirect, type ActionFunctionArgs } from "react-router";
import { isStandalone } from "../services/mode.server";
import { assertSameOrigin, currentUser, logout, logoutEverywhere } from "../services/auth.server";

export async function loader() {
  return redirect("/app");
}

export async function action({ request }: ActionFunctionArgs) {
  if (!isStandalone()) return redirect("/app");
  assertSameOrigin(request);
  const form = await request.clone().formData().catch(() => null);
  if (form?.get("intent") === "all") {
    const user = await currentUser(request);
    if (user) return logoutEverywhere(request, user.id);
  }
  return logout(request);
}
