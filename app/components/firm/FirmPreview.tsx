import { formatAddress, normalizeVat, type Address } from "../../domain/address";

/** Aperçu de l'en-tête des propositions, mis à jour pendant la saisie. */
export function FirmPreview({
  name,
  address,
  vat,
  contact,
  logo,
}: {
  name: string;
  address: Address;
  vat: string;
  contact: {
    contactFirstName: string;
    contactLastName: string;
    phone: string;
    email: string;
    website: string;
  };
  logo: string | null;
}) {
  const lines = formatAddress({
    ...address,
    street: address.street.trim(),
    city: address.city.trim(),
    postalCode: address.postalCode.trim(),
  });
  const person = `${contact.contactFirstName} ${contact.contactLastName}`;
  const contacts = [person, contact.phone, contact.email, contact.website]
    .map((v) => v.trim())
    .filter(Boolean);
  const number = vat.trim() ? normalizeVat(vat) : "";
  return (
    <div className="firm-preview">
      <div className="firm-preview-head">
        {logo ? (
          <img src={logo} alt="" />
        ) : (
          <span className="firm-preview-mark" aria-hidden="true">
            {(name.trim() || "?").slice(0, 1).toUpperCase()}
          </span>
        )}
        <strong className={name.trim() ? undefined : "is-empty"}>
          {name.trim() || "Nom du cabinet"}
        </strong>
      </div>
      <p className={lines ? "preline" : "preline is-empty"}>
        {lines || "Rue et numéro\nCode postal et commune"}
      </p>
      {contacts.length > 0 && <p>{contacts.join(" · ")}</p>}
      <p className={number ? undefined : "is-empty"}>
        TVA {number || "BE0…"}
      </p>
    </div>
  );
}
