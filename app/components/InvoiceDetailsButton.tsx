import { Ellipsis } from "lucide-react";
import { useT } from "../i18n/react";
import { TooltipButton, TooltipProvider } from "./ui/tooltip";

export default function InvoiceDetailsButton(props: { "aria-label": string; onClick: () => void }) {
  const { t } = useT();
  return (
    <TooltipProvider delayDuration={400}>
      <TooltipButton hint={t("Voir le détail")} {...props}>
        <Ellipsis aria-hidden />
      </TooltipButton>
    </TooltipProvider>
  );
}
