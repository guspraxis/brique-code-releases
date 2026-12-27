# Brique Code

Plusieurs IA codent ensemble sur le même projet, avec tes abonnements.

Marche avec Claude Code, Codex, Antigravity, Gemini et OpenCode. Brique lance leurs programmes officiels : tu te
connectes chez eux, Brique ne voit pas tes mots de passe.

Tu écris ta demande, tu vois ce que l'IA fait, sa réponse et les fichiers changés. Un clic annule.

Pour Windows : prends le fichier `.exe` de la [dernière version](https://github.com/guspraxis/brique-code-releases/releases/latest).
Ensuite, l'appli se met à jour toute seule.

## Un projet, plusieurs agents · 0.40.0

Une conversation, c’est un agent. Clique un projet : tu arrives sur sa page. Écris ce que l’agent doit faire, **Lancer**, et recommence pour le suivant. Chaque agent a sa carte, avec ce qu’il fait en ce moment, sa dernière capture et ses sous-agents. À droite : les tâches, GitHub et les dernières conversations.

**Tâches** remplace Plan : À faire, En cours, Fini. **Lancer un agent** sur une tâche, elle avance toute seule.

Les captures de ton site et les images que l’IA regarde sont dans la conversation.

Chaque projet a sa couleur. **Ranger** sort un projet des listes sans rien effacer.

## Tous tes projets, en même temps · 0.39.0

**Projets** montre une fiche par projet : ses conversations ouvertes, où en est son plan, et celui qui attend ta réponse en premier. Le menu « … » l’épingle, le renomme ou ouvre son dossier.

Dans un projet, les conversations sont **côte à côte**, chacune avec sa zone d’écriture. **En direct** réunit celles de tous tes projets : tu lis et tu réponds sans changer de page.

## Cerveau · 0.39.0

L’onglet **Cerveau** (sur le PC) réunit tout ce que Brique sait du projet : les fichiers, les fiches de mémoire et les demandes avec leurs liens, la carte des parties, tes règles et les contrôles. C’est un hologramme de points : tourne-le, zoome, entre dedans. La lumière circule le long des vrais liens entre tes fichiers, et les zones où un agent travaille s’allument en orange. **Ctrl+B** le garde à côté de n’importe quelle page. Clique un élément ou une partie puis **Demander à un agent**.

## Studio · 0.33.0

Sur le PC, dans **Aperçu**, lance ton site puis choisis **Studio · Modifier en cliquant**. Clique sur un élément de la page pour voir ses dimensions. Essaie une couleur de texte ou de fond, une taille de police, un arrondi et des marges internes horizontales ou verticales. Les réglages s’affichent temporairement sur la page, sans écrire dans tes fichiers.

**Avant** et **Après** permettent de comparer le rendu. **Réinitialiser** retire les réglages et conserve ta demande. La croix annule l’essai. Pour faire modifier le code, clique sur **Demander**. L’IA reçoit tes consignes, les styles choisis, le sélecteur, un extrait de balise et les dimensions au moment du clic. Si la page remplace l’élément, sélectionne-le à nouveau.

La prévisualisation peut être limitée par les styles prioritaires du site. Pour joindre une capture annotée, utilise **Montrer**.

## Internet · 0.38.0

Les IA cherchent sur Internet et y ouvrent des pages, dans une fenêtre cachée à elles. Elles lisent du texte, 4 000 lettres à la fois, ou seulement les passages qu’elles cherchent. Une photo part seulement si elles la demandent.

Aucun compte n’est connecté dans cette fenêtre, les mots de passe y sont refusés, et ton réseau (box, imprimante, autres programmes) reste fermé. Un projet reçu d’une autre personne attend que tu l’aies regardé.

## Tâches et Autopilot

L’onglet **Tâches** montre le plan du projet. Écris les tâches une par ligne, ou clique **Demander des idées à l’IA** : elle lit le projet et n’écrit que le plan. Dans la conversation, le bouton Plan sous ta demande fait la même chose. Le plan est un fichier du projet, `memoire-ia/plan.md` :

```text
- [ ] Créer la validation du formulaire
  - Fini quand : un champ vide est refusé
- [ ] Écrire les tests du calcul des prix
  - Fini quand : `npm test`
  - Attend : rien
- [ ] Intégrer le formulaire
```

**Lancer un agent** donne une tâche à un nouvel agent. **Tout faire avec Autopilot** (sur le PC) les fait toutes : chaque IA travaille en mode **Auto** dans sa copie, et l’étape est cochée quand son travail est dans le projet.

Une étape attend celles au-dessus, sauf si elle dit **Attend : rien** (en même temps que les autres) ou nomme les étapes à attendre. Elle peut aussi demander une IA précise.

**Fini quand** donne le critère de réussite. L’IA doit confirmer qu’il est rempli avant que son travail entre dans le projet. Sinon Brique le lui redemande une fois, puis te laisse décider dans **Historique › À valider**. Un critère écrit comme `` `npm test` `` est une commande : Brique la lance lui-même, et le travail n’entre que si elle réussit.

**T’attend** : Autopilot a besoin de ton avis, et son temps s’arrête. **Pause** laisse finir les IA déjà lancées. **Reprendre** continue une étape interrompue dans la même copie, et dans la même conversation quand c’est possible. **Arrêter** ferme les IA, sans annuler ce qui est déjà dans le projet.

Par défaut : trois IA à la fois, 60 minutes et trois corrections par étape. Les limites sont indicatives, car certaines IA donnent leurs tokens après coup, ou pas du tout. Le PC reste éveillé tant qu’une IA travaille. La publication sur GitHub reste une action séparée.

## Nouveautés de la 0.31.0

Dans **GitHub**, ouvre **Choisir les fichiers** pour décocher les changements à laisser sur le PC. Sans rien décocher, tout part. **Commit local** enregistre les fichiers sélectionnés sans publication. **Envoyer sur GitHub** envoie aussi les commits précédents de la branche. Pour un nouveau projet, initialise Git avant de sélectionner les fichiers. La liste présente les 500 premiers chemins modifiés : si tu en décoches un, les autres fichiers non affichés restent sur le PC. Une suppression et une création représentent un renommage, coche les deux.

Sous **Branche**, consulte les 25 derniers commits, crée ou ouvre une branche locale sur un dépôt propre. Après envoi de la branche, indique la branche cible et le titre pour créer une pull request. **GitHub Actions** charge les 15 dernières exécutions de la branche. **Issues ouvertes** affiche les tickets parmi les 100 derniers éléments ouverts. Relis le titre du ticket avant de l’ajouter au plan.

Sur PC, **Activité**, tout en bas, regroupe les demandes en attente et les 60 derniers événements de la session. Les notifications système apparaissent quand Brique est en arrière-plan.

## Nouveautés de la 0.30.0

Sur le PC, tape `@` puis choisis un fichier. Son nom reste dans ta phrase et le fichier est joint à la demande. La croix retire la pièce jointe.

Dans la barre latérale, filtre les conversations par titre ou par IA. Le crayon permet de renommer ou d’épingler une conversation enregistrée sur cet appareil.

Dans **Historique**, **Comparaisons** montre les demandes données à deux IA. Les 30 dernières, tous projets confondus, sont résumées dans `comparaisons.json` dans les données locales de l’application. Ce fichier contient des extraits de demandes et de réponses. Après redémarrage, les résumés sont en lecture seule et les copies restent à examiner dans **À valider**.

## Mémoire du projet

Dans **Cerveau › Règles et fiches**, crée une fiche avec une phrase, un module comme `Interface/Navigation`,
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

[Notes pour reprendre le développement de Brique Code 0.40.1](REPRISE.md)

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
