# Passer Mikado Pro sur Supabase

Prisma conserve les identifiants, devis, droits des bureaux et invitations. Supabase Auth vérifie les mots de passe. Mikado garde ses cookies signés, la révocation des sessions, les contrôles d’accès et ses courriels d’invitation et de récupération. Les fichiers sont servis par les routes existantes depuis un bucket privé.

## Préparer une cible vide

- Créer un projet dédié dans la région choisie pour les données. Garder les schémas gérés par Supabase et laisser `public` vide. Désactiver la Data API pour ce schéma. L’application interroge PostgreSQL via Prisma. Ne pas donner de droits aux rôles `anon` et `authenticated` sur les tables Mikado.
- Activer l’authentification par e-mail et mot de passe, désactiver les inscriptions publiques et les connexions anonymes. Garder les adresses de test sous contrôle. Ne précréer aucun compte. Garder la sécurité par ligne sur `storage.objects` sans politique d’accès client. Le script crée le bucket privé si nécessaire.
- Prévoir Node 22.12 ou ultérieur compatible avec le dépôt, les clients PostgreSQL 18 (`pg_dump`, `pg_restore`, `psql`) et de l’espace local pour une archive et sa copie SQL temporaire. Employer un poste sécurisé et injecter les secrets dans l’environnement, sans les inscrire dans l’historique, les journaux ou Git.
- Préparer les sept variables de [.env.production.example](../.env.production.example) pour le serveur. Prendre l’hôte et la région dans le panneau Connect du projet. Encoder les caractères spéciaux du mot de passe dans les URL. `DATABASE_URL` peut utiliser le pool de transactions sur le port 6543 avec `pgbouncer=true`. Pour `DATABASE_URL_UNPOOLED`, utiliser le pool de session sur 5432 ou la connexion directe à `db.<ref>.supabase.co` sur 5432. Utiliser TLS. Le transfert impose la vérification du certificat et du nom d’hôte. Définir `PGSSLROOTCERT` avec le chemin du certificat de la cible si nécessaire.
- Définir `SOURCE_DATABASE_URL` uniquement sur le poste de transfert avec la connexion directe Neon au schéma public, de préférence en lecture seule. Garder les deux URL Prisma sur la cible. Conserver les réglages Shopify, `ADMIN_EMAIL`, l’adresse publique et le service d’e-mail de Mikado. Prévoir un nouveau `SESSION_SECRET` pour la bascule. Les clés restent côté serveur.
- Sur Vercel, utiliser un projet Supabase de test distinct, réservé aux préversions. La production utilise `MIKADO_BACKEND=supabase`, la préversion `PREVIEW_MIKADO_BACKEND=supabase`. Le transfert de production reste interdit en préversion.

## Répéter puis transférer

Faire une répétition sur un environnement privé séparé avant de changer la production. Vérifier la connexion de l’administrateur et son accès à la boîte de récupération. La première commande de transfert ne fait que lire les deux bases.

```sh
npm ci
npm run supabase:postgres
```

Bloquer ensuite les écritures sur la source, y compris les tâches planifiées et les intégrations, jusqu’à la fin de la bascule. Le transfert compare les empreintes des données et les séquences mais ne garde aucun verrou sur la source. Ne pas déployer Prisma sur la cible avant la copie.

```sh
npm run supabase:postgres -- --apply
unset SOURCE_DATABASE_URL
npx prisma migrate deploy
npx prisma migrate status
npm run supabase:auth -- --apply
npm run supabase:storage -- --apply
npm run supabase:verify
```

1. L’import du schéma public et de l’historique Prisma s’effectue dans une transaction. Une cible déjà peuplée, des tables inattendues, des droits API résiduels ou une différence d’empreinte font échouer le contrôle. Après une copie validée, reprendre à l’étape suivante.
2. Chaque compte disposant d’un mot de passe reçoit un identifiant Auth et un mot de passe aléatoire inconnu. La copie du hachage local est effacée, les anciennes sessions et les anciens liens du compte sont invalidés. Les invitations encore en attente restent en attente. Aucun courriel n’est envoyé pendant cette opération. Utiliser ensuite « Mot de passe oublié » dans Mikado pour définir le nouveau mot de passe.
3. Chaque fichier est relu et vérifié par SHA-256 avant de remplacer les octets dans la base cible par son chemin. Les liens externes déjà présents restent inchangés. Les commandes Auth et Storage sont relançables. Sans `--apply`, elles vérifient seulement la cible.
4. Si une identité existe déjà, elle doit correspondre à l’UUID attendu ou au marqueur d’import écrit par l’administrateur lors d’une tentative interrompue. En cas d’écart, vérifier l’identité dans Auth. Ne jamais associer deux comptes sur la seule adresse e-mail. Pour les activations ordinaires, un succès côté Auth suivi d’une panne PostgreSQL peut nécessiter un rapprochement manuel.

## Déployer et vérifier

Sur Vercel, vérifier qu’aucune intégration de base de données ne remplace les variables de production. Configurer les valeurs ensemble puis déployer le code migré. Avant la réouverture des écritures, contrôler la récupération avec une boîte de test autorisée, la connexion de l’administrateur, un bureau avec un collègue, la lecture d’une image et d’un devis signé avec ses CGV. Vérifier le refus d’accès depuis un autre bureau et sans session. Conserver une sauvegarde indépendante du bucket en plus de celle de Postgres.

Un objet peut servir à plusieurs documents, notamment à une ancienne acceptation signée. La suppression d’une association ne supprime donc pas automatiquement l’objet. Prévoir une purge des objets sans référence selon la politique de conservation avant de traiter des données réelles.

## Revenir en arrière

Conserver la source intacte et l’ancienne configuration. Avant toute nouvelle écriture métier, rétablir ensemble l’ancienne version et ses variables sur Neon si un contrôle échoue. Après réouverture des écritures, suspendre les accès et rapprocher d’abord les changements, y compris les fichiers et les comptes. La base migrée seule ne permet pas de retrouver les anciens mots de passe ni de relire les fichiers sans Storage. Ne pas simplement désactiver le mode Supabase sur cette base.

## Connexion par le Marketplace Vercel

L’intégration de production ajoute `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `POSTGRES_POOLER_HOST` et `POSTGRES_PASSWORD`. Garder ces variables dans Vercel. Les clés privées et les mots de passe ne prennent jamais le préfixe `NEXT_PUBLIC_`.

Tant que Neon est connecté et que le mode Supabase est désactivé, le build de production sonde en lecture seule les API Auth et Storage, les deux ports du pooler et les schémas de destination. Les lignes `MIKADO_CHECK` n’indiquent que des états et des compteurs. Une cible non prête laisse Neon actif. Le contrôle de préparation suppose un projet vide à Francfort, sans inscription libre ni connexion anonyme.

La présence de l’intégration ne bascule rien. Une fois la copie et les vérifications terminées, `MIKADO_BACKEND=supabase` sélectionne le pooler de transactions en exécution et le pooler de session pour les opérations Prisma. La sélection est locale aux processus, sans remplacement des variables Neon enregistrées. Le projet de préversion possède ses propres clés. Les fichiers sont traités par lots de quatre, chaque objet étant contrôlé individuellement avant la mise à jour de la ligne.

### Transfert géré depuis Vercel

Les secrets du Marketplace restent sur Vercel. Avant tout transfert, vérifier les états de préparation, le compte administrateur, la disponibilité du service d’e-mail et l’accès à une sauvegarde indépendante. Planifier une interruption et suspendre les autres accès en écriture, y compris les déploiements antérieurs. Cette procédure ne change rien aux préversions.

1. Sur Production uniquement, garder le serveur sur Neon et régler `MIKADO_MIGRATION=freeze/ID_NEON/SHA`. Utiliser l’identifiant du projet Neon source et le SHA complet de la version de `main` à déployer. Le déploiement contrôle les accès et fait une simulation en lecture seule. La page de maintenance ne remplace le site qu’en cas de succès.
2. Vérifier la réponse 503 sur le domaine de production et attendre la fin des requêtes en cours. Configurer ensemble `MIKADO_BACKEND=supabase` et `MIKADO_MIGRATION=copy/ID_NEON/SHA`, puis redéployer la même version. Le script contrôle la maintenance sur le domaine avant la copie, conserve un reçu privé dans `mikado_transfer` et vérifie que la source reste identique après la restauration et juste avant la publication. Le déploiement échoue si une vérification échoue. Il n’exécute aucune migration Prisma sur une cible vide.
3. En cas d’interruption après la restauration, maintenir la page de maintenance. Utiliser `resume/ID_NEON/SHA` uniquement si la source est restée identique et la destination n’a reçu aucune autre écriture. La reprise vérifie le reçu, les comptes et les objets. Toute modification de la source impose un rapprochement avant la mise en ligne.
4. Après le succès du transfert, remettre `MIKADO_MIGRATION=off`, conserver `MIKADO_BACKEND=supabase` et vérifier la production. En cas d’abandon avant ouverture, remettre `MIKADO_MIGRATION=off` et `MIKADO_BACKEND=postgres` puis rétablir la dernière version Neon. Ne supprimer aucune des deux bases.

Les comptes déjà activés récupèrent leur accès par « Mot de passe oublié » dans Mikado. Le transfert n’envoie aucun message.

### Préversion vide sur Supabase

Les devis client et les comptes restent en production. La démo fonctionne sans compte. L’initialisation ne copie aucun ancien essai, ne réinitialise aucune base existante et n’utilise aucun accès Neon.

1. Créer un deuxième projet vide à Francfort. Fermer les inscriptions et la connexion anonyme en gardant la connexion e-mail activée. Le relier uniquement à Preview dans Vercel avec le préfixe `BETA`. Vérifier les variables `BETA_SUPABASE_*` et `BETA_POSTGRES_*`, notamment la référence du projet et le pooler. Conserver un `SESSION_SECRET` de test indépendant.
2. Sur Preview uniquement, définir `APP_DEMO_MODE=true`, `MAIL_SIMULATE=true`, `PREVIEW_MIKADO_BACKEND=supabase` et `MIKADO_PREVIEW_MIGRATION=init/SHA`. Déployer en préversion la version de `main` correspondant au SHA complet. Le serveur vérifie la destination, restreint les droits par défaut avant Prisma, crée un bucket privé et contrôle les tables. Après interruption, `resume/SHA` exige le même reçu privé inachevé et une base toujours sans données métier.
3. Après `MIKADO_PREVIEW verified`, remettre `MIKADO_PREVIEW_MIGRATION=off` et redéployer en préversion. Le build vérifie le reçu de cette base avant toute nouvelle migration. Contrôler la démo avant de retirer l’ancienne intégration.

### Nettoyage ponctuel des essais de production

La commande `scripts/cleanup-beta.ts` est inactive par défaut. Elle exige une production Supabase, `MIKADO_MIGRATION=off` et une autorisation `MIKADO_BETA_CLEANUP` liée à un SHA complet de `main`. Commencer par `check/SHA`, vérifier les empreintes des dix dossiers inventoriés et la sauvegarde séparée des deux dossiers à conserver. En cas de différence, arrêter et rapprocher les données. Ne jamais utiliser la purge générale du portail pour cette opération.

`apply/SHA` limite la suppression aux huit dossiers de test inventoriés. La transaction contrôle à nouveau les documents avant et après suppression et inscrit un reçu au journal. Le retrait des quatre PDF privés ne concerne que les objets connus sans référence restante et peut reprendre après interruption. Terminer par `verify/SHA`, remettre la variable sur `off` et redéployer. Seul le compte de test associé aux deux devis fictifs du bureau de test est retiré de Mikado et de Supabase Auth. Son adresse doit être l’alias exact de l’administrateur et son UUID doit correspondre. L’accès local est coupé avant le retrait distant. Les trois comptes à conserver, carnets indépendants, compteurs, journaux d’audit et la bibliothèque restent en place.

### Certificat du transfert Vercel

Les clients PostgreSQL du transfert vérifient le nom du serveur et sa chaîne de confiance avec `verify-full`. Neon conserve les autorités du système. Pour le serveur de destination, le transfert utilise les autorités de Node et le [certificat public Supabase Root 2021 CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt). Un fichier explicitement configuré via `PGSSLROOTCERT` reste prioritaire pour cette destination. Le certificat public est vérifié par empreinte et expire le 26 avril 2031. En cas de rotation, vérifier le nouveau certificat auprès de Supabase et mettre à jour le fichier et les deux empreintes. Les diagnostics PostgreSQL indiquent une étape et une catégorie d’erreur sans publier les sorties du client.
