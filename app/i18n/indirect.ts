/**
 * Clés traduites sans passer en dur par t() : constantes et messages du
 * serveur affichés par t(message) chez le client. Le test des traductions
 * les vérifie comme les autres.
 */
import { DELIVERY_OPTIONS, DEFAULT_NOTE, DELIVERY_WISH_NOTE, FRANCHISE_NOTICE } from "../domain/quote";
import { SALES_TERMS_NOTICE } from "../domain/legal";
import {
  EMAIL_EXAMPLE,
  EMAIL_MESSAGE,
  PHONE_EXAMPLE,
  PHONE_MESSAGE,
  VAT_EXAMPLE,
  VAT_MESSAGE,
  ZIP_MESSAGE,
} from "../domain/form-messages";
import { COUNTRIES } from "../domain/postal-address";
import { SIGNUP_LEAD } from "../domain/link-preview";

export const INDIRECT_KEYS: string[] = [
  DEFAULT_NOTE,
  DELIVERY_WISH_NOTE,
  FRANCHISE_NOTICE,
  SALES_TERMS_NOTICE,
  EMAIL_EXAMPLE,
  EMAIL_MESSAGE,
  PHONE_EXAMPLE,
  PHONE_MESSAGE,
  VAT_EXAMPLE,
  VAT_MESSAGE,
  ZIP_MESSAGE,
  SIGNUP_LEAD,
  ...DELIVERY_OPTIONS.map((o) => o.label),
  ...COUNTRIES.map(([, name]) => name),
  // Accès au lieu de livraison (accessLines).
  "Ascenseur : oui",
  "Ascenseur : non",
  "Monte-meubles : nécessaire",
  "Monte-meubles : non nécessaire",
  // Textes posés par l'outil dans le devis (inClientLanguage).
  "À confirmer",
  "Produits",
  "Livraison",
  "Options",
  // TVA ou numéro d'entreprise (sellerVatLabel).
  "TVA",
  "N° d'entreprise",
  // Ce qui manque pour un accord ferme (missingEssentials).
  "les modalités de paiement",
  "la date de livraison souhaitée",
  // Page de confirmation d'un accord (CLOSED).
  "Ce lien de confirmation n'est pas valable.",
  "Cette proposition n'est plus ouverte : le lien a été remplacé, retiré ou a expiré.",
  "Ce lien de confirmation a déjà servi.",
  "Ce lien de confirmation a expiré. Recommencez depuis la proposition : un nouveau lien vous sera envoyé.",
  "La proposition a changé ou a déjà reçu une réponse depuis votre demande.",
  // Erreurs du serveur montrées au client de la proposition.
  "Indiquez votre prénom.",
  "Indiquez votre nom.",
  "Indiquez votre prénom et votre nom.",
  "Cochez la case des conditions générales de vente pour accepter.",
  "Cochez la case de commande ferme pour accepter.",
  "Choix illisibles.",
  "Ce lien n'est plus valable : la proposition ne peut plus être acceptée.",
  "Cette proposition ne peut pas être acceptée en ligne.",
  "Cette proposition a déjà reçu une réponse.",
  "Ce lien n'est plus valable : demandez une nouvelle proposition.",
  "Cette proposition a déjà été acceptée.",
  "Vos messages sont bien arrivés. Attendez la nouvelle proposition.",
  "Changez un choix ci-dessus ou écrivez un mot à votre architecte.",
  "Ce lien de confirmation n'est pas valable. Recommencez depuis la proposition.",
  "La proposition a changé depuis votre demande. Recommencez depuis le lien de la proposition.",
  "Indiquez la rue et le numéro de la livraison, comme Avenue Brugmann 12.",
  "Saisissez un code postal belge de 4 chiffres, comme 1180.",
  "Vérifiez le code postal.",
  "Indiquez la commune de livraison, comme Uccle.",
  "Vérifiez le formulaire.",
  "Origine refusée.",
  // Champ.tsx : messages par défaut d'un champ refusé.
  "Ce champ est obligatoire.",
  "Vérifiez ce champ.",
];
