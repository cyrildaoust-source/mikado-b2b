import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../ui/accordion";
import { Link } from "react-router";
import { Button } from "../ui/button";
import type { BrandSystem } from "../../domain/brand-system";

export default function DesignUsages({ items, pro }: { items: BrandSystem["components"]; pro: boolean }) {
  return (
    <Accordion type="multiple">
      {items.map(({ name, selector, source, files, uses }) => (
        <AccordionItem key={name} value={name} className="border-0">
          <AccordionTrigger className="items-center gap-2 bg-transparent text-foreground">
            <span className="mr-auto wrap-anywhere">{name}</span>
            <span className="text-xs text-muted-foreground">
              {uses} usage{uses > 1 ? "s" : ""}
            </span>
          </AccordionTrigger>
          <AccordionContent className="wrap-anywhere">
            <span className="text-sm">
              {source}
              {!pro && " · " + selector}
            </span>
            <ul className="m-0 list-none p-0 text-muted-foreground">
              {files.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            {!files.length && "Aucun usage direct."}
            {pro && (
              <Button asChild variant="link" size="sm">
                <Link to={"/mark?composant=" + name}>Voir les états</Link>
              </Button>
            )}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
