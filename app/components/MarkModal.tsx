import { lazy, Suspense, type ComponentProps } from "react";

const Modal = lazy(() => import("./quote/Modal").then(({ Modal }) => ({ default: Modal })));

export function MarkModal(props: ComponentProps<typeof Modal>) {
  return (
    <Suspense fallback={<span className="sr-only" role="status">Chargement…</span>}>
      <Modal {...props} />
    </Suspense>
  );
}
