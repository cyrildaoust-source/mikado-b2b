import { screenIntl } from "../../i18n/core";

const TZ = "Europe/Brussels";
export const orderDay = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), {
    day: "numeric",
    month: "short",
    timeZone: TZ,
  });
