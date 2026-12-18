import { useId, useState } from "react";
import { clientNames, hasDeliveryAddress, withClientNames, type QuoteState } from "../../domain/quote";
import { suggestedPdfPriceMode } from "../../domain/quote-prices";
import { PHONE_EXAMPLE, PHONE_MESSAGE, VAT_EXAMPLE } from "../../domain/form-messages";
import { asLang, LANG_NAMES, LANGS } from "../../i18n/core";
import { useT } from "../../i18n/react";
import { Champ, useVerification } from "../form/Champ";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { NativeSelect } from "../ui/native-select";
import { AddressFields, ForOrder } from "./CustomerAddress";
import { CustomerEmailAutocomplete } from "./CustomerEmailAutocomplete";
import { Modal } from "./Modal";
import type { Customer } from "./ProductPicker";

function draftFrom(s: QuoteState): QuoteState {
  return {
    ...s,
    ...clientNames(s),
    billing:
      s.billingSame || !s.billing.address1 ? { ...s.shipping } : s.billing,
  };
}

function fromCustomer(d: QuoteState, c: Customer): QuoteState {
  const [first, ...rest] = c.name.trim().split(/\s+/);

  return {
    ...d,
    firstName: c.address.firstName || (rest.length ? first : ""),
    lastName:
      c.address.lastName || (rest.length ? rest.join(" ") : first || ""),
    company: c.address.company,
    email: c.email,
    customerId: c.id,
    billing: c.address,
    shipping: c.address,
    billingSame: true,
  };
}

// La frappe reste dans le formulaire, sans redessiner toutes les lignes du devis.
export function CustomerDialog({
  state: s,
  customer,
  admin,
  locked,
  onSearch,
  onSave,
  onClose,
}: {
  state: QuoteState;
  customer: Customer | null;
  admin: boolean;
  locked: boolean;
  onSearch: () => void;
  onSave: (state: QuoteState) => void;
  onClose: () => void;
}) {
  const { t: tt } = useT();
  const clientCheck = useVerification();
  const formId = useId();

  const [clientDraft, setClientDraft] = useState(() => {
    const draft = draftFrom(s);

    return customer ? fromCustomer(draft, customer) : draft;
  });

  return (
    <Modal
      title={s.client ? tt("Client et adresses") : tt("Ajouter un client au devis")}
      className="sm:max-w-xl"
      stable="xl"
      onClose={onClose}
      footer={
        <footer className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            {tt("Annuler")}
          </Button>
          <Button type="submit" form={formId} disabled={locked}>{tt("Enregistrer le client")}</Button>
        </footer>
      }
    >
      <p className="muted m-0">
        {admin
          ? tt("Enregistré dans le devis seulement, pas dans Shopify.")
          : tt("Mikado Pro ne s’en sert que pour livrer.")}
      </p>
      {admin && (
        <Button variant="secondary"
          disabled={locked}
          onClick={onSearch}
        >
          {tt("Rechercher un client Shopify")}
        </Button>
      )}
      <form
        id={formId}
        {...clientCheck.props}
        onSubmit={(e) => {
          clientCheck.props.onSubmit(e);

          if (e.defaultPrevented) return;
          e.preventDefault();

          const d = withClientNames({
            ...clientDraft,
            billing: clientDraft.billingSame
              ? clientDraft.shipping
              : clientDraft.billing,
          });

          onSave({
            ...s,
            firstName: d.firstName,
            lastName: d.lastName,
            company: d.company,
            client: d.client,
            contact: d.contact,
            email: d.email,
            phone: d.phone.trim(),
            customerId: d.customerId,
            customerVat: d.customerVat,
            pdfPriceMode: suggestedPdfPriceMode(d) === suggestedPdfPriceMode(s) ? s.pdfPriceMode : undefined,
            language: d.language,
            shipping: d.shipping,
            billing: d.billingSame ? d.shipping : d.billing,
            billingSame: d.billingSame,
          });
        }}
      >
        <fieldset className="unframed grid gap-4" disabled={locked}>
          <div className="client-etape">
            <h3>{tt("Pour le devis")}</h3>
            <p>{tt("Seul le nom est obligatoire.")}</p>
          </div>
          <div className="fields">
            <Champ label={tt("Prénom")} facultatif erreur={clientCheck.erreurs.firstName}>
              <Input
                type="text"
                name="firstName"
                autoComplete="given-name"
                maxLength={150}
                value={clientDraft.firstName}
                onChange={(e) => setClientDraft({ ...clientDraft, firstName: e.target.value })}
              />
            </Champ>
            <Champ label={tt("Nom")} requis erreur={clientCheck.erreurs.lastName}>
              <Input
                type="text"
                name="lastName"
                autoComplete="family-name"
                required
                maxLength={150}
                data-requis={tt("Indiquez le nom du client.")}
                value={clientDraft.lastName}
                onChange={(e) => setClientDraft({ ...clientDraft, lastName: e.target.value })}
              />
            </Champ>
            <Champ
              label={tt("Société")}
              facultatif
              aide={tt("Pour une société.")}
            >
              <Input
                type="text"
                name="company"
                autoComplete="organization"
                maxLength={150}
                value={clientDraft.company}
                onChange={(e) => setClientDraft({ ...clientDraft, company: e.target.value })}
              />
            </Champ>
            <CustomerEmailAutocomplete
              value={clientDraft.email}
              disabled={locked}
              error={clientCheck.erreurs.email}
              hint={tt("Exemple : nom@domaine.be")}
              onChange={(email) =>
                setClientDraft({
                  ...clientDraft,
                  email,
                  customerId:
                    email === clientDraft.email
                      ? clientDraft.customerId
                      : null,
                })
              }
              onSelect={(customer) =>
                setClientDraft(fromCustomer(clientDraft, customer))
              }
            />
            <Champ
              label={tt("Numéro de TVA client")}
              facultatif
              aide={tt("Pour une entreprise. {VAT_EXAMPLE}.", { VAT_EXAMPLE })}
            >
              <Input
                type="text"
                name="customerVat"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={100}
                value={clientDraft.customerVat}
                onChange={(event) =>
                  setClientDraft({
                    ...clientDraft,
                    customerVat: event.target.value,
                  })
                }
              />
            </Champ>
            <Champ
              label={tt("Langue du client")}
              aide={tt("Langue de la proposition, du PDF et des e-mails.")}
            >
              <NativeSelect
                name="language"
                value={clientDraft.language}
                onChange={(event) =>
                  setClientDraft({
                    ...clientDraft,
                    language: asLang(event.target.value),
                  })
                }
              >
                {LANGS.map((l) => (
                  <option key={l} value={l}>
                    {LANG_NAMES[l]}
                  </option>
                ))}
              </NativeSelect>
            </Champ>
          </div>
          <ForOrder
            initialOpen={Boolean(
              clientDraft.shipping.address1.trim() ||
                clientDraft.phone.trim() ||
                !clientDraft.billingSame,
            )}
            complete={hasDeliveryAddress(clientDraft.shipping)}
          >
            <Champ
              label={tt("Téléphone pour la livraison")}
              facultatif
              erreur={clientCheck.erreurs.phone}
              aide={tt("Appelé avant la livraison. {PHONE_EXAMPLE}.", { PHONE_EXAMPLE })}
            >
              <Input
                type="tel"
                name="phone"
                autoComplete="tel"
                maxLength={40}
                data-chiffres="8"
                data-format={PHONE_MESSAGE}
                value={clientDraft.phone}
                onChange={(event) =>
                  setClientDraft({ ...clientDraft, phone: event.target.value })
                }
              />
            </Champ>
            <h4>{tt("Adresse de livraison")}</h4>
            <AddressFields
              value={clientDraft.shipping}
              onChange={(shipping) =>
                setClientDraft({ ...clientDraft, shipping })
              }
            />
            <h4>{tt("Adresse de facturation")}</h4>
            <label className="check">
              <Checkbox
                checked={clientDraft.billingSame}
                onCheckedChange={(checked) =>
                  setClientDraft({
                    ...clientDraft,
                    billingSame: checked === true,
                    billing: checked === true
                      ? clientDraft.billing
                      : clientDraft.billing.address1
                        ? clientDraft.billing
                        : clientDraft.shipping,
                  })
                }
              />
              {tt("Facturation identique à la livraison")}
            </label>
            {!clientDraft.billingSame && (
              <AddressFields
                value={clientDraft.billing}
                onChange={(billing) =>
                  setClientDraft({ ...clientDraft, billing })
                }
              />
            )}
          </ForOrder>
        </fieldset>
      </form>
    </Modal>
  );
}
