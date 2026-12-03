import { Form } from "react-router";
import type { OfficeTeam } from "../../services/office.server";
import { initials } from "../../domain/account";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Brussels",
  });

/**
 * Équipe du bureau (Cyril, 03/12/2026) : les collègues au même numéro
 * d'entreprise partagent la fiche, le logo et le statut. La personne qui a
 * créé le bureau les invite ; une autre structure vient par le parrainage.
 */
export function OfficeTeamCard({
  team,
  editable,
  busy,
}: {
  team: OfficeTeam;
  editable: boolean;
  busy: boolean;
}) {
  return (
    <section className="list-card office-team" aria-labelledby="office-team-title">
      <div className="office-team-head">
        <h2 id="office-team-title">Équipe</h2>
        <p className="muted">
          Vos collègues signent leurs devis au nom du bureau. Leurs commandes
          comptent pour votre statut commun. Une autre structure, à un autre
          numéro, passe par le parrainage.
        </p>
      </div>
      <ul className="office-members">
        {team.members.map((m) => (
          <li key={m.id} className={m.active ? undefined : "is-off"}>
            <span className="office-initials" aria-hidden="true">
              {initials(m.name)}
            </span>
            <span className="office-who">
              <strong>
                {m.name}
                {m.me && <span className="muted"> · vous</span>}
              </strong>
              <small className="muted">
                {m.email}
                {" · "}
                {m.owner
                  ? "a créé le bureau"
                  : !m.active
                    ? "accès retiré"
                    : m.ready
                      ? m.lastLoginAt
                        ? `dernière visite le ${day(m.lastLoginAt)}`
                        : "accès ouvert"
                      : `invité le ${day(m.createdAt)}`}
              </small>
            </span>
            {editable && !m.owner && m.active && (
              <Form method="post" className="office-actions">
                <input type="hidden" name="colleague" value={m.id} />
                {!m.ready && (
                  <button className="text-button" name="intent" value="reinvite" disabled={busy}>
                    Nouveau lien
                  </button>
                )}
                <button
                  className="text-button"
                  name="intent"
                  value="remove"
                  disabled={busy}
                  onClick={(e) => {
                    if (!confirm(`Retirer l'accès de ${m.name} ? Ses devis restent dans le bureau.`))
                      e.preventDefault();
                  }}
                >
                  Retirer
                </button>
              </Form>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <Form method="post" className="office-invite">
          <h3>Inviter un collègue</h3>
          <div className="office-invite-fields">
            <label>
              Prénom
              <input name="firstName" autoComplete="off" required maxLength={80} />
            </label>
            <label>
              Nom
              <input name="lastName" autoComplete="off" required maxLength={80} />
            </label>
            <label className="office-invite-email">
              E-mail
              <input name="email" type="email" autoComplete="off" required maxLength={250} />
            </label>
          </div>
          <div className="office-invite-actions">
            <button className="primary" name="intent" value="invite" disabled={busy}>
              Envoyer l’invitation
            </button>
            <span className="muted">
              Un lien pour choisir son mot de passe, valable 7 jours.
            </span>
          </div>
        </Form>
      )}
    </section>
  );
}
