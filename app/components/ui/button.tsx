import * as React from "react"
import { cn } from "~/lib/utils"
import { Slot } from "radix-ui"

/**
 * Bouton shadcn habillé par la charte (charte.css) : chaque variante pose la
 * classe que la charte connaît déjà (primary, danger, text-button, small,
 * icon-button). Le rendu reste celui de l'outil, à l'identique, y compris les
 * réglages propres à chaque écran (en-tête de pièce, barre du mood board…).
 * ghost, sans équivalent dans la charte, passe par les jetons via Tailwind.
 */
const VARIANTES = {
  default: "",
  outline: "",
  secondary: "",
  primary: "primary",
  destructive: "danger",
  link: "text-button",
  ghost: "border-transparent bg-transparent shadow-none hover:border-transparent hover:bg-accent",
} as const

const TAILLES = {
  default: "",
  sm: "small",
  compact: "small",
  icon: "icon-button",
  "icon-sm": "icon-button small",
} as const

type ButtonVariants = {
  variant?: keyof typeof VARIANTES | null
  size?: keyof typeof TAILLES | null
  className?: string
}

function buttonVariants({ variant, size, className }: ButtonVariants = {}) {
  return cn(VARIANTES[variant ?? "default"], TAILLES[size ?? "default"], className)
}

type ButtonProps = Omit<React.ComponentProps<"button">, "variant" | "ref"> &
  Omit<ButtonVariants, "className"> & {
    asChild?: boolean
  }

// forwardRef : React 18 ne transmet pas ref à un composant fonction, et Radix
// (asChild) en a besoin pour placer le focus.
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "default", size = "default", asChild = false, ...props },
  ref,
) {
  const Comp = asChild ? Slot.Root : "button"
  return (
    <Comp
      ref={ref}
      data-slot="button"
      className={buttonVariants({ variant, size, className }) || undefined}
      {...props}
    />
  )
})

export { Button, buttonVariants }
