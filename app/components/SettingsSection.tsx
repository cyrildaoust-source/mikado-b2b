import type { ReactNode } from "react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "./ui/accordion";

export function SettingsSection({ value, title, children }: {
  value: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <AccordionItem value={value} className="min-w-0 border-0 [&>h3]:m-0 [&>h3]:max-w-none">
      <AccordionTrigger className="max-w-none items-center border-0 bg-transparent shadow-none px-1 text-foreground">
        {title}
      </AccordionTrigger>
      <AccordionContent className="px-1">{children}</AccordionContent>
    </AccordionItem>
  );
}
