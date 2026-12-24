# Aide de Brique Code

Le mode d'emploi de l'app, pour répondre à la personne.

## Les écrans

- **Bien démarrer** : au premier lancement, 4 étapes : ton PC, ton IA, la dictée, prêt. On le revoit avec « Vérifier
  mon installation » sur l'accueil.
- **Accueil** : décris ton projet, donne un nom, « Créer le projet ». Chaque projet a son dossier.
- **Ouvrir un dossier** (accueil) : pour un projet que tu as déjà. Il reste à sa place, et Brique ne change aucun de tes
  fichiers : il ajoute les siens (.brique, brique.json, le plan, la mémoire), cachés de ton Git. Il trouve tout seul la
  commande des tests. « Retirer de Brique » l'enlève de la liste sans rien supprimer.
- **Essaim** : les IA tournent dans de vrais terminaux, côte à côte. La première est l'IA générale (le chef). La barre
  du bas envoie une demande à l'IA choisie.
- **Projet** : cinq pages.
  - **Plan** : la description que chaque IA lit en premier, et les étapes. « Faire le plan par l'IA » l'écrit,
    « Faire l'étape suivante » lance la prochaine.
  - **Tâches** : une tâche par ligne. « Tout lancer » les donne aux IA, 3 en même temps, chacune dans sa copie. Brique
    prend l'IA à qui il reste le plus d'abonnement, ou celle que tu choisis. À la fin, la tâche passe dans Fini, ou dans
    À relire si c'est à toi de décider.
  - **Fichiers** : lire, chercher et modifier (Ctrl+S enregistre). « Demander à une IA » envoie ta question avec les
    lignes choisies.
  - **Aperçu** : lance ton site ou ton app et le montre, en taille ordinateur, tablette ou téléphone. S'il plante, un
    bouton donne l'erreur à une IA.
  - **Carte** : les fiches de la mémoire, les fichiers et leurs liens, avec chaque IA en couleur sur ce qu'elle touche. Un
    fichier touché par deux IA devient rouge. Molette pour zoomer, double clic pour ouvrir. « Dossier de la mémoire »
    s'ouvre aussi dans Obsidian (« Ouvrir un dossier comme coffre »).
- **Historique** : trois pages. Le nombre sur l'onglet, c'est le travail qui attend ton avis.
  - **À valider** : ce que chaque IA a fait dans sa copie, à voir, ajouter ou refuser, et le bouton des tests.
  - **Tâches faites et versions** : les tâches, les tokens, les versions du code et les copies du jour.
  - **GitHub** : mettre ton projet en ligne.
- **Comptes IA** : installer et connecter chaque IA, la dictée, la tablette, le journal. « Se connecter » ouvre la page
  d'autorisation dans ton navigateur : accepte, et Brique le voit tout seul.
- **Ctrl+K** : tape quelques lettres pour aller à n'importe quelle page.

## Travailler à plusieurs IA

- **Lancer une IA** : clique son nom en haut de l'Essaim. Tu peux en lancer plusieurs, de marques différentes. Le mieux :
  2 ou 3, chacune sur une partie différente du projet.
- **Éco, Normal, À fond** : le petit menu à côté des boutons « + » choisit la force des prochaines IA. Éco : économe, pour
  les petites demandes. Normal : le réglage conseillé. À fond : pour un problème difficile, bien plus cher. Une IA déjà
  lancée se change en haut de son terminal, quand elle a fini (Gemini : seulement avant de lancer).
- **Équipe** : le chef peut demander des aides (4 au plus). Chacune a sa zone, puis rend un rapport au chef.
- **Une copie par IA** : la première IA travaille dans ton projet, chaque autre dans sa copie. Quand elle finit, Brique
  assemble son travail avec le tien, lance les tests, puis l'ajoute. Si les tests échouent ou si deux IA ont changé les
  mêmes lignes, l'IA corrige elle-même (2 essais), puis c'est toi qui décides dans « À valider ». Il faut Git.
- **Relu par une autre IA** (À valider) : le travail fait dans une copie est relu avant d'entrer dans le projet, par une IA
  qui n'a pas suivi la conversation : une autre marque si elle est prête, sinon la même dans une conversation neuve. Elle
  cherche les bugs, les tests affaiblis et le code en trop. Une seule fois, et seulement les changements.
- **Je valide chaque travail** (À valider) : chaque nouvelle IA, chef compris, démarre dans une copie à valider, même si les copies sont désactivées. Relance les IA déjà ouvertes directement dans le projet. Si la copie échoue, le lancement est bloqué.
- **Plan commun** : chaque IA note dans le plan l'étape qu'elle prend : « en cours », puis « prête », puis cochée quand son
  travail est dans le projet. Une autre IA ne peut pas prendre la même étape, et Brique la prévient si elle touche aux
  mêmes fichiers. Si une IA s'arrête, son étape redevient libre. Ce que tu demandes hors du plan va dans « Demandes en
  plus ». Tu peux modifier le plan quand tu veux.
- **Entre elles** : les IA peuvent s'envoyer de courts messages et se demander un avis. Elles ne reçoivent d'ordres que de
  toi.
- **Mémoire commune** (Projet › Mémoire) : la même pour toutes les IA, en direct.
  - **Tes règles** : ce que tes IA doivent toujours faire, ou jamais. Écris-les là, ou dis-le à une IA : elle la note.
    Si tu dis « toujours », « jamais » ou « arrête de… », Brique te propose d'en faire une règle. Rien n'est gardé sans toi.
  - **Fiches** : ce que les IA savent de chaque partie, les choix et les pièges. Tu peux les corriger.
  - **Déjà fait** : Brique note tout seul chaque demande finie, son résultat et les fichiers changés.
  - À chaque demande, Brique rappelle à l'IA les 2 ou 3 notes qui parlent du sujet, une seule fois : ça use peu de
    tokens. Une demande tapée directement dans le terminal de Codex, Antigravity, Gemini ou OpenCode n'a pas ce rappel.
  - Les fiches sont dans le dossier `memoire-ia`, qui s'ouvre aussi dans Obsidian.
- **Limite d'abonnement** : quand une IA l'atteint, elle se met en pause et reprend toute seule à la remise à zéro
  (laisse Brique ouvert). « Passer à… » donne la suite tout de suite à une autre IA, avec un court résumé. Pour que ce
  soit automatique : Comptes IA, « Passer la suite à une autre IA ». Les jauges de Claude et Codex sont au même endroit.
- **Reprendre** : après une fermeture, « Reprendre » rouvre les IA dans leur conversation.
- **Arrêter une IA** : le bouton d'arrêt en haut de son terminal.

## Revenir en arrière

- **Annuler le travail d'une IA** : « … » en haut de son terminal, puis « Annuler son dernier travail ». Brique montre les
  fichiers qui changent et garde ce que les autres ont fait depuis. Au même endroit, « Remettre son travail ». Si les
  mêmes lignes ont changé depuis, Brique ne touche à rien et propose l'historique.
- **Versions du code** : Brique garde une version après chaque tâche, et toutes les 15 min quand tu modifies toi-même.
  « Revenir à cette version » ne supprime rien : la version d'avant reste dans la liste. Les clés (.env) et les
  dépendances ne changent pas.
- **Marquer comme publiée** : à cliquer quand tu mets une version en ligne. Tu pourras la corriger plus tard sans tes
  nouveautés, puis « Terminer le correctif » les remet.
- **Copies du jour** : un .zip par jour (7 derniers jours, puis une par semaine pendant 2 semaines).
- **Supprimer un projet** : bouton « … » de sa carte sur l'accueil. Il part dans la Corbeille de Windows.

## Coûts et tokens

- **IA sur ton PC** (Comptes IA) : sans abonnement ni limite, avec OpenCode et Ollama (ou LM Studio). Brique propose des
  modèles, les télécharge et les règle. C'est moins fort que Claude ou Codex : bien pour les petites tâches, ou pour
  prendre la suite quand un abonnement est à sa limite.
- **Tokens d'une IA** : le petit nombre en haut de son terminal, mis à jour à la fin de chaque demande. Passe la souris
  dessus pour le détail. Rien ne s'affiche pour Antigravity, Gemini et OpenCode, qui ne le donnent pas.
- **Abonnement** : Brique utilise l'abonnement de chaque IA, payé chez son éditeur. Les prix affichés montrent ce que le
  même travail coûterait à l'usage : ils ne sont pas facturés.
- **Clé API** : Claude Code peut aussi marcher avec une clé Anthropic, payée à l'usage. Une limite par jour bloque alors
  les nouvelles demandes.
- **Nouvelle conversation** : quand une conversation Claude devient longue, elle note l'important dans la mémoire commune et
  repart à zéro. Ça coûte moins cher. Réglage dans Comptes IA, « Réglages avancés ».

## Le reste

- **Dictée** : F8 pour parler au lieu d'écrire. Avec Whisper (Comptes IA), tout reste sur le PC.
- **Fichiers joints** : colle ou dépose une image ou un document dans la barre du bas.
- **GitHub** (Comptes IA, ou Historique) : « Se connecter à GitHub » copie un code et ouvre la page de GitHub : colle-le et
  accepte. Rien à installer. « Ouvrir depuis GitHub », sur l'accueil, copie un de tes dépôts sur ce PC.
  Une fois connecté, tes IA peuvent lire tous tes dépôts, et y écrire avec ton accord : fichiers, nouveaux dépôts, tickets,
  demandes de fusion. « Laisser les IA écrire sans me demander » (Comptes IA) enlève cette question, sauf pour supprimer,
  donner un accès ou écrire là où tout le monde peut lire. Supprimer un dépôt et changer tes clés se fait seulement sur github.com.
  « Envoyer sur GitHub » crée un dépôt privé la première fois, puis envoie ce qui a changé. Rien ne part sans ton clic. Tu
  peux aussi le demander à une IA : Brique te demande ton accord avant. « Rendre public » laisse tout le monde lire ton
  code. Un fichier qui ressemble à une clé reste sur le PC.
- **Partager** : l'icône à côté du nom fait un .zip sans clé ni compte. « Ouvrir un projet partagé » est sur l'accueil.
  Tant que tu ne l'as pas regardé, les IA demandent avant d'agir.
- **Tablette** : Comptes IA, « Accès depuis la tablette ». Le PC reste allumé, il faut Tailscale sur les deux appareils.
- **Ça marche pas ?** : Comptes IA, « Vérifier et réparer ». Sinon « Copier le journal » pour demander de l'aide : les
  clés n'y sont pas.
