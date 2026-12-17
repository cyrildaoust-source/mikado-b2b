import type { ReactNode } from "react";
import { Link, useSubmit } from "react-router";
import { useT } from "../i18n/react";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

export default function AccountActions({ role, fromAdmin, demo, title, label, className, children }: {
  role: string;
  demo?: boolean;
  fromAdmin?: boolean;
  className: string;
  title: string;
  label: string;
  children: ReactNode;
}) {
  const { t } = useT();
  const submit = useSubmit();
  return (
    <DropdownMenu defaultOpen modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" className={className} aria-label={label} title={title} variant="ghost">
          {children}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="end">
        <DropdownMenuItem asChild>
          <Link to="/app/compte">{t("Mon compte")}</Link>
        </DropdownMenuItem>
        {role !== "admin" && (
          <>
            <DropdownMenuItem asChild><Link to="/app/cabinet">{t("Mon bureau")}</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/app/pratique">{t("Ma pratique")}</Link></DropdownMenuItem>
          </>
        )}
        {role === "admin" && (
          <DropdownMenuItem asChild>
            <Link to="/mark">{t("Règles du design")}</Link>
          </DropdownMenuItem>
        )}
        {fromAdmin && (
          <DropdownMenuItem onSelect={() => submit({}, { method: "post", action: "/app/changer-de-vue" })}>
            {t("Revenir à l'administration")}
          </DropdownMenuItem>
        )}
        {!demo && <DropdownMenuItem onSelect={() => submit({}, { method: "post", action: "/deconnexion" })}>
          {t("Se déconnecter")}
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
