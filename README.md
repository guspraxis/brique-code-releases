# Brique Code

Plusieurs IA codent ensemble sur le même projet, avec tes abonnements.

Marche avec Claude Code, Codex, Antigravity, Gemini et OpenCode. Brique lance leurs programmes officiels : tu te
connectes chez eux, Brique ne voit pas tes mots de passe.

Tu écris ta demande, tu vois ce que l'IA fait, sa réponse et les fichiers changés. Un clic annule.

Pour Windows : prends le fichier `.exe` de la [dernière version](https://github.com/guspraxis/brique-code-releases/releases/latest).
Ensuite, l'appli se met à jour toute seule.

## Cerveau · 0.35.0

Sur le PC, ouvre **Cerveau** dans le menu du projet : la carte des fichiers, des fiches de mémoire et des demandes, avec leurs liens. **Comprendre le projet** liste les parties du projet et les fichiers les plus reliés. **Contexte**, **Diagnostic** et **Historique** montrent ce que les IA reçoivent, les fiches à relire et les versions. Le dessin du cerveau est un décor : seuls les points sélectionnables viennent de ton projet. [Détails](docs/0.35.md)

## Studio · 0.33.0

Sur le PC, dans **Aperçu**, lance ton site puis choisis **Studio · Modifier en cliquant**. Clique sur un élément de la page pour voir ses dimensions. Essaie une couleur de texte ou de fond, une taille de police, un arrondi et des marges internes horizontales ou verticales. Les réglages s’affichent temporairement sur la page, sans écrire dans tes fichiers.

**Avant** et **Après** permettent de comparer le rendu. **Réinitialiser** retire les réglages et conserve ta demande. La croix annule l’essai. Pour faire modifier le code, clique sur **Demander**. L’IA reçoit tes consignes, les styles choisis, le sélecteur, un extrait de balise et les dimensions au moment du clic. Si la page remplace l’élément, sélectionne-le à nouveau.

La prévisualisation peut être limitée par les styles prioritaires du site. Pour joindre une capture annotée, utilise **Montrer**.

## Autopilot · 0.32.0

Sur le PC, choisis **Autopilot** dans la barre de discussion ou **Plan › Tâches › Nouvelle mission Autopilot**. Décris ton objectif. Écris une étape par ligne ou demande une proposition à Claude, Codex ou Gemini. La planification consulte la synthèse de mémoire dans une conversation séparée. Clique sur **Récupérer la réponse** une fois le plan prêt.

Exemple de plan à relire avant lancement :

```text
Créer la validation du formulaire | fini quand : un champ vide est refusé
Écrire les tests du calcul des prix
[1,2] Intégrer le formulaire et exécuter les tests du projet
```

Les deux premières étapes peuvent démarrer ensemble. La troisième attend les deux premières. **Préparer sans lancer** ajoute les étapes au tableau. Double-clique sur une étape pour modifier son texte. Clique sur sa priorité pour changer l’IA ou les prérequis. **Valider et démarrer** lance uniquement cette mission. Chaque IA travaille en mode **Auto** dans sa copie : elle te demande seulement ce qui est risqué. Une étape de vérification sans modification se termine seule si l’IA confirme que tout est bon. Sinon la mission affiche **T’attend** avec la raison, et son temps s’arrête jusqu’à ta réponse.

**« fini quand : … »** donne le critère de réussite d’une étape. L’IA doit confirmer qu’il est rempli avant que son travail entre dans le projet. Sinon Brique le lui redemande une fois, puis te laisse décider dans **Historique › À valider**. Si une IA s’arrête ou si Brique est fermé, **Reprendre** continue l’étape dans la même copie, et dans la même conversation quand c’est possible.

Le PC ne se met pas en veille pendant qu’une IA de la mission travaille. Brique te prévient quand la mission t’attend, se met en pause ou se termine.

Par défaut, trois agents au maximum travaillent dans des copies distinctes, avec 20 étapes, 60 minutes et trois corrections automatiques par étape. Brique utilise les vérifications disponibles dans le projet. Un travail terminé ne garantit pas que le projet possède des tests. La publication GitHub reste une action séparée.

**Pause** suspend les nouveaux départs et les nouvelles corrections. Les agents déjà lancés peuvent finir. Les limites sont indicatives car les compteurs dépendent des fournisseurs et arrivent parfois après une étape. La planification est hors budget. En pause, ajuste les plafonds totaux ou reprends la mission. **Arrêter** ferme les agents en cours sans annuler les modifications déjà intégrées.

Après une interruption, rouvre le tableau, vérifie les copies dans Historique, puis reprends explicitement. Les étapes, compteurs et états sont enregistrés dans `.brique/taches.json`. Le bilan récapitule la dernière mission du projet.

Les autres modes de la barre sont **Développement** pour les demandes habituelles, **Discussion** pour une question en mode plan et **Plan** pour obtenir une proposition sans lancer la mission.

## Nouveautés de la 0.31.0

Dans **GitHub**, ouvre **Choisir les fichiers** pour décocher les changements à laisser sur le PC. Sans rien décocher, tout part. **Commit local** enregistre les fichiers sélectionnés sans publication. **Envoyer sur GitHub** envoie aussi les commits précédents de la branche. Pour un nouveau projet, initialise Git avant de sélectionner les fichiers. La liste présente les 500 premiers chemins modifiés : si tu en décoches un, les autres fichiers non affichés restent sur le PC. Une suppression et une création représentent un renommage, coche les deux.

Sous **Branche**, consulte les 25 derniers commits, crée ou ouvre une branche locale sur un dépôt propre. Après envoi de la branche, indique la branche cible et le titre pour créer une pull request. **GitHub Actions** charge les 15 dernières exécutions de la branche. **Issues ouvertes** affiche les tickets parmi les 100 derniers éléments ouverts. Relis le titre du ticket dans le formulaire avant de créer la tâche.

Dans **Plan › Tâches**, clique sur la priorité pour choisir une IA et les prérequis. **Tout lancer** démarre en priorité les tâches disponibles les plus urgentes. La progression compte les tâches terminées du tableau. Une tâche à relire attend ta validation.

Sur PC, **Activité** regroupe les demandes en attente et les 60 derniers événements de la session. Les notifications système apparaissent quand Brique est en arrière-plan.

## Nouveautés de la 0.30.0

Sur le PC, tape `@` puis choisis un fichier. Son nom reste dans ta phrase et le fichier est joint à la demande. La croix retire la pièce jointe.

Dans la barre latérale, filtre les conversations par titre ou par IA. Le crayon permet de renommer ou d’épingler une conversation enregistrée sur cet appareil.

**Suivi du projet** affiche les tokens des sessions ouvertes et permet de vérifier les connexions. Les 30 dernières comparaisons, tous projets confondus, sont résumées dans `comparaisons.json` dans les données locales de l’application. Ce fichier contient des extraits de demandes et de réponses. Après redémarrage, les résumés sont en lecture seule et les copies restent à examiner dans **À valider**.

## Mémoire du projet

Dans **Mémoire**, crée une fiche avec une phrase, un module comme `Interface/Navigation`,
des étiquettes et les fichiers concernés. Filtre par module, type ou étiquette. Les archives
restent consultables. Pour effacer une fiche, archive-la, place-la dans la corbeille, puis
confirme la suppression. Les versions antérieures conservent leurs propres copies.

Le bouton **Reprendre le projet** affiche les dernières tâches, le plan et des références à
consulter. Copie cette synthèse pour reprendre dans une autre conversation. Les favoris
servent au classement. Les épingles ajoutent une courte référence au sommaire des IA.

Quand un fichier suivi change, la fiche passe dans **À vérifier**. Elle ne revient dans les
rappels automatiques qu’après vérification ou retour au contenu connu.

Saisis une demande dans la recherche puis clique sur **Voir ce que reçoit l’IA** pour simuler
les notes rappelées au début d’une conversation. Le plafond par projet est de 480 caractères
par défaut. Tu peux choisir 240 ou 900 caractères ou désactiver les rappels. Les règles, le
sommaire et les recherches explicites sont séparés. Le nombre de tokens affiché est une estimation.

Les fichiers `memoire-ia/*.md` restent la référence. Ouvrir le catalogue ne convertit pas les
anciennes fiches. Brique ajoute les métadonnées des fiches modifiées dans des commentaires
Markdown à conserver. L’index SQLite FTS5 est local, en mémoire, et se reconstruit à la demande.
Sans SQLite, la recherche utilise le même classement directement sur les notes.

## Résultats par IA · 0.36.0

Dans **Historique**, **Résultats par IA** compare tes IA et leurs modèles, pour ce projet ou pour tous : demandes finies, travail ajouté du premier coup, tokens et durée d’une demande. Le modèle est noté à partir de cette version.

## Sauvegardes et reprise

Dans **Historique**, les versions portant le badge **Mémoire** incluent les fiches Markdown,
le plan, les règles du projet, les archives et le réglage de rappel. Pour revenir en arrière,
choisis le code, la mémoire ou les deux. Brique sauvegarde d’abord les changements en cours.
Les versions plus anciennes restent accessibles pour le code seul.

Ces sauvegardes restent sur le même disque. Conserve une copie séparée du projet avec ses
dossiers `memoire-ia/` et `.brique/` pour pouvoir le récupérer sur une autre machine.

[Notes pour reprendre le développement de Brique Code 0.36.0](REPRISE.md)

## Lancer

```
npm install
npm start
```

L'installeur Windows se fabrique avec `npm run dist`, ou sur GitHub : onglet Actions, « Installeur Windows ».
Pour sortir une version : change le numéro dans `package.json`, commit, puis `npm run publier`. GitHub teste, publie, et
l'appli installée se met à jour.

## Tests

```
npm test
npm run test:ui
```

## Où sont les choses

- `src/main` : le moteur (terminaux, équipe, versions, comptes)
- `src/renderer` : les écrans
- `src/main/mcp` : les outils donnés aux IA
- tes projets : `Documents/Brique Code`, ou le dossier que tu ouvres (il reste à sa place)
