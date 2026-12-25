---
name: brique-securite
description: À lire avant de mettre en ligne, ou de toucher à une connexion, un paiement, des fichiers envoyés ou des données de gens, pour ne rien laisser ouvert.
---

# Sécurité

Pars de cette idée : tout ce qui vient du navigateur peut être faux, et tout ce qui y est envoyé peut être lu.

- **Clés** : jamais dans le code, dans la page ni dans git. Un fichier `.env` ignoré par git, lu par le serveur. Une clé déjà
  envoyée dans git est perdue : dis à la personne de la changer, l'effacer ne suffit pas.
- **Droits** : le serveur vérifie à chaque demande qui parle **et** que cette donnée est à lui. Essaie avec le numéro d'un
  autre compte. Supabase, Firebase : règles d'accès activées sur chaque table, testées sans être connecté.
- **Mots de passe** : un service connu, ou `argon2`/`bcrypt`. Cookies `HttpOnly`, `Secure`, `SameSite`. Limite les essais.
- **Ce qui entre** : vérifié par le serveur (genre, taille, valeurs permises). Requêtes préparées, jamais de texte collé dans du
  SQL ou une commande. Texte des gens affiché comme du texte, pas comme du HTML.
- **Fichiers envoyés** : taille limitée, vrai type vérifié, nom refait, rangés hors du dossier public.
- **Paiement** : le prix vient du serveur, et la commande n'est validée que par le message signé du service de paiement.
- **Dépendances** : `npm audit` (ou l'équivalent), les graves d'abord.

Essaie vraiment d'entrer là où tu ne dois pas, puis dis à la personne : ce qui est protégé, ce qui reste ouvert, ce qu'elle
doit faire elle-même. Ne dis jamais « c'est sûr à 100 % ».
