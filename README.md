# Coinche suisse

**[Jouer à la Coinche en ligne](https://dylan-sam.github.io/coinche/)**

Pour les parties physiques, [ouvrir Comptage Coinche](https://dylan-sam.github.io/comptage-coinche/).

Coinche à quatre joueurs avec un jeu de jass de 36 cartes. Le jeu suit les [règles du tournoi de coinche.ch](https://coinche.ch/regles_coinche.pdf). [Site de la Coinche](https://coinche.ch/). Les places opposées forment une équipe et la partie se joue à 2 000 points.

## Jouer dans le navigateur

1. Une personne choisit **Héberger une partie** et garde son onglet ouvert.
2. L’hôte choisit **Créer un lien de groupe** et partage ce même lien avec ses trois invités.
3. Chaque invité ouvre le lien, sélectionne une place libre différente, saisit son nom et renvoie son **lien de réponse**. Il garde son onglet ouvert.
4. L’hôte ouvre chaque réponse dans le même navigateur que sa table. À quatre, l’hôte commence la partie.

Si un lien est ouvert dans un autre navigateur ou depuis la fenêtre intégrée d’une messagerie, ouvrez-le dans le navigateur de la table. La section **Coller un code ou un lien** et l’invitation individuelle restent disponibles.

En cas de déconnexion, la table se met en pause. L’hôte crée une nouvelle invitation pour la place de la personne déconnectée. Un cinquième navigateur peut regarder la partie depuis une invitation de spectateur.

Les liens d’invitation et de réponse contiennent les données nécessaires à la connexion WebRTC. Ils sont à partager directement avec les personnes invitées. La découverte de l’adresse utilise un service STUN public. Les cartes circulent ensuite directement entre chaque invité et le navigateur de l’hôte. Les réseaux qui exigent un relais TURN peuvent empêcher la connexion directe. La fermeture de l’onglet de l’hôte termine la session.

## Règles et confiance

Le donneur tourne dans le sens inverse des aiguilles d’une montre. Les enchères, les plis, la coinche, la surcoinche, le match, la générale, les annonces de victoire et le décompte sont validés par le navigateur de l’hôte. La consultation du dernier pli et l’affichage des points sont réglables à l’ouverture de la table. Le mélange logiciel remplace la coupe physique.

Chaque invité reçoit uniquement sa main, les informations publiques et les actions qui lui sont proposées. Les sièges sont liés aux connexions, les cartes jouées sont vérifiées par l’hôte, et une ancienne action ne peut pas être rejouée sur une révision plus récente. L’hôte a accès à l’état de la partie via son navigateur et doit être une personne de confiance.

## Développement

La version Web réutilise les images du jeu Godot et fonctionne sans dépendance JavaScript externe. Le projet Godot 3 historique est conservé pour référence. Sa version ENet destinée à gotm.io ne fait pas partie de la publication Web.

    npm test
    npm run build
    python -m http.server 8000 --directory build/pages

Le workflow Pages publie **build/pages** depuis la branche **main** lorsque GitHub Actions est sélectionné dans les paramètres Pages.
