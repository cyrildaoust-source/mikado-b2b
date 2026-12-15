import { screenIntl } from "../../i18n/core";
import { Form } from "react-router";
import { ConfirmAction } from "../ui/ConfirmAction";
import type { OfficeTeam } from "../../services/office.server";
import { initials } from "../../domain/account";
import { Champ, useVerification } from "../form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../../domain/form-messages";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), {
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
  house = false,
  editable,
  busy,
}: {
  team: OfficeTeam;
  /** Compte Mikado Studio : l'équipe partage déjà tous ses devis. */
  house?: boolean;
  editable: boolean;
  busy: boolean;
}) {
  const { t } = useT();
  const check = useVerification();
  // Rien à inviter : toute la boutique voit, modifie et signe déjà les devis
  // des autres (Cyril, 07/12/2026).
  if (house)
    return (
      <section className="list-card office-team" aria-labelledby="office-team-title">
        <div className="office-team-head">
          <h2 id="office-team-title">{t("Équipe")}</h2>
          <p className="muted">
            {t("Compte Mikado Studio : toute l’équipe partage déjà les devis.")}
          </p>
        </div>
      </section>
    );
  return (
    <section className="list-card office-team" aria-labelledby="office-team-title">
      <div className="office-team-head">
        <h2 id="office-team-title">{t("Équipe")}</h2>
        <p className="muted">
          {t("Vos collègues signent au nom du bureau, sauf ceux limités à la préparation. Leurs commandes comptent pour votre statut. Un autre numéro d’entreprise passe par le parrainage.")}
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
                {m.me && <span className="muted"> {" "}{t("· vous")}</span>}
              </strong>
              <small className="muted">
                {m.email}
                {" · "}
                {m.owner
                  ? t("a créé le bureau")
                  : !m.active
                    ? t("accès retiré")
                    : m.ready
                      ? m.lastLoginAt
                        ? t("dernière visite le {v1}", { v1: day(m.lastLoginAt) })
                        : t("accès ouvert")
                      : t("invité le {v1}", { v1: day(m.createdAt) })}
              </small>
            </span>
            {!m.owner && m.active && !m.canCommit && (
              <small className="muted office-right">{t("Prépare sans engager le bureau")}</small>
            )}
            {editable && !m.owner && m.active && (
              <Form method="post" className="office-actions">
                <input type="hidden" name="colleague" value={m.id} />
                {/* Constat 03 : préparer sans envoyer, commander ni contresigner. */}
                <Button variant="outline"
                  name="intent"
                  value={m.canCommit ? "commit-off" : "commit-on"}
                  disabled={busy}
                >
                  {m.canCommit ? t("Limiter à la préparation") : t("Autoriser à engager le bureau")}
                </Button>
                {!m.ready && (
                  <Button variant="outline" name="intent" value="reinvite" disabled={busy}>
                    {t("Renvoyer l’invitation")}
                  </Button>
                )}
                <ConfirmAction
                  className="danger"
                  name="intent"
                  value="remove"
                  disabled={busy}
                  tone="danger"
                  title={t("Retirer l'accès de {name} ?", { name: m.name })}
                  description={t("{name} est déconnecté tout de suite. Ses devis restent dans le bureau.", { name: m.name })}
                  confirmLabel={t("Retirer l’accès")}
                >
                  {t("Retirer l’accès")}
                </ConfirmAction>
              </Form>
            )}
            {editable && !m.me && team.members.filter((o) => o.active && o.id !== m.id).length > 0 && (
              <Form method="post" className="office-actions office-transfer">
                <input type="hidden" name="colleague" value={m.id} />
                <label>
                  {t("Reprise de ses devis par")}
                  <NativeSelect name="to" defaultValue="">
                    <option value="" disabled>
                      {t("Choisir")}
                    </option>
                    {team.members
                      .filter((o) => o.active && o.id !== m.id)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                  </NativeSelect>
                </label>
                <Button variant="outline" name="intent" value="transfer" disabled={busy}>
                  {t("Transférer")}
                </Button>
              </Form>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <Form method="post" className="office-invite" {...check.props}>
          <h3>{t("Inviter un collègue")}</h3>
          <p className="muted form-consigne">
            {t("Les trois champs sont obligatoires.")}
          </p>
          <div className="office-invite-fields">
            <Champ label={t("Prénom")} requis erreur={check.erreurs.firstName}>
              <Input
                name="firstName"
                autoComplete="off"
                required
                maxLength={80}
                data-requis={t("Indiquez le prénom.")}
              />
            </Champ>
            <Champ label={t("Nom")} requis erreur={check.erreurs.lastName}>
              <Input
                name="lastName"
                autoComplete="off"
                required
                maxLength={80}
                data-requis={t("Indiquez le nom.")}
              />
            </Champ>
            <Champ
              label={t("Adresse e-mail professionnelle")}
              requis
              className="office-invite-email"
              erreur={check.erreurs.email}
              aide={t("Exemple : nom@cabinet.be")}
            >
              <Input
                name="email"
                type="email"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={250}
                pattern={EMAIL_PATTERN}
                data-requis={t("Adresse e-mail, ex. nom@cabinet.be.")}
                data-format={EMAIL_MESSAGE}
              />
            </Champ>
          </div>
          <div className="office-invite-actions">
            <Button name="intent" value="invite" disabled={busy}>
              {t("Envoyer l’invitation")}
            </Button>
            <span className="muted">
              {t("Lien valable 7 jours.")}
            </span>
          </div>
        </Form>
      )}
    </section>
  );
}
