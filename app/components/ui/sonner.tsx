import type * as React from "react"
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { useT } from "~/i18n/react"

/**
 * Toasts shadcn (Sonner) à l'allure du bandeau de l'outil : pastille encre,
 * texte blanc, action soulignée (« Annuler », « Voir »). La pile, la durée,
 * le glissé pour fermer et l'annonce aux lecteurs d'écran viennent de Sonner.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { t } = useT()
  return (
    <Sonner
      theme="light"
      className="group"
      containerAriaLabel={t("Notifications")}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-fit max-w-[calc(var(--taille-100vw)-var(--espace-32))] items-center gap-3 rounded-md bg-foreground py-1.5 pr-1.5 pl-4 text-sm text-card shadow-lg",
          title: "min-w-0 truncate",
          actionButton:
            "min-h-control shrink-0 border-0 bg-transparent px-3 text-card underline underline-offset-3 shadow-none hover:bg-transparent hover:text-card",
          cancelButton:
            "min-h-control shrink-0 border-0 bg-transparent px-3 text-card shadow-none hover:bg-transparent hover:text-card",
        },
      }}
      style={
        {
          "--width": "fit-content",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
