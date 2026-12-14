import * as React from "react"
import { Label as LabelPrimitive } from "radix-ui"

/**
 * Libellé Radix habillé par la charte (libellé au-dessus du champ, écart
 * fixe : charte.css). Il garde le comportement Radix : un double clic sur le
 * libellé ne sélectionne pas son texte.
 */
function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root data-slot="label" className={className} {...props} />
}

export { Label }
