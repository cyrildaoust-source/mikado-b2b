import { screenIntl } from "../../i18n/core";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Form, useNavigation, useSubmit } from "react-router";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type {
  Credit,
  FilleulSummary,
  Statement,
} from "../../services/referral.server";
import {
  REFERRAL_MONTHS,
  REFERRAL_RATE,
  STAGES,
  simulate,
  stageIndex,
} from "../../domain/referral";
import { money } from "../../domain/format";
import { APP_NAME } from "../../domain/brand";
import { useT } from "../../i18n/react";

// Parrainage d'une architecte : sur « Mon compte » pour elle (Cyril,
// 03/12/2026), et sur « Parrainage » pour Mikado Deco qui ouvre sa page.

const TZ = "Europe/Brussels";
export const date = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: TZ,
  });

export type ReferralData = {
  link: string;
  first: string;
  earned: number;
  pending: number;
  open: number;
  filleuls: FilleulSummary[];
  statements: Statement[];
  credit: Credit;
};

/** Lien, chiffres, étapes, filleuls, crédit et simulateur. */
export function ReferralSections({ data }: { data: ReferralData }) {
  const { t, tx } = useT();
  const count = data.filleuls.length;
  return (
    <>
      <section className="ref-hero" aria-label={t("Votre lien et vos commissions")}>
        <div className="ref-hero-share">
          <h2>{t("Votre lien personnel")}</h2>
          <p className="ref-hero-text">
            {t("Le bureau demande son accès. Accepté, il devient votre filleul.")}
          </p>
          <ShareLink link={data.link} first={data.first} />
        </div>
        {/* Constat 44 : d'abord ce qui est disponible, puis à venir, déduit et versé. */}
        <dl className="ref-hero-stats">
          <div className="ref-stat ref-stat-main">
            <dt>{t("Crédit disponible")}</dt>
            <dd>{money(data.credit.balance + data.open)}</dd>
          </div>
          <div className="ref-stat">
            <dt>{t("À venir")}</dt>
            <dd>{money(data.pending)}</dd>
          </div>
          <div className="ref-stat">
            <dt>{t("Déjà déduit")}</dt>
            <dd>{money(data.credit.deducted)}</dd>
          </div>
          {data.credit.paidOut > 0 && (
            <div className="ref-stat">
              <dt>{t("Versé")}</dt>
              <dd>{money(data.credit.paidOut)}</dd>
            </div>
          )}
          <div className="ref-stat">
            <dt>{count > 1 ? t("Filleuls") : t("Filleul")}</dt>
            <dd>{count}</dd>
          </div>
        </dl>
      </section>

      <ol className="ref-steps" aria-label={t("Comment ça marche")}>
        <li>
          <span className="ref-step-n">1</span>
          <strong>{t("Partagez votre lien")}</strong>
          <span>
            {t("Par e-mail, WhatsApp ou de vive voix.")}
          </span>
        </li>
        <li>
          <span className="ref-step-n">2</span>
          <strong>{t("Le bureau rejoint l'outil")}</strong>
          <span>
            {t("Mikado Pro ouvre son accès, avec ses prix pro.")}
          </span>
        </li>
      </ol>

      <section className="list-card ref-list" aria-labelledby="ref-list-title">
        <div className="ref-section-head">
          <h2 id="ref-list-title">{t("Vos filleuls")}</h2>
          {count > 0 && (
            <span className="muted">
              {count} {count > 1 ? t("bureaux") : t("bureau")}
            </span>
          )}
        </div>
        {count ? (
          <ul className="ref-filleuls">
            {data.filleuls.map((f) => (
              <FilleulRow key={f.key} f={f} />
            ))}
          </ul>
        ) : (
          <div className="empty-state ref-empty">
            <p>{t("Pas encore de filleul.")}</p>
          </div>
        )}
      </section>

      {(data.statements.length > 0 || data.open !== 0) && (
        <section
          className="list-card ref-statements"
          aria-labelledby="ref-st-title"
        >
          <div className="ref-section-head">
            <h2 id="ref-st-title">{t("Votre crédit")}</h2>
            <span className="ref-credit-balance">
              {money(data.credit.balance + data.open)}
            </span>
          </div>
          <p className="muted ref-credit-help">
            {t("Vos commissions acquises sont déduites de votre prochaine facture Mikado Deco. Le reste vous est versé en fin d’année.")}
          </p>
          <CreditLedger
            statements={data.statements}
            credit={data.credit}
            open={data.open}
          />
        </section>
      )}

      <Simulator />
    </>
  );
}

/**
 * Crédit du parrain, mouvement par mouvement : relevés figés (+), crédit déduit
 * d'une facture ou versé (−). Le solde est la somme.
 */
export function CreditLedger({
  statements,
  credit,
  open,
  payout,
}: {
  statements: Statement[];
  credit: Credit;
  open: number;
  payout?: number;
}) {
  const { t, tx } = useT();
  const busy = useNavigation().state !== "idle";
  const ask = useFormConfirm();
  const moves = [
    ...statements.map((st) => ({
      key: `s${st.id}`,
      at: st.createdAt,
      title: `Relevé ${st.number}`,
      detail: `commissions payées jusqu'au ${date(st.until)}`,
      amount: st.total,
      cancelled: false,
    })),
    ...credit.uses.map((u) => ({
      key: `u${u.id}`,
      at: u.at,
      title: u.kind === "payout" ? "Versement" : "Déduit de la facture",
      detail:
        u.kind === "payout"
          ? u.label.replace(/^Versé · /, "")
          : u.label.replace(/^Facture /, ""),
      amount: -u.amount,
      cancelled: Boolean(u.cancelledAt),
    })),
  ]
    // Le plus récent en haut ; à la même seconde, la déduction suit son relevé.
    .sort((a, b) => b.at.localeCompare(a.at) || (a.key < b.key ? 1 : -1));
  return (
    <>
      <ul className="ref-st-list ref-ledger">
        {open !== 0 && (
          <li className="ref-ledger-open">
            <span className="ref-st-number">{t("Acquis")}</span>
            <span className="muted">{t("à relever")}</span>
            <strong>{money(open)}</strong>
            <span className="ref-st-wait">{t("Relevé à la prochaine facture")}</span>
          </li>
        )}
        {moves.map((m) => (
          <li key={m.key} className={m.cancelled ? "is-cancelled" : undefined}>
            <span className="ref-st-number">{m.title}</span>
            <span className="muted">{date(m.at)}</span>
            <strong>
              {m.amount > 0 ? "+" : "−"}
              {money(Math.abs(m.amount))}
            </strong>
            <span className={m.cancelled ? "ref-st-wait" : "ref-st-done"}>
              {m.detail}
              {m.cancelled ? t("· annulé par un avoir") : ""}
            </span>
          </li>
        ))}
      </ul>
      {payout !== undefined && credit.balance + open > 0 && (
        <Form
          method="post"
          className="ref-st-settle ref-payout"
          ref={ask.ref}
          onSubmit={ask.onSubmit}
        >
          <input type="hidden" name="intent" value="payout" />
          <input type="hidden" name="id" value={payout} />
          <input
            name="how"
            required
            minLength={3}
            placeholder={t("Virement du … ou référence")}
            aria-label={t("Référence du versement")}
          />
          <button disabled={busy}>
            {tx("Noter le versement de {v1}", { v1: money(credit.balance + open) })}
          </button>
          {ask.open && (
            <ConfirmDialog
              title={t("Noter le versement ?")}
              confirmLabel={t("Noter le versement")}
              busy={busy}
              onConfirm={ask.confirm}
              onClose={ask.close}
            >
              {t("Tout le crédit, {v1}, est noté comme versé : il passe à zéro. Aucun message ne part.", { v1: money(credit.balance + open) })}
            </ConfirmDialog>
          )}
        </Form>
      )}
    </>
  );
}

/**
 * Formulaire à confirmer (constat 1) : l'envoi ouvre la fenêtre de
 * confirmation, qui soumet le formulaire tel qu'il est rempli.
 */
export function useFormConfirm() {
  const submit = useSubmit();
  const ref = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  return {
    ref,
    open,
    onSubmit: (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setOpen(true);
    },
    close: () => setOpen(false),
    confirm: () => {
      if (ref.current) submit(ref.current);
      setOpen(false);
    },
  };
}

/** Bouton dont l'action part après confirmation, avec les données données. */
export function ConfirmButton({
  data,
  label,
  className,
  title,
  confirmLabel,
  danger = false,
  children,
}: {
  data: Record<string, string>;
  label: string;
  className?: string;
  title: string;
  confirmLabel: string;
  danger?: boolean;
  children: ReactNode;
}) {
  const submit = useSubmit();
  const busy = useNavigation().state !== "idle";
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <ConfirmDialog
          title={title}
          confirmLabel={confirmLabel}
          busy={busy}
          danger={danger}
          onConfirm={() => {
            submit(data, { method: "post" });
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        >
          {children}
        </ConfirmDialog>
      )}
    </>
  );
}

/** Le lien, et les façons de l'envoyer. */
export function ShareLink({ link, first }: { link: string; first: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  const message = `Bonjour, je travaille avec Mikado Pro pour mes projets : un catalogue de plus de 50 marques, des prix pro et des devis à notre nom. Voici mon lien pour demander ton accès : ${link}`;
  const subject = `${first ? `${first} t'invite` : "Invitation"} sur ${APP_NAME}`;
  return (
    <div className="ref-share">
      <div className="ref-link">
        <input
          readOnly
          aria-label={t("Votre lien de parrainage")}
          value={link}
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 2500);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? t("Lien copié") : t("Copier le lien")}
        </button>
      </div>
      <div className="ref-share-buttons">
        <a
          className="button"
          href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`}
        >
          {t("Envoyer par e-mail")}
        </a>
        <a
          className="button"
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
        >
          {t("WhatsApp")}
        </a>
        {canShare && (
          <button
            type="button"
            onClick={() =>
              navigator.share({ title: subject, text: message }).catch(() => {})
            }
          >
            {t("Partager…")}
          </button>
        )}
      </div>
    </div>
  );
}

export function FilleulRow({ f }: { f: FilleulSummary }) {
  const { t, tx } = useT();
  const at = stageIndex(f.stage);
  const total = f.earned + f.pending;
  return (
    <li className="ref-filleul">
      <div className="ref-filleul-who">
        <span className="ref-avatar" aria-hidden="true">
          {(f.firm || f.name).slice(0, 1).toUpperCase()}
        </span>
        <div>
          <strong>{f.firm || f.name}</strong>
          <span className="muted">
            {f.firm ? `${f.name} · ` : ""}
            {f.stage === "request" ? t("demande du") : t("depuis le")} {date(f.since)}
            {f.until && t(" · commission jusqu'au {v1}", { v1: date(f.until) })}
          </span>
        </div>
      </div>
      <ol className="ref-track" aria-label={t("Étape : {label}", { label: STAGES[at].label })}>
        {STAGES.map((s, i) => (
          <li
            key={s.key}
            className={i < at ? "done" : i === at ? "now" : ""}
            aria-current={i === at ? "step" : undefined}
          >
            <span>{s.label}</span>
          </li>
        ))}
      </ol>
      <div className="ref-filleul-gain">
        {f.excluded ? (
          <span className="ref-excluded">
            {tx("Sans commission : {v1}", { v1: f.excluded.toLowerCase() })}
          </span>
        ) : total > 0 ? (
          <>
            <strong>{money(total)}</strong>
            <span className="muted">
              {f.pending > 0 && f.earned > 0
                ? t("dont {v1} à venir", { v1: money(f.pending) })
                : f.pending > 0
                  ? t("à venir")
                  : t("acquise")}
            </span>
          </>
        ) : (
          <span className="muted">
            {f.until
              ? t("{REFERRAL_RATE} % jusqu'au {v2}", { REFERRAL_RATE, v2: date(f.until) })
              : t("en attente de Mikado Pro")}
          </span>
        )}
      </div>
    </li>
  );
}

const euros = (cents: number) =>
  new Intl.NumberFormat(screenIntl(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(cents / 100);

const VOLUMES = [20000, 50000, 100000, 200000];

/** « Et si… » : ce que rapporteraient n cabinets sur un an. */
function Simulator() {
  const { t, tx } = useT();
  const [n, setN] = useState(3);
  const [volume, setVolume] = useState(50000);
  const gain = simulate(n, volume * 100);
  return (
    <section className="ref-sim" aria-labelledby="ref-sim-title">
      <div className="ref-sim-controls">
        <h2 id="ref-sim-title">{t("Et si vous parrainiez…")}</h2>
        <label className="ref-sim-range">
          <span>
            <strong>{n}</strong> {n > 1 ? t("bureaux") : t("bureau")}
          </span>
          <input
            type="range"
            min={1}
            max={10}
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
            aria-label={t("Nombre de bureaux parrainés")}
          />
        </label>
        <div
          className="ref-sim-volumes"
          role="group"
          aria-label={t("Commandes par bureau et par an")}
        >
          <span className="muted">{t("Commandes par cabinet et par an, HTVA")}</span>
          <div className="price-switch">
            {VOLUMES.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={volume === v}
                onClick={() => setVolume(v)}
              >
                {v / 1000} k€
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="ref-sim-result" aria-live="polite">
        <div className="ref-sim-dots" aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className={i < n ? "on" : ""} />
          ))}
        </div>
        <p className="ref-sim-amount" aria-label={t("Exemple : {v1}", { v1: euros(gain) })}>
          {euros(gain)}
        </p>
        <p className="muted">
          {tx("de commission sur un an. Exemple : {REFERRAL_RATE} % de {v1} HTVA.", { REFERRAL_RATE: REFERRAL_RATE, v1: euros(n * volume * 100) })}
        </p>
      </div>
    </section>
  );
}

export function CopyButton({ text }: { text: string }) {
  const { t } = useT();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch {
          setDone(false);
        }
      }}
    >
      {done ? t("Lien copié") : t("Copier le lien")}
    </button>
  );
}
