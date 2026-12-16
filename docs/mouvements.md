# Interactions de Mikado Pro

Les guides publics [animate, choreograph et gestures d’Emil Kowalski](https://github.com/emilkowalski/skills) sont aussi dans `.claude/skills`. Les sources utilisées sont indiquées dans leurs fichiers de provenance.

## Déroulé

- **Ouvrir une pièce** fait apparaître les lignes ensemble, sur 200 ms et 6 px. La fermeture ramène l’aperçu en 120 ms. Le titre reste en place. Le bouton de remplacement reçoit immédiatement le focus.
- **Monter ou descendre une pièce** déplace les deux pièces concernées ensemble en 200 ms. [Motion Mini](https://motion.dev/docs/animate) part de leur position à l’écran, y compris si un second clic interrompt le premier. Un grand déplacement qui sortirait de l’écran est instantané. Le reste du devis reste immobile.
- **Changer de page** révèle la liste d’un bloc en 120 ms, après la réponse serveur. Les filtres et la navigation restent fixes. La frappe dans la recherche ne déclenche aucun effet.
- **Annuler un geste** reste disponible pendant 10 secondes. [Sonner](https://github.com/emilkowalski/sonner) gère l’apparition, la pause au survol et la fermeture par balayage. Le raccourci Alt + T amène au message. Seul le dernier geste de la page courante peut être annulé.

La navigation au clavier et la préférence système de réduction des animations coupent les mouvements des pièces et des listes. Les montants, champs et boutons sont utilisables dès le premier rendu.

## Contrôle manuel

1. Sur un devis modifiable, ouvrir puis replier une pièce à la souris. Répéter avec Entrée. Vérifier la position du focus.
2. Descendre la première pièce, attendre l’enregistrement puis annuler. Vérifier l’ordre et le total, puis recharger le devis et les vérifier de nouveau. Répéter, puis quitter le devis. Le message disparaît.
3. Parcourir une liste filtrée de plus de 25 éléments en administrateur et en architecte. Vérifier le retour, le rechargement et le format téléphone.
4. Activer « Réduire les animations » et reprendre les trois parcours. Au toucher, balayer une notification et vérifier que le geste ne modifie pas le devis.
