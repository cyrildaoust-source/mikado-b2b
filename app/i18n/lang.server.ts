import { createCookie } from "react-router";
import { asLang, isLang, langFromAcceptLanguage, type Lang } from "./core";

const cookie = createCookie("mikado_langue", {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 365,
});

export function langCookie(lang: Lang) {
  return cookie.serialize(lang);
}

export async function requestLang(request: Request): Promise<Lang> {
  const header = request.headers.get("Cookie");
  const saved = header ? await cookie.parse(header).catch(() => null) : null;
  if (isLang(saved)) return saved;
  return langFromAcceptLanguage(request.headers.get("Accept-Language"));
}

export { asLang };
