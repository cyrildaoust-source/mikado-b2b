import { useEffect, useRef, type ReactNode } from "react";
import { Link, useSubmit } from "react-router";
import { useT } from "../i18n/react";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

export default function AccountActions({ onOpen, role, fromAdmin, title, className, children }: {
  onOpen?: () => void;
  role: string;
  fromAdmin?: boolean;
  className: string;
  title: string;
  children: ReactNode;
}) {
  const { t } = useT();
  const submit = useSubmit();
  const opened = useRef(onOpen);
  useEffect(() => { opened.current?.(); }, []);
  return (
    <DropdownMenu defaultOpen modal={false} onOpenChange={(open) => open && onOpen?.()}>
      <DropdownMenuTrigger asChild>
        <Button type="button" className={className} title={title} variant="ghost">
          {children}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start">
        <DropdownMenuItem asChild>
          <Link to="/app/compte">{t("Mon compte")}</Link>
        </DropdownMenuItem>
        {role === "admin" && (
          <>
            <DropdownMenuItem asChild>
              <Link to="/mark">{t("Règles du design")}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => submit({ vue: "studio" }, { method: "post", action: "/app/changer-de-vue" })}>
              {t("Ouvrir Mikado Studio")}
            </DropdownMenuItem>
          </>
        )}
        {(role === "admin" || fromAdmin) && (
          <DropdownMenuItem onSelect={() => submit({}, { method: "post", action: "/app/changer-de-vue" })}>
            {fromAdmin ? t("Revenir à l'administration") : t("Ouvrir le compte architecte")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => submit({}, { method: "post", action: "/deconnexion" })}>
          {t("Se déconnecter")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
