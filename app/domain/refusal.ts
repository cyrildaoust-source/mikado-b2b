import { KeyedError } from "../lib/keyed-error";

/**
 * Refus rédigé pour l'utilisateur (« Ce lien a expiré », « Champ manquant »).
 * Son texte s'affiche tel quel : publicMessage (services/errors.server) le
 * reconnaît sans deviner d'après le message, contrairement à une panne
 * technique, dont le texte ne s'affiche jamais.
 */
export class UserRefusal extends KeyedError {}
