# Brique Code 0.31.0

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
