import * as React from "react"

/** Zone de texte shadcn habillée par la charte, comme Input. */
const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentPropsWithoutRef<"textarea">>(
  function Textarea(props, ref) {
    return <textarea ref={ref} data-slot="textarea" {...props} />
  },
)

export { Textarea }
