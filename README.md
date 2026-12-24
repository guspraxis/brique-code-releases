# Brique Code

Plusieurs IA codent ensemble sur le même projet, avec tes abonnements.

Marche avec Claude Code, Codex, Antigravity, Gemini et OpenCode. Brique lance leurs programmes officiels : tu te
connectes chez eux, Brique ne voit pas tes mots de passe.

Tu écris ta demande, tu vois ce que l'IA fait, sa réponse et les fichiers changés. Un clic annule.

Pour Windows : prends le fichier `.exe` de la [dernière version](https://github.com/guspraxis/brique-code-releases/releases/latest).
Ensuite, l'appli se met à jour toute seule.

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
