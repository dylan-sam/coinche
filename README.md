# Coinche suisse

Durant les années Covid, j'ai codé une version en ligne du jeu de Jass Coinché joué dans la section de mathématiques à l'EPFL. Le jeu a été initialement codé sur Godot et était hébergé sur la plateforme Gotm.io, qui n'existe plus. Le projet Godot source est disponible dans ce Github. Je me suis aidé de l'IA pour mettre à jour le jeu et le proposer sur Github Pages.

**[Jouer à la Coinche en ligne](https://dylan-sam.github.io/coinche/)**

Pour les parties physiques, j'ai aussi codé, à l'époque, une application pour compter automatiquement les scores [ouvrir Comptage Coinche](https://dylan-sam.github.io/comptage-coinche/) ([Github](https://github.com/dylan-sam/comptage-coinche/)).

Le jeu suit les [règles du tournoi de coinche.ch](https://coinche.ch/regles_coinche.pdf). [Site de la Coinche](https://coinche.ch/). 

![Une partie de Coinche dans le navigateur, avec le pli en cours et les cartes en main](docs/coinche.png)

## Jouer dans le navigateur

1. Une personne choisit **Héberger une partie** et garde son onglet ouvert.
2. L’hôte choisit **Créer un lien de groupe** et partage ce même lien avec ses trois invités.
3. Chaque invité ouvre le lien, sélectionne une place libre différente, saisit son nom et renvoie son **lien de réponse** à l'hôte. Il garde son onglet ouvert.
4. L’hôte colle les trois liens de réponse sous **Copier le lien**, dans n’importe quel ordre, puis choisit **Valider les réponses**. À quatre, l’hôte commence la partie.

![Le bouton Copier le lien et les trois champs de réponse](docs/coinche-replies.png)

En cas de déconnexion d'un joueur, la table se met en pause. L’hôte crée un nouveau lien de groupe pour la place encore libre.

Les liens d’invitation et de réponse contiennent les données nécessaires à la connexion WebRTC. Ils sont à partager directement avec les personnes invitées. La découverte de l’adresse utilise un service STUN public. Les cartes circulent ensuite directement entre chaque invité et le navigateur de l’hôte. Les réseaux qui exigent un relais TURN peuvent empêcher la connexion directe. La fermeture de l’onglet de l’hôte termine la session, il faut donc que l'hôte ait une connexion fiable.

## Règles et confiance

Le donneur tourne dans le sens inverse des aiguilles d’une montre. Les enchères, les plis, la coinche, la surcoinche, le match, la générale, les annonces de victoire et le décompte sont validés par le navigateur de l’hôte. La consultation du dernier pli et l’affichage des points sont réglables à l’ouverture de la table. Le mélange logiciel remplace la coupe physique.

Chaque invité reçoit uniquement sa main, les informations publiques et les actions qui lui sont proposées. Les sièges sont liés aux connexions, les cartes jouées sont vérifiées par l’hôte, et une ancienne action ne peut pas être rejouée sur une révision plus récente. L’hôte a accès à l’état de la partie via son navigateur et doit donc être une personne de confiance.

## Développement

La version Web réutilise les images du jeu Godot et fonctionne sans dépendance JavaScript externe. Le projet Godot 3 historique est conservé pour référence. Sa version ENet destinée à gotm.io ne fait pas partie de la publication Web.

    npm test
    npm run build
    python -m http.server 8000 --directory build/pages

Le workflow Pages publie **build/pages** depuis la branche **main** lorsque GitHub Actions est sélectionné dans les paramètres Pages.
