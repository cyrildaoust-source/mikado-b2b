import { useState } from "react";
import { useT } from "../i18n/react";
import { defaultShortcuts, ranking, shortcutLimit } from "../domain/admin-navigation";
import type { PalettePage } from "./CommandPalette";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Modal } from "./quote/Modal";

export default function AdminShortcuts({ pages, selected, usage, onSave, onClose }: {
  pages: PalettePage[];
  selected: string[];
  usage: string[];
  onSave: (paths: string[]) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [picked, setPicked] = useState(selected);
  const rows = ranking(usage);
  const frequent = rows.slice(0, shortcutLimit).map((r) => r.to);
  const label = (path: string) => pages.find((p) => p.to === path)?.label;
  return (
    <Modal title={t("Personnaliser le menu")} onClose={onClose} className="sm:max-w-2xl" stable="lg" footer={
      <footer className="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
        <Button type="button" variant="ghost" onClick={() => setPicked(defaultShortcuts)}>{t("Par défaut")}</Button>
        <Button type="button" disabled={!picked.length} onClick={() => onSave(picked)}>{t("Enregistrer")}</Button>
      </footer>
    }>
      <p className="m-0 max-w-(--mesure) text-sm text-muted-foreground">
        {t("Choisissez jusqu’à cinq raccourcis après Administration. Les autres pages restent dans Rubriques.")}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" disabled={!usage.length} onClick={() => setPicked(frequent)}>
          {t("Utiliser les plus consultées")}
        </Button>
        <span role="status" className="text-sm tabular-nums">{t("Raccourcis")} · {picked.length} / {shortcutLimit}</span>
      </div>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {rows.map(({ to, count }) => {
          const checked = picked.includes(to);
          return (
            <label key={to} className="flex min-h-touch cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-muted">
              <Checkbox checked={checked} disabled={!checked && picked.length >= shortcutLimit}
                aria-label={label(to)} onCheckedChange={(on) => {
                  setPicked(on ? [...picked, to] : picked.filter((p) => p !== to));
                }} />
              <span className="min-w-0 wrap-anywhere">{label(to)}</span>
              <span className="ml-auto text-muted-foreground tabular-nums">{count}</span>
            </label>
          );
        })}
      </div>
      <p className="m-0 max-w-(--mesure) text-sm text-muted-foreground">
        {t("Les chiffres indiquent vos 100 dernières ouvertures de rubriques sur cet appareil.")}
      </p>
    </Modal>
  );
}
