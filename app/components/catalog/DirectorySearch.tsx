import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { useRef } from "react";
import { Search, X } from "lucide-react";
import { useT } from "../../i18n/react";

export function DirectorySearch({
  value,
  change,
  label,
}: {
  value: string;
  change: (value: string) => void;
  label: string;
}) {
  const { t } = useT();
  const field = useRef<HTMLInputElement>(null);
  function clear() {
    change("");
    field.current?.focus();
  }
  return (
    <div className="mk-search">
      <Search size={18} aria-hidden />
      <Input
        type="search"
        maxLength={100}
        value={value}
        ref={field}
        aria-label={label}
        placeholder={label}
        onChange={(event) => change(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) {
            event.preventDefault();
            clear();
          }
        }}
      />
      {value && (
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={t("Effacer la recherche")}
          onClick={clear}
        >
          <X size={16} />
        </Button>
      )}
    </div>
  );
}
