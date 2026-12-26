# Brique Code

Plusieurs IA codent ensemble sur le même projet, avec tes abonnements.

Marche avec Claude Code, Codex, Antigravity, Gemini et OpenCode. Brique lance leurs programmes officiels : tu te
connectes chez eux, Brique ne voit pas tes mots de passe.

Tu écris ta demande, tu vois ce que l'IA fait, sa réponse et les fichiers changés. Un clic annule.

Pour Windows : prends le fichier `.exe` de la [dernière version](https://github.com/guspraxis/brique-code-releases/releases/latest).
Ensuite, l'appli se met à jour toute seule.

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

## Sauvegardes et reprise

Dans **Historique**, les versions portant le badge **Mémoire** incluent les fiches Markdown,
le plan, les règles du projet, les archives et le réglage de rappel. Pour revenir en arrière,
choisis le code, la mémoire ou les deux. Brique sauvegarde d’abord les changements en cours.
Les versions plus anciennes restent accessibles pour le code seul.

Ces sauvegardes restent sur le même disque. Conserve une copie séparée du projet avec ses
dossiers `memoire-ia/` et `.brique/` pour pouvoir le récupérer sur une autre machine.

[Notes pour reprendre le développement de Brique Code 0.28.0](REPRISE.md)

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
