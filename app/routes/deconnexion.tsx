import { redirect, type ActionFunctionArgs } from "react-router";
import { assertSameOrigin, currentUser, logout, logoutEverywhere } from "../services/auth.server";

export async function loader() {
  return redirect("/app");
}

export async function action({ request }: ActionFunctionArgs) {
  assertSameOrigin(request);
  const form = await request.clone().formData().catch(() => null);
  if (form?.get("intent") === "all") {
    const user = await currentUser(request);
    if (user) return logoutEverywhere(request, user.id);
  }
  return logout(request);
}
