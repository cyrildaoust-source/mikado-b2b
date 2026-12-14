import * as React from "react"

/**
 * Champ shadcn habillé par la charte : rayon, hauteur, fond et anneau de
 * focus viennent des règles de champ de charte.css et des écrans, à
 * l'identique de l'<input> qu'il remplace.
 */
const Input = React.forwardRef<HTMLInputElement, React.ComponentPropsWithoutRef<"input">>(
  function Input(props, ref) {
    return <input ref={ref} data-slot="input" {...props} />
  },
)

export { Input }
