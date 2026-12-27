# Brique Code 0.40.1

Page du projet : `projet.js` (onglet `projet`, celui par défaut). Une conversation est un agent : `launchAgent` (agents.js) en ouvre un avec sa demande, dans une copie si `copie`, sur une tâche si `step`. `agentPick` et `addAgent` sont dans `crew.js`, la barre des agents dans `swarm.js` (`drawStrip`), « à tous » et « Comparer » dans son menu. `beside` garde l’IA prête d’avance au lieu de la remplacer (ipc/terminals.js).

Tâches : `game-view.js` et `plan-list.js`, toujours sur `memoire-ia/plan.md`. L’agent coche sa tâche avec l’outil du plan (`stepRequest`).

Captures : `regard.js` (`pictureOf`, `shot`), dans la conversation et sur les cartes. `fil:image` ne donne que les images que l’agent a ouvertes.

GitHub : `gitCard` (git-ui.js) dit l’état et propose une seule action.

Cerveau : `brain-shape.js` fait les points (des tranches, et une chaîne par sillon), `cortex.js` les dessine en WebGL2 avec les données qui suivent les liens (fichiers et textes sur un second canvas). Sans WebGL, les points seuls.

Projets : `couleur` et `range` sont dans brique.json, `tile.js` dessine la couleur et les initiales.

Listes : les `select` ont le style de l’appli par `appearance: base-select` (styles.css).

Tests : `npm run test:ui -- crew`, `tasks`, `brain`, `eyes` et `compare`.

## Brique Code 0.39.0

Affichage des IA : `vue()` (store.js) vaut `cote`, `conversation` ou `terminal`. `swarm.js` choisit, `talk.js` fait une colonne (`columnsView`), `composer.js` la zone d’écriture (une par colonne, son brouillon par projet et `slot`). `direct.js` reprend les mêmes colonnes pour tous les projets.

`live.js` suit les IA de tous les projets pour la colonne de gauche, l’accueil et « En direct ». `chat.js` ne dépend plus du projet ouvert, seulement de sa session.

Cerveau : `brain.js` (`brainView`, page ou panneau `compact`), `check.js` (« Contrôle »), `cortex.js` (le dessin), `brain-data.js` (les liens). La fenêtre `intelligence.js` n’existe plus. `writeTo` (composer.js) écrit dans la zone utilisée.

`projects:avances` donne l’avancée des plans. Les projets épinglés sont dans le localStorage de l’appareil.

Tests : `node --test test/brain.test.js`, puis `npm run test:ui -- workspace` et `tabs`.

## Brique Code 0.38.1

Garde-fou (`askReason`, agent-hook.js) : `KEYS` demande avant de lire des clés hors du projet, `ASK_FIRST` et `DELETES` couvrent plus de façons d’effacer ou de lancer un programme pris sur internet. Il lit la commande, il n’enferme pas l’IA : un script qu’elle écrit peut tout faire.

Tablette : `OPEN` (remote.js) liste les familles de canaux permises. Une nouvelle famille est fermée tant qu’elle n’y est pas.

Tests : `node --test test/libre.test.js test/remote.test.js test/web.test.js`.

## Brique Code 0.38.0

Outil MCP `web` : `web.js` lit une page dans une fenêtre de `yeux.js` (`siteWindow` avec `allowed`). `onInternet` refuse le PC et le réseau local, page et requêtes comprises. `passages` choisit les lignes utiles, `PART` coupe le reste. Après une étape, seul le texte nouveau revient.

La recherche reste celle de chaque IA. Celle d’OpenCode est allumée par `OPENCODE_ENABLE_EXA` (agents.js).

Tests : `node --test test/web.test.js`, puis `npm run test:ui -- internet`.

## Brique Code 0.37.0

Une seule liste : memoire-ia/plan.md. `plan-etapes.js` lit et écrit les étapes (`Attend`, `IA`), `before` donne ce qu’une étape attend. `taches.js` ne garde dans taches.json que la mission et ses étapes (`etape` = le texte dans le plan) et écrit leur état dans le plan (`mark`). Avant chaque départ, `fit` relit le plan. Les tâches et missions d’avant sont versées dans le plan une fois (`adopt`).

Un critère qui n’est qu’une commande entre accents graves (`pilot.command`) est lancé par Espaces.finish après les tests du projet. `pilot.handoff` donne à une étape le résumé et les fichiers de ses prérequis.

Écrans : `game-view.js` (la page), `plan-list.js` (les étapes), `pilot.js` (Autopilot), `hud.js` (la ligne du bas).

Tests : `node --test test/taches.test.js test/plan.test.js test/espaces.test.js`, puis `npm run test:ui -- autopilot` et `steps`.

## Brique Code 0.36.0

Critères d’Autopilot : `critere` dans taches.json, lu par pilot.prepare. Assemblage.finish le contrôle avant d’ajouter le travail (Taches.confirmed), avec un seul rappel. Une étape interrompue porte `cut` et reprend dans sa copie, avec son `slot` si la conversation existe encore.

L’historique note `modele`, `bilan` (ce qu’est devenu le travail d’une copie) et `suite` (une correction). src/main/resultats.js en fait les résultats par IA.

Tests : `node --test test/taches.test.js test/resultats.test.js`, puis `npm run test:ui -- autopilot`.

## Brique Code 0.35.0

Autopilot démarre ses IA en mode Auto. pilot.clock (src/main/pilot.js) arrête le temps quand la mission attend la personne et donne la raison dans mission.waiting. Une étape sans modification est finie seulement si la réponse de l’IA se termine par « ÉTAPE VALIDÉE » (Taches.verify).

Tests : `node --test test/taches.test.js test/brain.test.js test/studio.test.js`, puis `npm run test:ui -- autopilot`, `tools` et `tasks`.

## Brique Code 0.33.0

Studio réutilise la sélection de viser.js. Les ajustements temporaires passent par apercu:studio, limité aux propriétés prises en charge. La page conserve la référence de l’élément et annule l’effet à la fermeture du panneau. Le contexte envoyé à l’agent est construit dans src/renderer/js/studio.js.

Régression ciblée avec `node --test test/studio.test.js`. Vérifier aussi la sélection dans un aperçu local, le retour au style initial, la suppression d’une cible et le rechargement de la page.

## Brique Code 0.32.0

Le plan passe par src/renderer/js/pilot.js, ipc/taches.js et src/main/pilot.js. Taches conserve une mission par projet et réserve les places avant de démarrer les terminaux. Assemblage applique les limites de correction. Les notifications de tokens arrivent parfois après la fin des demandes.

Vérification locale sans GitHub Actions, avec Node 24, Git et les dépendances installées :

```sh
node --test --test-concurrency=2 test/espaces.test.js test/limites.test.js test/remote.test.js test/delivery.test.js test/canal-claude.test.js test/demandes.test.js test/comparer.test.js test/taches.test.js test/version31.test.js
```

Les tests isolent les services externes. Le parcours de publication et le contrôle de l’application Windows restent séparés de cette commande.

## Brique Code 0.31.0

Le panneau GitHub passe par git-ui.js, ipc/outils.js, depot.js et github.js. Les sélections explicites utilisent git commit --only. Les appels existants des IA sans sélection conservent leur comportement. Le tableau utilise priority (0 à 2) et after (identifiants des prérequis) dans taches.json. Les anciennes tâches ont la priorité normale.

Tests complémentaires à la 0.30.0 : `node --test test/version31.test.js test/taches.test.js`. Les échanges GitHub du test sont simulés. Pour la validation Windows, exécuter npm test, npm run pack et npm run test:packaged. Tester les notifications en arrière-plan et l’ouverture de la conversation au clic.

## 0.30.0

Le suivi part de `src/renderer/js/overview.js`. Les comparaisons sont enregistrées par `src/main/comparer.js`. Le choix d’une solution repasse par les vérifications normales du projet.

Tests ciblés : `node --test test/canal-claude.test.js test/demandes.test.js test/comparer.test.js`. Vérifier également l’interface avec `npm run test:ui -- demandes` et le parcours de publication Windows avant diffusion.

## Mémoire (0.28.0)

La page Mémoire classe les fiches par module, type et étiquette. Elle propose une corbeille, trois profils de rappel et une synthèse de reprise. Les nouvelles versions enregistrent aussi le plan et les fiches. Historique peut restaurer le code, la mémoire ou les deux. Les projets 0.27 restent en Markdown.

## Où reprendre le développement

- Le parcours utilisateur part de `src/renderer/js/catalogue.js` et de `src/renderer/js/versions-ui.js`. Les appels du bureau passent par `src/main/preload.js` et `src/main/ipc/`.
- `src/main/catalogue.js` lit les anciennes lignes et les métadonnées des fiches, compare les empreintes des fichiers et produit l’index SQLite FTS5 en mémoire. `src/main/souvenirs.js` classe les résultats et sélectionne les rappels. Ces deux scripts sont aussi copiés dans les projets par `projects.js` pour les hooks.
- `src/main/memoire.js` gère les révisions, les opérations groupées, le sommaire de démarrage et la reprise. Le protocole MCP expose la mémoire aux agents via `src/main/mcp/brique-mcp.js` et `src/main/mcp-bridge.js`.
- `src/main/memoire-versions.js` enregistre un manifeste local par commit Git interne. `versions.js` et `espaces.js` couvrent le travail direct et les copies des agents. Les tâches postérieures à une restauration restent dans Historique. Les intervalles écartés servent uniquement à la mémoire.
- Le comptage dans `task-log.js` tient compte d’un sous-agent qui a déjà répondu pendant le relevé initial de la taille des fichiers.

## Vérifications utiles

```sh
npm ci
npm test
npm run test:ui -- memory history graph
```

Sous Windows, le parcours de publication lance aussi les tests sur l’application empaquetée. Le numéro de version est partagé entre `package.json` et `package-lock.json`. Le dépôt de distribution produit ensuite l’installeur et les fichiers de mise à jour.

## Points de vigilance

- Les trois profils limitent les rappels en caractères. Le panneau Contexte sépare les estimations de texte des tokens remontés par les agents.
- Une fiche marquée « À vérifier » reste consultable par recherche explicite. Les empreintes couvrent les fichiers ordinaires du projet de 2 Mio au plus, au moment de créer ou de modifier la fiche. Une ancienne note sans empreinte conserve le comportement de la version précédente.
- Les sauvegardes de mémoire sont locales. Pour conserver tout l’historique sur un autre ordinateur, il faut aussi transférer le dossier caché `.brique/versions/` avec le projet. Un clone Git du code seul ne contient pas les historiques privés.
- Claude passe par son canal officiel (`canal-claude.js`). Un dossier qui a déjà son `.claude` et que Claude n’a pas encore approuvé s’ouvre d’abord dans le terminal : ce canal ne pose pas la question de confiance.
