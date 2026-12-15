import { INTL, type Lang } from "../../i18n/core";

const TZ = "Europe/Brussels";
export const orderDay = (lang: Lang, iso: string) =>
  new Date(iso).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "short",
    timeZone: TZ,
  });
