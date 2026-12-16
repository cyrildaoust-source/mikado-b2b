import Lightbox from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { sized } from "./image";

export default function ProposalLightbox({ src, name, onClose }: {
  src: string;
  name: string;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <Lightbox
      open close={onClose}
      plugins={[Zoom]}
      carousel={{ finite: true, preload: 0 }}
      controller={{ closeOnBackdropClick: true, aria: true }}
      slides={[{ src: sized(src, 1800), alt: name }]}
      labels={{ Close: t(LIBELLES.fermer), "Zoom in": t("Zoomer"), "Zoom out": t("Dézoomer"), Lightbox: name }}
      render={{
        buttonPrev: () => null,
        buttonNext: () => null,
        slideFooter: () => <span className="cp-zoom-caption">{name}</span>,
      }}
    />
  );
}
