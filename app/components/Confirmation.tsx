import { useCallback, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { ConfirmDialog } from "./ui/ConfirmDialog";

export type Question = {
  /** La question, en titre : « Retirer l'accès de Marie Dubois ? ». */
  title: string;
  /** Ce qui se passe ensuite, un paragraphe par ligne. */
  detail?: string;
  /** Libellé du bouton qui confirme, le verbe de l'action. */
  confirm: string;
  /** Action qui retire ou efface : bouton rouge. */
  danger?: boolean;
  /** Libellé du refus, quand « Annuler » prêterait à confusion. */
  cancel?: string;
};

type Pending = Question & { resolve: (ok: boolean) => void };

/**
 * Confirmation dans l'outil, à la place de `window.confirm` (skill baseline-ui :
 * une action irréversible passe par une fenêtre d'alerte), dans la fenêtre
 * commune ui/ConfirmDialog : Échap ou « Annuler » refuse.
 *
 *   const { ask, guard, guardClick, dialog } = useConfirmation();
 *   <Form onSubmit={guard({ title, confirm })}>…</Form>      // tout le formulaire
 *   <button onClick={guardClick({ title, confirm })}>…</button> // un seul bouton
 *   if (!(await ask({ title, confirm }))) return;              // dans du code
 *   …puis `{dialog}` dans le rendu.
 */
export function useConfirmation() {
  const [pending, setPending] = useState<Pending | null>(null);
  const confirmed = useRef(new WeakSet<HTMLFormElement>());

  const ask = useCallback(
    (q: Question) =>
      new Promise<boolean>((resolve) => setPending({ ...q, resolve })),
    [],
  );

  const guard = (q: Question) => (e: FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    if (confirmed.current.delete(form)) return;
    e.preventDefault();
    const native = e.nativeEvent;
    const submitter = native instanceof SubmitEvent ? native.submitter : null;
    void ask(q).then((ok) => {
      if (!ok || !form.isConnected) return;
      confirmed.current.add(form);
      form.requestSubmit(submitter instanceof HTMLElement ? submitter : null);
    });
  };

  const guardClick = (q: Question) => (e: MouseEvent<HTMLButtonElement>) => {
    const button = e.currentTarget;
    e.preventDefault();
    void ask(q).then((ok) => {
      if (ok && button.isConnected) button.form?.requestSubmit(button);
    });
  };

  const answer = (ok: boolean) => {
    if (!pending) return;
    setPending(null);
    pending.resolve(ok);
  };
  const dialog = pending ? (
    <ConfirmDialog
      title={pending.title}
      confirmLabel={pending.confirm}
      cancelLabel={pending.cancel}
      danger={pending.danger}
      onConfirm={() => answer(true)}
      onClose={() => answer(false)}
    >
      {(pending.detail ?? "")
        .split(/\n+/)
        .filter(Boolean)
        .map((p, i) => (
          <p key={i}>{p}</p>
        ))}
    </ConfirmDialog>
  ) : null;

  return { ask, guard, guardClick, dialog };
}
