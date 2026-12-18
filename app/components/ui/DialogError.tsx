import { useEffect, useRef } from "react";

/** Une action fixe peut déclencher une erreur hors de la partie visible du formulaire. */
export function DialogError({ children }: { children: string }) {
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    message.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [children]);
  return <p ref={message} role="alert" className="error">{children}</p>;
}
