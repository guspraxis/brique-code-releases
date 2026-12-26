# Brique Code 0.29.0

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
