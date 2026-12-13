import { createCookie } from "react-router";
import { asLang, isLang, langFromAcceptLanguage, type Lang } from "./core";

/**
 * Langue de l'interface du bureau (13/12/2026). Retenue dans un cookie d'un an,
 * lu sans base de données à chaque page, et dans le compte (User.locale) : une
 * connexion sur un autre appareil remet la langue du compte.
 */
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

/** Langue choisie (cookie), sinon celle du navigateur, sinon le français. */
export async function requestLang(request: Request): Promise<Lang> {
  const header = request.headers.get("Cookie");
  const saved = header ? await cookie.parse(header).catch(() => null) : null;
  if (isLang(saved)) return saved;
  return langFromAcceptLanguage(request.headers.get("Accept-Language"));
}

export { asLang };
