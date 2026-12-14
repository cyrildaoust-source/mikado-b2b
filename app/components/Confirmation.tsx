import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useT } from "../i18n/react";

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
 * une action irréversible passe par une fenêtre d'alerte). La fenêtre garde le
 * focus, Échap ou « Annuler » refuse, et le focus revient au bouton d'origine.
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
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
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

  const dialog = pending ? (
    <ConfirmDialog
      question={pending}
      onAnswer={(ok) => {
        setPending(null);
        pending.resolve(ok);
      }}
    />
  ) : null;

  return { ask, guard, guardClick, dialog };
}

function ConfirmDialog({
  question,
  onAnswer,
}: {
  question: Question;
  onAnswer: (ok: boolean) => void;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    // Le focus va sur « Annuler » : Entrée par réflexe ne détruit rien.
    cancel.current?.focus();
    return () => {
      dialog?.close();
      if (!opener?.isConnected) return;
      // Ouvreur rangé dans un menu refermé : le focus revient au bouton du menu.
      const menu = opener.closest("details:not([open])");
      (menu?.querySelector<HTMLElement>("summary") ?? opener).focus({
        preventScroll: true,
      });
    };
  }, []);
  const paragraphs: ReactNode[] = (question.detail ?? "")
    .split(/\n+/)
    .filter(Boolean)
    .map((p, i) => <p key={i}>{p}</p>);
  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      role="alertdialog"
      aria-labelledby={`${id}-titre`}
      aria-describedby={paragraphs.length ? `${id}-detail` : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onAnswer(false);
      }}
    >
      <header className="modal-head">
        <h2 id={`${id}-titre`}>{question.title}</h2>
      </header>
      {paragraphs.length > 0 && <div id={`${id}-detail`}>{paragraphs}</div>}
      <footer className="modal-actions">
        <button type="button" ref={cancel} onClick={() => onAnswer(false)}>
          {question.cancel ?? t("Annuler")}
        </button>
        <button
          type="button"
          className={question.danger ? "danger" : "primary"}
          onClick={() => onAnswer(true)}
        >
          {question.confirm}
        </button>
      </footer>
    </dialog>
  );
}
