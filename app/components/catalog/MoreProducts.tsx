import { Button } from "../ui/button";
import { useT } from "../../i18n/react";

export function MoreProducts({ loading, disabled, error, load }: {
  loading: boolean;
  disabled?: boolean;
  error: string | null;
  load: () => void;
}) {
  const { t } = useT();
  const more = t("Afficher plus de produits");
  return (
    <>
      {error && <span className="visually-hidden" role="alert">{t(error)}</span>}
      <Button
        variant="secondary"
        type="button"
        onClick={load}
        disabled={disabled || loading}
        title={error ? t(error) : undefined}
      >
        <span>{loading ? t("Chargement…") : error ? t("Réessayer") : more}</span>
        <span aria-hidden="true">{more}</span>
      </Button>
    </>
  );
}
