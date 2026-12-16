import { INTL, type Lang } from "../../i18n/core";
import { useT } from "../../i18n/react";
import type { ActiveShare } from "../../services/share.server";

export const shareDay = (lang: Lang, iso: string) =>
  new Date(iso).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Brussels",
  });

/** État du lien client, sur une ligne, sous le titre du devis. */
export function ShareStatus({ share }: { share: ActiveShare | null }) {
  const { t, lang } = useT();

  if (!share) return null;

  const text = share.replaced
    ? t("Lien R{n} fermé", { n: share.publishedNumber ?? 1 })
    : share.expired
      ? t("Lien expiré")
      : [
          t("Lien R{n}", { n: share.publishedNumber ?? 1 }),
          share.mailedAt
            ? t("envoyé le {v1}", { v1: shareDay(lang, share.mailedAt) })
            : share.copiedAt
              ? t("copié le {v1}", { v1: shareDay(lang, share.copiedAt) })
              : t("pas encore envoyé"),
          share.views
            ? t("ouvert {views} fois", { views: share.views })
            : t("pas encore ouvert"),
        ].join(" · ");

  return <small className="share-status">{text}</small>;
}
