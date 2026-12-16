import { INTL, type Lang } from "../../i18n/core";
import { useState, type FormEvent, type ReactNode } from "react";
import { Form, useSubmit } from "react-router";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { OfficeTeam } from "../../services/office.server";
import { initials } from "../../domain/account";
import { Champ, useVerification } from "../form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../../domain/form-messages";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";
import { Input } from "~/components/ui/input";

const day = (lang: Lang, iso: string) =>
  new Date(iso).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Brussels",
  });

/**
 * Équipe du bureau (Cyril, 03/12/2026) : les collègues au même numéro
 * d'entreprise partagent la fiche, le logo et le statut. La personne qui a
 * créé le bureau les invite ; une autre structure vient par le parrainage.
 */
/** Geste en attente de confirmation : ce qui part, et le formulaire à envoyer. */
type Pending = {
  title: string;
  body: ReactNode;
  label: string;
  danger?: boolean;
  data: FormData;
};

export function OfficeTeamCard({
  team,
  house = false,
  firm,
  editable,
  busy,
}: {
  team: OfficeTeam;
  house?: boolean;
  /** Nom du bureau, pour dire ce que reçoit la personne invitée. */
  firm: string;
  editable: boolean;
  busy: boolean;
}) {
  const { t, tx, lang } = useT();
  const check = useVerification();
  const submit = useSubmit();
  const [pending, setPending] = useState<Pending | null>(null);
  // Chaque geste sur un collègue passe par une confirmation qui dit ce qui
  // change pour lui (audit du 15/12/2026, constat 1).
  const ask = (p: Omit<Pending, "data">, data: Record<string, string> | FormData) => {
    const fd = data instanceof FormData ? data : new FormData();
    if (!(data instanceof FormData)) for (const [k, v] of Object.entries(data)) fd.append(k, v);
    setPending({ ...p, data: fd });
  };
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
  const others = (id: number) => team.members.filter((o) => o.active && o.id !== id);
  const invite = (e: FormEvent<HTMLFormElement>) => {
    check.props.onSubmit(e);
    if (e.defaultPrevented) return;
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("intent", "invite");
    const name = `${fd.get("firstName")} ${fd.get("lastName")}`.trim();
    ask(
      {
        title: t("Inviter {name} ?", { name }),
        body: tx("{email} reçoit un e-mail pour rejoindre {firm}, avec un lien valable 7 jours.", {
          email: <strong>{String(fd.get("email"))}</strong>,
          firm: firm || t("votre bureau"),
        }),
        label: t("Inviter"),
      },
      fd,
    );
  };
  return (
    <section className="list-card office-team" aria-labelledby="office-team-title">
      <div className="office-team-head">
        <h2 id="office-team-title">{t("Équipe")}</h2>
        <p className="muted">{t("Vos collègues signent au nom du bureau.")}</p>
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
                        ? t("dernière visite le {v1}", { v1: day(lang, m.lastLoginAt) })
                        : t("accès ouvert")
                      : t("invité le {v1}", { v1: day(lang, m.createdAt) })}
              </small>
            </span>
            {!m.owner && m.active && !m.canCommit && (
              <small className="muted">{t("Prépare sans engager le bureau")}</small>
            )}
            {editable && !m.owner && m.active && (
              <div className="office-actions">
                {/* Constat 03 : préparer sans envoyer, commander ni contresigner. */}
                <Button variant="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    ask(
                      m.canCommit
                        ? {
                            title: t("Limiter {name} à la préparation ?", { name: m.name }),
                            body: t("{name} prépare encore des devis, mais n’envoie plus, ne commande plus et ne contresigne plus.", { name: m.name }),
                            label: t("Limiter"),
                          }
                        : {
                            title: t("Autoriser {name} à engager le bureau ?", { name: m.name }),
                            body: t("{name} pourra envoyer des devis, commander et contresigner au nom du bureau.", { name: m.name }),
                            label: t("Autoriser"),
                          },
                      { intent: m.canCommit ? "commit-off" : "commit-on", colleague: String(m.id) },
                    )
                  }
                >
                  {m.canCommit ? t("Limiter à la préparation") : t("Autoriser à engager le bureau")}
                </Button>
                {!m.ready && (
                  <Button variant="secondary"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      ask(
                        {
                          title: t("Renvoyer l’invitation ?"),
                          body: t("{email} reçoit un nouveau lien, valable 7 jours. L’ancien ne fonctionne plus.", { email: m.email }),
                          label: t("Renvoyer l’invitation"),
                        },
                        { intent: "reinvite", colleague: String(m.id) },
                      )
                    }
                  >
                    {t("Renvoyer l’invitation")}
                  </Button>
                )}
                <Button variant="destructive"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    ask(
                      {
                        title: t("Retirer l’accès de {name} ?", { name: m.name }),
                        body: t("{name} ne peut plus se connecter. Ses devis restent dans le bureau.", { name: m.name }),
                        label: t("Retirer l’accès"),
                        danger: true,
                      },
                      { intent: "remove", colleague: String(m.id) },
                    )
                  }
                >
                  {t("Retirer l’accès")}
                </Button>
              </div>
            )}
            {editable && !m.me && others(m.id).length > 0 && (
              <Form
                method="post"
                className="office-actions office-transfer"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const to = others(m.id).find((o) => String(o.id) === fd.get("to"));
                  if (!to) return;
                  fd.set("intent", "transfer");
                  ask(
                    {
                      title: t("Transférer les devis de {name} ?", { name: m.name }),
                      body: t("Tous les devis de {name} passent à {to}, qui les suit désormais.", { name: m.name, to: to.name }),
                      label: t("Transférer"),
                    },
                    fd,
                  );
                }}
              >
                <input type="hidden" name="colleague" value={m.id} />
                <label>
                  {t("Reprise de ses devis par")}
                  <NativeSelect name="to" defaultValue="" required>
                    <option value="" disabled>
                      {t("Choisir")}
                    </option>
                    {others(m.id).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <Button variant="secondary" disabled={busy}>{t("Transférer")}</Button>
              </Form>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <Form method="post" className="office-invite" {...check.props} onSubmit={invite}>
          <h3>{t("Inviter un collègue")}</h3>
          <div className="office-invite-fields">
            <Champ label={t("Prénom")} erreur={check.erreurs.firstName}>
              <Input
                name="firstName"
                autoComplete="off"
                required
                maxLength={80}
                data-requis={t("Indiquez le prénom.")}
              />
            </Champ>
            <Champ label={t("Nom")} erreur={check.erreurs.lastName}>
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
              className="office-invite-email"
              erreur={check.erreurs.email}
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
            <Button variant="secondary" disabled={busy}>{t("Inviter")}</Button>
          </div>
        </Form>
      )}
      {pending && (
        <ConfirmDialog
          title={pending.title}
          confirmLabel={pending.label}
          danger={pending.danger}
          busy={busy}
          onClose={() => setPending(null)}
          onConfirm={() => {
            submit(pending.data, { method: "post" });
            setPending(null);
          }}
        >
          <p>{pending.body}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
