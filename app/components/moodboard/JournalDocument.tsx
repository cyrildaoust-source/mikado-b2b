import { journalDate, type JournalEntry } from "../../domain/project-journal";
import { useT } from "../../i18n/react";
import type { T } from "../../i18n/core";

/** Une page du journal, commune au diaporama et aux documents exportés. */
export function JournalTable({ entries, t }: { entries: JournalEntry[]; t?: T }) {
  const { t: translate } = useT();
  const tt = t ?? translate;
  return (
    <section className="mbe-journal-table">
      <h2>{tt("Journal du projet")}</h2>
      <table>
        <caption>{tt("Tableau des révisions")}</caption>
        <thead>
          <tr>
            <th scope="col">{tt("Étape")}</th>
            <th scope="col">{tt("Date")}</th>
            <th scope="col">{tt("Modifications")}</th>
            <th scope="col">{tt("Planches")}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <th scope="row">
                <span>{String(entry.number).padStart(2, "0")}</span> {entry.title}
              </th>
              <td><time dateTime={entry.createdAt}>{journalDate(entry.createdAt)}</time></td>
              <td>{entry.changes || "—"}</td>
              <td data-label={tt("Planches")}>{entry.pages.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
