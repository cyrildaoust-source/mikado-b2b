# Supabase dans Mikado Pro

La production et la préversion Vercel utilisent exclusivement Supabase. L’application interroge PostgreSQL avec Prisma, vérifie les mots de passe dans Supabase Auth et utilise un bucket privé pour les fichiers. Mikado conserve les invitations, la récupération par e-mail, les cookies signés et les droits des bureaux.

## Production

Le projet existant contient les données. Ne jamais le réinitialiser. Sur Vercel, conserver `MIKADO_BACKEND=supabase`, la configuration Shopify, `SESSION_SECRET`, `ADMIN_EMAIL`, l’adresse publique `SHOPIFY_APP_URL` et les paramètres Resend. Le mode démo et la simulation d’e-mails doivent rester désactivés.

L’intégration fournit `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `POSTGRES_POOLER_HOST` et `POSTGRES_PASSWORD`. Les clés privées et les mots de passe restent côté serveur. Les processus reconstruisent les URL Prisma en TLS avec le pooler de transactions sur le port 6543 pour les requêtes et le pooler de session sur 5432 pour les migrations. Les URL manuelles éventuelles doivent viser le même projet Supabase.

Avant de publier, le contrôle de production vérifie l’administrateur actif, l’absence d’anciens mots de passe locaux, les droits des rôles clients, la fermeture des inscriptions publiques et anonymes, le bucket privé et l’absence de fichiers en attente. L’accès e-mail doit rester actif. Le build s’interrompt si la configuration Supabase est absente ou incohérente. Aucune autre base n’est sélectionnée automatiquement.

Le contrôle manuel `npm run supabase:verify` vérifie les identités et relit les objets depuis un environnement serveur sécurisé. Conserver des sauvegardes de la base et des objets. Un même fichier peut être référencé depuis plusieurs documents.

## Connexion et récupération

Les comptes transférés choisissent un nouveau mot de passe via [Mot de passe oublié](https://pro.mikadodeco.be/mot-de-passe-oublie). Le lien est individuel, à usage unique et valable une heure. Il ne faut jamais partager ce lien ni enregistrer les jetons dans les journaux. Une réponse de confirmation du formulaire ne prouve pas la réception du message.

Pour diagnostiquer un incident en production, limiter `MIKADO_ACCESS_CHECK` au SHA complet du commit de `main` et à la seule commande `node --import tsx scripts/check-production.ts`. Le diagnostic fonctionne en lecture seule et n’envoie aucun e-mail. La ligne `MIKADO_ACCESS` indique l’association à Auth, l’état de la récupération et un éventuel verrou temporaire sur l’adresse. Une session Mikado (`session_opened`) peut suivre une réinitialisation. Seul `signed_in` indique que Supabase a enregistré une authentification après la création du compte et la dernière clôture de lien de récupération.

On peut passer des numéros de devis en arguments. Le tableau `quotes` respecte leur ordre et précise si chaque devis de la boutique configurée appartient directement à l’unique compte shop, figure dans la liste active, est lisible et combien de révisions il contient. Le résultat ne contient ni adresse, ni contenu de devis, ni numéro. Ne pas laisser le diagnostic activé sur le projet.

## Préversion séparée

Les devis client et les comptes restent en production. La démo fonctionne sans compte. L’initialisation ne copie aucun ancien essai, ne réinitialise aucune base existante.

1. Créer un deuxième projet vide à Francfort. Fermer les inscriptions et la connexion anonyme en gardant la connexion e-mail activée. Le relier uniquement à Preview dans Vercel avec le préfixe `BETA`. Vérifier les variables `BETA_SUPABASE_*` et `BETA_POSTGRES_*`, notamment la référence du projet et le pooler. Conserver un `SESSION_SECRET` de test indépendant.
2. Sur Preview uniquement, définir `APP_DEMO_MODE=true`, `MAIL_SIMULATE=true`, `PREVIEW_MIKADO_BACKEND=supabase` et `MIKADO_PREVIEW_MIGRATION=init/SHA`. Déployer en préversion la version de `main` correspondant au SHA complet. Le serveur vérifie la destination, restreint les droits par défaut avant Prisma, crée un bucket privé et contrôle les tables. Après interruption, `resume/SHA` exige le même reçu privé inachevé et une base toujours sans données métier.
3. Après `MIKADO_PREVIEW verified`, remettre `MIKADO_PREVIEW_MIGRATION=off` et redéployer en préversion. Le build vérifie le reçu de cette base avant toute nouvelle migration. Contrôler la démo avant de retirer l’ancienne intégration.

## Développement

PostgreSQL local reste disponible pour la démo et les tests hors des déploiements Vercel. Réserver `TEST_DATABASE_URL` à une base de test. Utiliser des adresses fictives et un transport d’e-mail simulé pour les essais.
