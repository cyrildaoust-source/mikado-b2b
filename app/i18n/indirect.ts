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
import { PRACTICE_QUESTIONS, PROFESSIONS } from "../domain/practice";
import { LOSS_REASONS } from "../domain/loss";
import { REQUEST_KINDS, REQUEST_STATUSES } from "../domain/requests";
import { ISSUE_KINDS, ISSUE_STATUSES } from "../domain/delivery-issue";
import { DELIVERY_LABELS, STATUS_LABELS } from "../domain/samples";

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
  "Proposition fermée : lien remplacé, retiré ou expiré.",
  "Ce lien de confirmation a déjà servi.",
  "Lien expiré. Recommencez depuis la proposition.",
  "La proposition a changé ou a déjà reçu une réponse.",
  // Erreurs du serveur montrées au client de la proposition.
  "Indiquez votre prénom.",
  "Indiquez votre nom.",
  "Indiquez votre prénom et votre nom.",
  "Cochez les conditions générales de vente.",
  "Cochez la commande ferme.",
  "Choix illisibles.",
  "Lien périmé : acceptation impossible.",
  "Cette proposition ne peut pas être acceptée en ligne.",
  "Cette proposition a déjà reçu une réponse.",
  "Lien périmé : demandez une nouvelle proposition.",
  "Cette proposition a déjà été acceptée.",
  "Messages reçus. La nouvelle proposition suit.",
  "Changez un choix ou écrivez un mot.",
  "Lien non valable. Recommencez depuis la proposition.",
  "La proposition a changé. Recommencez depuis son lien.",
  "Rue et numéro, ex. Avenue Brugmann 12.",
  "Code postal belge à 4 chiffres, ex. 1180.",
  "Vérifiez le code postal.",
  "Commune, ex. Uccle.",
  "Vérifiez le formulaire.",
  "Origine refusée.",
  // Champ.tsx : messages par défaut d'un champ refusé.
  "Ce champ est obligatoire.",
  "Vérifiez ce champ.",
  // Statut d'un devis (commercialStatus, domain/quote.ts), traduit morceau par morceau.
  "Supprimé",
  "corbeille",
  "Archivé",
  "À vérifier",
  "Commande créée",
  "Commandé directement",
  "Contresigné",
  "à facturer",
  "Facturé",
  "commande à créer",
  "Accepté par le client",
  "PDF à préparer",
  "Brouillon",
  "Modifications en cours",
  "Envoyé",
  "Prêt à envoyer",
  // Étapes d'un bon de commande fournisseur (domain/supplier-orders.ts).
  "Transfert à créer",
  "En route",
  "Reçu en partie",
  "Reçu",
  // Filtres du catalogue (catalog/Picker.tsx).
  "Marques",
  "Catégories",
  "Toutes les marques",
  "Toutes les catégories",
  "Tous les designers",
  "marques",
  "catégories",
  "designers",
  // Prix affiché (domain/pro.ts, ProPrice.tsx).
  "HTVA",
  "TVAC",
  "HTVA · prix pro",
  "HTVA · prix pro à confirmer",
  "Pro",
  // Délais du catalogue (translateLead, i18n/core.ts).
  "Estimation : {x}",
  "Délai marque : {x}",
  "{n} semaines",
  "{n} jours ouvrés",
  "{n} jours",
  "sur demande",
  // Présentations PDF (components/documents, services/documents.server.ts).
  "{n} produit",
  "{n} produits",
  "{n} article",
  "{n} articles",
  "{n} pièce",
  "{n} pièces",
  "{n} pièce à commander",
  "{n} pièces à commander",
  "{n} marque",
  "{n} marques",
  "Sans marque",
  "Présentation du projet",
  "Devis commercial",
  // Refus de l'inscription affichés tels quels (signup.server.ts, practice.ts).
  "Ce lien n'est plus valable.",
  "Cochez les conditions d’utilisation.",
  "Trop de demandes. Réessayez dans une heure.",
  "Vérifiez le formulaire.",
  "Votre profession ?",
  "Choisissez une profession dans la liste.",
  "Précisez votre profession.",
  "Compte Instagram, ex. @votrebureau.",
  "Indiquez votre prénom et votre nom.",
  "Indiquez le nom de votre bureau.",
  // Questionnaire « Ma pratique » et professions (domain/practice.ts).
  ...PROFESSIONS.map(([, label]) => label),
  // Motifs d'un devis perdu (ArchiveDialog.tsx).
  ...LOSS_REASONS.map((r) => r.label),
  ...Object.values(PRACTICE_QUESTIONS).flatMap((q) => [q.label, q.short, ...q.choices.map(([, l]) => l)]),
  "Profession",
  "Marques prescrites",
  "Son mot",
  "Autre profession",
  // Atouts de la page d'inscription (SignupPage.tsx).
  "Plus de 50 marques de design",
  "{rate} de remise dès l'inscription",
  "Vos prix pro",
  "Des devis à votre nom, acceptés en ligne",
  // Fil d'activité (ActivityFeed.tsx).
  "Client",
  "Vous",
  // Onglets de Mon compte (AccountTabs.tsx).
  "Profil",
  "Mon bureau",
  "Ma pratique",
  // Lot E : demandes à Mikado Deco, signalements, échantillons.
  ...REQUEST_KINDS.map((k) => k.label),
  ...REQUEST_STATUSES.map((k) => k.label),
  ...ISSUE_KINDS.map((k) => k.label),
  ...ISSUE_STATUSES.map((k) => k.label),
  ...Object.values(STATUS_LABELS),
  ...Object.values(DELIVERY_LABELS),
  // Ce qui manque à « Mon bureau » (firmMissing) et champ à corriger (app.cabinet.tsx).
  "le nom du bureau",
  "la forme juridique",
  "le numéro d'entreprise",
  "l'adresse",
  "l'IBAN du compte qui reçoit les acomptes",
  "le code postal",
  "la commune",
  "l'IBAN",
  "le BIC",
  // Seuil d'alerte de marge enregistré (app.compte.tsx).
  "Alerte de marge retirée.",
  "Alerte sous {v} % de marge enregistrée.",
  // Refus du panier d'échantillons (sample-basket.server.ts, samples.server.ts).
  "Trente échantillons au plus par demande.",
  "Finition illisible. Rechargez la page.",
  "Aucun échantillon à demander.",
  "Cochez au moins une finition.",
  "Vous avez déjà envoyé dix demandes aujourd'hui. Écrivez à shop@mikadodeco.be si c'est urgent.",
];
