/**
 * ConfirmAction (audit, constat 2) : bouton d'un formulaire existant qui,
 * avant l'envoi, ouvre une AlertDialog disant ce qui part et à qui
 * (« Un e-mail part à jean@… », « 12 architectes passent de 12 % à 14 % »).
 * Le bouton d'action soumet ensuite le formulaire tel quel (Form ou
 * fetcher.Form), avec le `name`/`value` du bouton : l'action serveur ne change
 * pas. Remplace window.confirm().
 *
 *   <Form method="post">
 *     <input type="hidden" name="id" value={r.id} />
 *     <ConfirmAction name="intent" value="invite"
 *       title="Créer l'accès ?" description={`Un e-mail part à ${r.email}.`}
 *       confirmLabel="Créer et envoyer">Créer l'accès</ConfirmAction>
 *   </Form>
 */
import { useRef, useState, type ReactNode } from "react";
import { useActionData, useNavigation } from "react-router";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";
import { useSettled } from "./undo";
import type { UndoAction } from "../../lib/undo";
import { useT } from "../../i18n/react";
import { buttonVariants } from "./button";
import { cn } from "~/lib/utils";
import type { VariantProps } from "class-variance-authority";

type Content = ReactNode | ((form: FormData) => ReactNode);

export type ConfirmActionProps = {
  /** Contenu du bouton dans la page. */
  children: ReactNode;
  /** Titre de la fenêtre, en question courte : « Écarter la demande ? ». */
  title: Content;
  /** Ce qui part et à qui. Une fonction reçoit les champs du formulaire à l'ouverture. */
  description?: Content;
  /** Bouton d'action, nommé par l'effet : « Envoyer l'e-mail ». */
  confirmLabel: string;
  /** `danger` pour retirer, couper, supprimer. */
  tone?: "primary" | "danger";
  /** false : envoi direct, sans fenêtre (ex. « Rouvrir l'accès »). */
  confirm?: boolean;
  /** Champ du bouton envoyé avec le formulaire. */
  name?: string;
  value?: string;
  /** Formulaire visé par id, si le bouton est hors de la balise form. */
  form?: string;
  className?: string;
  /** Dessin du bouton shadcn (`Button`) ; sans variante, le bouton garde `className` seul. */
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
  disabled?: boolean;
  /** Sans formulaire : appelé à la place de l'envoi. */
  onConfirm?: () => void;
  /**
   * Action réversible envoyée par un `<Form>` (navigation) : après une réponse
   * sans erreur, le toast « Annuler » et Cmd+Z proposent cette action inverse.
   * Pour un fetcher.Form, utiliser useUndoAfter(fetcher, …).
   */
  undo?: UndoAction;
  "aria-label"?: string;
  /** Envoi sans contrôle des champs requis (ex. supprimer une ligne d'un tableau). */
  formNoValidate?: boolean;
};

export function ConfirmAction({
  children,
  title,
  description,
  confirmLabel,
  tone = "primary",
  confirm = true,
  name,
  value,
  form,
  className,
  variant,
  size,
  disabled,
  onConfirm,
  undo,
  formNoValidate,
  ...rest
}: ConfirmActionProps) {
  const { t } = useT();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<FormData | null>(null);
  // Action inverse figée à l'envoi : la ligne a changé quand la réponse arrive.
  const armed = useRef<UndoAction | null>(null);
  const sentFields = useRef<FormData | null>(null);
  const nav = useNavigation();
  const actionData = useActionData();
  useSettled(nav.state, nav.formData, actionData, (sent) => {
    // Seul l'envoi parti de ce bouton : mêmes champs que ceux confirmés.
    const inverse = armed.current;
    if (!inverse || !sameFields(sent, sentFields.current)) return null;
    armed.current = null;
    return inverse;
  });
  const owner = () => button.current?.form ?? null;
  const send = () => {
    if (onConfirm) return onConfirm();
    const f = owner();
    if (!f || !button.current) return;
    armed.current = undo ?? null;
    sentFields.current = new FormData(f, button.current);
    f.requestSubmit(button.current);
  };
  const render = (c: Content | undefined) =>
    typeof c === "function" ? c(fields ?? new FormData()) : c;
  return (
    <>
      <button
        ref={button}
        type={onConfirm ? "button" : "submit"}
        name={name}
        value={value}
        form={form}
        data-slot={variant ? "button" : undefined}
        data-variant={variant ?? undefined}
        className={variant ? cn(buttonVariants({ variant, size }), className) : className}
        disabled={disabled}
        aria-label={rest["aria-label"]}
        formNoValidate={formNoValidate}
        onClick={(e) => {
          const f = owner();
          // Champs requis vides : le navigateur les signale, pas de fenêtre.
          if (f && !onConfirm && !formNoValidate && !f.checkValidity()) return;
          e.preventDefault();
          if (!confirm) return send();
          if (f) {
            const fd = new FormData(f, button.current);
            setFields(fd);
          }
          setOpen(true);
        }}
      >
        {children}
      </button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{render(title)}</AlertDialogTitle>
            {description ? (
              <AlertDialogDescription>
                {render(description)}
              </AlertDialogDescription>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annuler")}</AlertDialogCancel>
            <AlertDialogAction variant={tone === "danger" ? "destructive" : "default"} onClick={send}>
              {confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function sameFields(a: FormData, b: FormData | null) {
  if (!b) return false;
  const flat = (fd: FormData) =>
    [...fd.entries()]
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : v.name}`)
      .sort()
      .join("&");
  return flat(a) === flat(b);
}

export type ConfirmOptions = {
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
};

/**
 * Confirmation à la demande, pour du code qui envoie lui-même (fetch,
 * fetcher.submit) — remplace `if (!window.confirm(q)) return;` :
 *
 *   const [ask, confirmDialog] = useConfirm();
 *   if (!(await ask({ title: "Retirer 3 matières ?", confirmLabel: "Retirer", tone: "danger" }))) return;
 *   …
 *   return <>{confirmDialog}…</>;
 */
export function useConfirm(): [
  (o: ConfirmOptions) => Promise<boolean>,
  ReactNode,
] {
  const { t } = useT();
  const [asked, setAsked] = useState<
    (ConfirmOptions & { resolve: (ok: boolean) => void }) | null
  >(null);
  const ask = (o: ConfirmOptions) =>
    new Promise<boolean>((resolve) => setAsked({ ...o, resolve }));
  const close = (ok: boolean) => {
    asked?.resolve(ok);
    setAsked(null);
  };
  const dialog = (
    <AlertDialog open={Boolean(asked)} onOpenChange={(o) => !o && close(false)}>
      {asked && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asked.title}</AlertDialogTitle>
            {asked.description ? (
              <AlertDialogDescription>
                {asked.description}
              </AlertDialogDescription>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annuler")}</AlertDialogCancel>
            <AlertDialogAction
              variant={asked.tone === "danger" ? "destructive" : "default"}
              onClick={() => close(true)}
            >
              {asked.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
  return [ask, dialog];
}
