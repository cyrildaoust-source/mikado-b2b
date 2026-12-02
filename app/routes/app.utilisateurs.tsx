import { useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import { createInvite, normalizeEmail } from "../services/auth.server";
import { readForm } from "../services/form.server";
import { purgeQuotes } from "../services/purge.server";
import { PURGE_WORD } from "../domain/purge";
import { acceptedHistory, listClasses } from "../services/classes.server";
import { loyaltyStatus, percent } from "../domain/dashboard";
import {
  FirmRefused,
  addMember,
  dismissMemberRequest,
  ensureFirmId,
  listFirms,
  openMemberRequests,
} from "../services/firm.server";
import { money } from "../domain/quote";

export const meta = () => [{ title: "Accès · Mikado Deco Pro" }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      house: true,
      active: true,
      lastLoginAt: true,
      passwordHash: true,
      firmOwner: true,
      firm: {
        select: { id: true, name: true, classId: true, createdAt: true },
      },
    },
  });
  const now = new Date();
  const [classes, history, firmChoices, requests] = await Promise.all([
    listClasses(),
    acceptedHistory(c.shop, null, now),
    listFirms(),
    openMemberRequests(),
  ]);
  // Classe par cabinet (Cyril, 02/12/2026) : une ligne par cabinet, avec ses
  // architectes, hors comptes boutique.
  const firms = new Map<
    number,
    {
      id: number;
      name: string;
      members: string[];
      classId: number | null;
      createdAt: Date;
    }
  >();
  for (const u of users) {
    if (u.role === "admin" || u.house || !u.active || !u.firm) continue;
    const f = firms.get(u.firm.id) || {
      id: u.firm.id,
      name: u.firm.name,
      members: [],
      classId: u.firm.classId,
      createdAt: u.firm.createdAt,
    };
    f.members.push(u.name);
    firms.set(f.id, f);
  }
  return {
    users: users.map(({ passwordHash, firm, ...u }) => ({
      ...u,
      ready: !!passwordHash,
      firmId: firm?.id ?? null,
      firmName: firm?.name ?? "",
    })),
    firms: [...firms.values()].map((f) => {
      const status = loyaltyStatus(
        classes,
        f.classId,
        history.get(f.id) || [],
        f.createdAt,
        now,
      );
      return {
        id: f.id,
        name: f.name || `Cabinet de ${f.members[0]}`,
        members: f.members,
        classId: f.classId,
        volume: status.volume,
        current: status.current,
        guarantee: status.guarantee,
      };
    }),
    firmChoices,
    requests,
    classes,
    me: c.user?.id ?? null,
  };
}

const newUser = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(250),
  // Type d'accès : architecte, compte boutique de Mikado Deco (fait des devis,
  // facturés au client) ou équipe (tableau de bord, règle l'outil).
  kind: z.enum(["architect", "house", "team"]).default("architect"),
  // Cabinet d'un architecte : un nouveau, ou un cabinet existant.
  firm: z.union([z.literal("new"), z.coerce.number().int().positive()]).default("new"),
});

// L'adresse de la page ouverte : un lien créé sur une Preview mène à cette Preview.
function inviteUrl(request: Request, token: string) {
  return `${new URL(request.url).origin}/invitation/${token}`;
}

const classInput = z.object({
  name: z.string().trim().min(1).max(60),
  // Saisie belge : « 12,5 » comme « 12.5 ».
  discount: z.coerce.number().min(0).max(100),
  threshold: z.coerce.number().min(0).max(100000000),
});
function readClass(form: FormData) {
  const raw = (k: string) =>
    String(form.get(k) ?? "")
      .replace(/\s/g, "")
      .replace(",", ".");
  return classInput.safeParse({
    name: form.get("name"),
    discount: raw("discount"),
    threshold: raw("threshold") || "0",
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request),
    intent = String(form.get("intent"));
  if (intent === "class-create" || intent === "class-update") {
    const parsed = readClass(form);
    if (!parsed.success)
      return { error: "Vérifiez le nom, la remise (0 à 100 %) et le palier." };
    const data = {
      name: parsed.data.name,
      discount: parsed.data.discount,
      threshold: Math.round(parsed.data.threshold * 100),
    };
    if (intent === "class-create") {
      await db.architectClass.create({ data });
      return { ok: `Classe ${data.name} créée.` };
    }
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Classe introuvable." };
    const done = await db.architectClass.updateMany({ where: { id }, data });
    return done.count
      ? { ok: `Classe ${data.name} enregistrée.` }
      : { error: "Classe introuvable." };
  }
  if (intent === "class-delete") {
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Classe introuvable." };
    const done = await db.architectClass.deleteMany({ where: { id } });
    return done.count
      ? {
          ok: "Classe supprimée. Ses architectes suivent maintenant leur chiffre.",
        }
      : { error: "Classe introuvable." };
  }
  if (intent === "purge-quotes") {
    if (String(form.get("confirm") || "").trim().toUpperCase() !== PURGE_WORD)
      return { error: `Recopiez ${PURGE_WORD} pour confirmer.` };
    const n = await purgeQuotes(c.shop);
    return {
      ok: n
        ? `${n} devis supprimé${n > 1 ? "s" : ""}. La numérotation repart à zéro.`
        : "Il n'y avait aucun devis.",
    };
  }
  if (intent === "request-invite" || intent === "request-dismiss") {
    const id = Number(form.get("id"));
    try {
      if (intent === "request-dismiss") {
        await dismissMemberRequest(id);
        return { ok: "Demande écartée." };
      }
      const r = await db.firmMemberRequest.findUnique({ where: { id } });
      if (!r) return { error: "Demande introuvable." };
      const user = await addMember(r.firmId, r, r.id);
      return {
        ok: `Accès créé pour ${user.name}, dans son cabinet.`,
        link: inviteUrl(request, await createInvite(user.id)),
      };
    } catch (e) {
      if (e instanceof FirmRefused) return { error: e.message };
      throw e;
    }
  }
  if (intent === "firm-class") {
    const id = Number(form.get("id")),
      raw = String(form.get("classId") || ""),
      classId = raw ? Number(raw) : null;
    if (
      !Number.isSafeInteger(id) ||
      (classId !== null &&
        !(await db.architectClass.findUnique({ where: { id: classId } })))
    )
      return { error: "Classe ou cabinet introuvable." };
    const done = await db.firm.updateMany({ where: { id }, data: { classId } });
    return done.count
      ? { ok: "Classe du cabinet enregistrée." }
      : { error: "Cabinet introuvable." };
  }
  if (intent === "create") {
    const parsed = newUser.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { error: "Vérifiez le nom et l'e-mail." };
    const email = normalizeEmail(parsed.data.email);
    if (await db.user.findUnique({ where: { email } }))
      return { error: "Cet e-mail a déjà un accès." };
    let user;
    if (parsed.data.kind === "architect" && parsed.data.firm !== "new") {
      try {
        user = await addMember(parsed.data.firm, { name: parsed.data.name, email });
      } catch (e) {
        if (e instanceof FirmRefused) return { error: e.message };
        throw e;
      }
    } else {
      user = await db.user.create({
        data: {
          name: parsed.data.name,
          email,
          role: parsed.data.kind === "team" ? "admin" : "architect",
          house: parsed.data.kind === "house",
        },
      });
      // Nouveau cabinet, dont l'architecte est titulaire.
      if (user.role === "architect") await ensureFirmId(user.id);
    }
    return {
      ok: `Accès créé pour ${user.name}.`,
      link: inviteUrl(request, await createInvite(user.id)),
    };
  }
  const id = Number(form.get("id"));
  const user = Number.isSafeInteger(id)
    ? await db.user.findUnique({ where: { id } })
    : null;
  if (!user) return { error: "Accès introuvable." };
  if (intent === "invite")
    return {
      ok: `Nouveau lien pour ${user.name}.`,
      link: inviteUrl(request, await createInvite(user.id)),
    };
  if (intent === "toggle") {
    if (user.id === c.user?.id)
      return { error: "Vous ne pouvez pas retirer votre propre accès." };
    await db.user.update({
      where: { id },
      data: { active: !user.active },
    });
    return {
      ok: user.active
        ? `Accès retiré à ${user.name}. Ses devis sont conservés.`
        : `Accès rouvert pour ${user.name}.`,
    };
  }
  return { error: "Action inconnue." };
}

export default function Users() {
  const { users, me, classes, firms, firmChoices, requests } =
    useLoaderData<typeof loader>();
  const [kind, setKind] = useState("architect");
  const result = useActionData<typeof action>();
  // Le message (et le lien d'invitation) est en haut de page : on y revient
  // après chaque action, sinon il reste hors de l'écran sur téléphone.
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);
  return (
    <main className="workspace">
      <header className="list-header">
        <div>
          <h1>Accès</h1>
          <p>Les personnes qui peuvent ouvrir l'outil pro.</p>
        </div>
      </header>
      <div ref={feedback}>
      {result && "error" in result && (
        <p role="alert" className="error">
          {result.error}
        </p>
      )}
      {result && "ok" in result && (
        <div role="status" className="success">
          <p>{result.ok}</p>
          {"link" in result && result.link && (
            <>
              <p>
                Envoyez-lui ce lien vous-même (e-mail ou WhatsApp). Il sert une
                seule fois, pendant 7 jours, pour choisir son mot de passe :
              </p>
              <div className="invite-link">
                <input
                  readOnly
                  aria-label="Lien d'invitation"
                  value={result.link}
                  onFocus={(e) => e.target.select()}
                />
                <CopyButton text={result.link} />
              </div>
            </>
          )}
        </div>
      )}
      </div>
      {requests.length > 0 && (
        <section className="list-card firm-requests" aria-labelledby="firm-requests">
          <h2 id="firm-requests">Demandes des cabinets</h2>
          <ul>
            {requests.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.name}</strong>
                  <small>
                    {r.email} · pour {r.firm.name || "son cabinet"}
                    {r.requestedBy ? `, demandé par ${r.requestedBy.name}` : ""}
                  </small>
                </div>
                <Form method="post" className="row-actions">
                  <input type="hidden" name="id" value={r.id} />
                  <button className="primary" name="intent" value="request-invite">
                    Créer l'accès
                  </button>
                  <button name="intent" value="request-dismiss">
                    Écarter
                  </button>
                </Form>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="list-card">
        {users.length > 0 ? (
          <table className="quote-table user-table">
            <thead>
              <tr>
                <th>Personne</th>
                <th>Rôle</th>
                <th>État</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.active ? undefined : "is-off"}>
                  <td>
                    <span className="user-name">
                      {u.name}
                      {u.id === me && <span className="muted"> · vous</span>}
                    </span>
                    <small>{u.email}</small>
                  </td>
                  <td>
                    {u.role === "admin" ? (
                      "Équipe Mikado Deco"
                    ) : u.house ? (
                      "Compte boutique"
                    ) : (
                      <>
                        Architecte
                        {u.firmOwner ? ", titulaire" : ""}
                        <small>
                          <Link to={`/app/cabinet?compte=${u.id}`}>
                            {u.firmName || "Fiche cabinet"}
                          </Link>
                        </small>
                      </>
                    )}
                  </td>
                  <td>
                    <UserState user={u} />
                  </td>
                  <td className="row-actions">
                    {(u.active || u.id !== me) && (
                      <Form method="post">
                        <input type="hidden" name="id" value={u.id} />
                        {u.active && (
                          <button name="intent" value="invite">
                            Nouveau lien
                          </button>
                        )}
                        {u.id !== me && (
                          <button
                            name="intent"
                            value="toggle"
                            onClick={(e) => {
                              // Retrait immédiat : on demande confirmation.
                              if (
                                u.active &&
                                !window.confirm(
                                  `Retirer l'accès de ${u.name} ? Ses devis sont conservés et l'accès peut être rouvert.`,
                                )
                              )
                                e.preventDefault();
                            }}
                          >
                            {u.active ? "Retirer l'accès" : "Rouvrir l'accès"}
                          </button>
                        )}
                      </Form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty-state">
            <h2>Aucun accès pour l'instant</h2>
            <p>Ajoutez une première personne ci-dessous.</p>
          </div>
        )}
      </div>
      <div className="list-card">
        {/* La clé vide le formulaire une fois l'accès créé. */}
        <Form method="post" className="user-form" key={users.length}>
          <h2>Ajouter une personne</h2>
          <label>
            Nom
            <input name="name" required maxLength={150} autoComplete="off" />
          </label>
          <label>
            E-mail
            <input
              name="email"
              type="email"
              required
              maxLength={250}
              autoComplete="off"
            />
          </label>
          <label>
            Type d'accès
            <select
              name="kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="architect">Architecte</option>
              <option value="house">
                Compte boutique Mikado Deco (fait des devis, facturés au client)
              </option>
              <option value="team">
                Équipe Mikado Deco (tableau de bord, voit tous les devis)
              </option>
            </select>
          </label>
          {kind === "architect" && (
            <label>
              Cabinet
              <select name="firm" defaultValue="new">
                <option value="new">Nouveau cabinet (il en sera titulaire)</option>
                {firmChoices.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} ({f.members} architecte{f.members > 1 ? "s" : ""})
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="primary" name="intent" value="create">
            Créer l'accès
          </button>
          <p className="user-form-help">
            L'architecte voit ses propres devis et démarre au palier ouvert dès
            l'inscription (chiffre 0 €). Le compte boutique sert à Mikado Deco
            pour faire ses propres devis : utilisez une autre adresse que celle
            de l'équipe. Un lien d'invitation est créé, à envoyer vous-même.
          </p>
        </Form>
      </div>
      <Classes classes={classes} firms={firms} />
      <section className="list-card danger-card" aria-labelledby="purge-title">
        <h2 id="purge-title">Vider tous les devis</h2>
        <p className="muted">
          Supprime définitivement tous les devis, de tous les architectes, avec
          leurs versions, liens client, acceptations et mood boards. Les
          commandes déjà créées dans Shopify ne sont pas touchées. À faire une
          seule fois, avant le lancement.
        </p>
        <Form method="post" className="danger-form">
          <label>
            Recopiez {PURGE_WORD} pour confirmer
            <input name="confirm" autoComplete="off" required />
          </label>
          <button className="danger" name="intent" value="purge-quotes">
            Supprimer tous les devis
          </button>
        </Form>
      </section>
    </main>
  );
}

function UserState({
  user,
}: {
  user: { active: boolean; ready: boolean; lastLoginAt: string | Date | null };
}) {
  if (!user.active) return <s-badge tone="critical">Accès retiré</s-badge>;
  if (!user.ready) return <s-badge>Invitation en attente</s-badge>;
  return (
    <s-badge tone="success">
      {user.lastLoginAt
        ? `Connecté le ${new Date(user.lastLoginAt).toLocaleDateString("fr-BE")}`
        : "Prêt"}
    </s-badge>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        const field = e.currentTarget.parentElement?.querySelector("input");
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch {
          // Presse-papiers refusé : le lien est sélectionné, prêt à copier.
          setDone(false);
          field?.select();
        }
      }}
    >
      {done ? "Lien copié" : "Copier le lien"}
    </button>
  );
}

type ClassRow = {
  id: number;
  name: string;
  discount: number;
  threshold: number;
};

/** Classes d'architectes et classe de chacun. */
const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

function Classes({
  classes,
  firms,
}: {
  classes: ClassRow[];
  firms: {
    id: number;
    name: string;
    members: string[];
    classId: number | null;
    volume: number;
    current: ClassRow | null;
    guarantee: { until: string; keep: number; soon: boolean } | null;
  }[];
}) {
  const euros = (c: number) => String(Math.round(c / 100));
  return (
    <>
      <section className="list-card class-card" aria-labelledby="classes-title">
        <div className="class-head">
          <h2 id="classes-title">Classes et remises</h2>
          <p>
            Chaque architecte voit la remise de son cabinet et la suivante sur
            son accueil. La classe d'un cabinet est la plus haute entre celle
            choisie plus bas et celle que son chiffre ouvre : devis acceptés
            HTVA de tous ses architectes sur les 15 derniers mois.
          </p>
        </div>
        <table className="class-table">
          <thead>
            <tr>
              <th>Classe</th>
              <th>Remise (%)</th>
              <th>Palier, € HTVA sur 15 mois</th>
              <th>
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {classes.map((k) => (
              <tr key={k.id}>
                <td data-label="Classe">
                  <input
                    form={`class-${k.id}`}
                    name="name"
                    defaultValue={k.name}
                    required
                    maxLength={60}
                    aria-label="Nom de la classe"
                  />
                </td>
                <td data-label="Remise (%)">
                  <input
                    form={`class-${k.id}`}
                    name="discount"
                    defaultValue={String(k.discount).replace(".", ",")}
                    inputMode="decimal"
                    required
                    aria-label="Remise en pour cent"
                  />
                </td>
                <td data-label="Palier, € HTVA sur 15 mois">
                  <input
                    form={`class-${k.id}`}
                    name="threshold"
                    defaultValue={euros(k.threshold)}
                    inputMode="numeric"
                    aria-label="Palier en euros HTVA"
                  />
                </td>
                <td className="row-actions">
                  <Form method="post" id={`class-${k.id}`}>
                    <input type="hidden" name="id" value={k.id} />
                    <button name="intent" value="class-update">
                      Enregistrer
                    </button>
                    <button
                      name="intent"
                      value="class-delete"
                      className="text-button"
                      onClick={(e) => {
                        if (
                          !window.confirm(
                            `Supprimer la classe ${k.name} ? Ses architectes suivront leur chiffre.`,
                          )
                        )
                          e.preventDefault();
                      }}
                    >
                      Supprimer
                    </button>
                  </Form>
                </td>
              </tr>
            ))}
            <tr className="class-new" key={`new-${classes.length}`}>
              <td data-label="Nouvelle classe">
                <input
                  form="class-new"
                  name="name"
                  required
                  maxLength={60}
                  placeholder={
                    classes.length ? "Nouvelle classe" : "Ex. Bronze"
                  }
                  aria-label="Nom de la nouvelle classe"
                />
              </td>
              <td data-label="Remise (%)">
                <input
                  form="class-new"
                  name="discount"
                  inputMode="decimal"
                  required
                  placeholder="Ex. 5"
                  aria-label="Remise de la nouvelle classe, en pour cent"
                />
              </td>
              <td data-label="Palier, € HTVA sur 15 mois">
                <input
                  form="class-new"
                  name="threshold"
                  inputMode="numeric"
                  placeholder="0 = dès l'inscription"
                  aria-label="Palier de la nouvelle classe, en euros HTVA"
                />
              </td>
              <td className="row-actions">
                <Form method="post" id="class-new">
                  <button
                    className="primary"
                    name="intent"
                    value="class-create"
                  >
                    Ajouter
                  </button>
                </Form>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      {classes.length > 0 && firms.length > 0 && (
        <section className="list-card class-card" aria-labelledby="class-users">
          <div className="class-head">
            <h2 id="class-users">Classe des cabinets</h2>
          </div>
          <table className="class-table">
            <thead>
              <tr>
                <th>Cabinet</th>
                <th>Chiffre 15 mois</th>
                <th>Classe choisie</th>
                <th>Remise actuelle</th>
              </tr>
            </thead>
            <tbody>
              {firms.map((u) => (
                <tr key={u.id}>
                  <td data-label="Cabinet">
                    {u.name}
                    <small className="class-members">{u.members.join(", ")}</small>
                  </td>
                  <td data-label="Chiffre 15 mois">{money(u.volume)} HTVA</td>
                  <td data-label="Classe choisie">
                    <Form method="post" className="class-pick">
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="intent" value="firm-class" />
                      <select
                        name="classId"
                        defaultValue={u.classId ?? ""}
                        aria-label={`Classe de ${u.name}`}
                        onChange={(e) => e.currentTarget.form?.requestSubmit()}
                      >
                        <option value="">Selon le chiffre</option>
                        {classes.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name} au minimum
                          </option>
                        ))}
                      </select>
                      <noscript>
                        <button>Enregistrer</button>
                      </noscript>
                    </Form>
                  </td>
                  <td data-label="Remise actuelle">
                    {u.current ? (
                      <s-badge tone="success">
                        {u.current.name} · {percent(u.current.discount)}
                      </s-badge>
                    ) : (
                      <span className="muted">Aucune</span>
                    )}
                    {u.guarantee && (
                      <small className="class-guarantee">
                        Garantie jusqu'au {shortDate(u.guarantee.until)}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
