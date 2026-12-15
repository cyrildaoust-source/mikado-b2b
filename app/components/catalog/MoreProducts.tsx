import { useT } from "../../i18n/react";

export function MoreProducts({ loading, disabled, error, load }: {
  loading: boolean;
  disabled?: boolean;
  error: string | null;
  load: (retry: boolean) => void;
}) {
  const { t } = useT();
  return (
    <>
      {error && <span className="visually-hidden" role="alert">{t(error)}</span>}
      <button
        type="button"
        onClick={() => load(!!error)}
        disabled={disabled || loading}
        title={error ? t(error) : undefined}
      >
        {loading ? t("Chargement…") : error ? t("Réessayer") : t("Afficher plus de produits")}
      </button>
    </>
  );
}
