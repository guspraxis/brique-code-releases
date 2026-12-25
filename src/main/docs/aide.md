# Aide de Brique Code

Le mode d'emploi de l'app, pour répondre à la personne.

## Les écrans

- **Bien démarrer** : au premier lancement, 4 étapes : ton PC, ton IA, la dictée, prêt. On le revoit avec « Vérifier
  mon installation » sur l'accueil.
- **Accueil** : écris ta demande et envoie. Au-dessus, choisis où l'IA travaille : « Nouveau dossier » (créé à ton premier
  message, pas avant), « Dossier du PC » ou « Dépôt GitHub ». L'IA sait toujours où elle est.
- **Dossier du PC** : pour un projet que tu as déjà. Il reste à sa place, et Brique ne change aucun de tes
  fichiers : il ajoute les siens (.brique, brique.json, le plan, la mémoire), cachés de ton Git. Il trouve tout seul la
  commande des tests. « Retirer de Brique » l'enlève de la liste ; coche la case pour mettre aussi le dossier à la Corbeille.
- **À gauche** : tes projets, et sous celui qui est ouvert ses conversations. « Nouvelle conversation » (Ctrl+N) : écris
  ta demande, l'IA choisie sous le texte démarre avec. Une conversation fermée reste dans la liste : un clic la rouvre en entier. Passe la souris dessus : la poubelle la supprime. En bas, « Skills », « Outils », « Comptes IA » et « Aide ».
- **En haut** : le nom du projet et ses onglets. « Dossier » l'ouvre dans l'explorateur, « Lancer » démarre le site ou
  l'app, « GitHub » envoie son code.
- **Tout en bas** : ce que font tes IA, le chemin du dossier (à copier), et ce qu'il reste de chaque abonnement.
- **Conversation** : ta demande, chaque chose que fait l'IA (clique une ligne pour le détail), sa réponse, puis les fichiers
  modifiés, avec « Voir les changements », « Corriger » et « Annuler ». Sa réponse s'affiche pendant qu'elle l'écrit. Si elle
  te pose une question, les boutons sont là, et tu peux dire non avec un mot : elle le lit.
  « Arrêter » l'interrompt. Pour Claude, Codex, Antigravity et OpenCode ; Gemini montre son terminal. « Terminaux »,
  en haut, montre toutes les IA côte à côte.
  Quand l'IA ouvre ton site pour l'essayer, **« Ce que voit l'IA »** s'affiche à droite : la photo, ce qu'elle a fait et les
  erreurs. Un clic agrandit la photo.
  Sous la réponse, clique la durée pour voir où le temps est passé. Dans « … » : « Faire relire par une autre IA »
  cherche les erreurs du dernier travail, sans rien changer.
- **Demandes enregistrées** (l'éclair sous ta demande) : tes demandes habituelles, dans tous tes projets. Un clic en envoie
  une. « Enregistrer ce que j'ai écrit » ajoute la tienne.
- **Plan** : la description que chaque IA lit en premier, et les étapes. « Faire le plan par l'IA » l'écrit, « Faire
  l'étape suivante » lance la prochaine. Dessous, les **tâches** : une par ligne, « Tout lancer » les donne aux IA, 3 en
  même temps, chacune dans sa copie. Brique prend l'IA à qui il reste le plus d'abonnement, ou celle que tu choisis. À la
  fin, la tâche passe dans Fini, ou dans À relire si c'est à toi de décider.
- **Fichiers** : lire, chercher et modifier (Ctrl+S enregistre). « Demander à une IA » envoie ta question avec les lignes
  choisies.
- **IA prête d'avance** : quand tu ouvres un projet, ta dernière IA (Claude ou Codex) démarre toute seule. Ton premier
  message part tout de suite. Si tu ne lui dis rien, elle s'arrête quand tu changes de projet. Ça n'use pas l'abonnement.
  À éteindre dans « Comptes IA ».
- **Aperçu** : lance ton site ou ton app et le montre, en taille ordinateur, tablette ou téléphone. « Modifier en
  cliquant » : clique une chose de la page, écris « plus gros, en bleu », et l'IA sait de laquelle tu parles.
  « Montrer » : une photo de la page, tu entoures ce qui ne va pas, tu écris un mot, et l'IA reçoit la photo. Le crayon d'une
  image jointe à ta demande fait pareil. Si le site plante, un bouton donne l'erreur à une IA.
  Les IA s'en servent aussi : elles ouvrent ton site, cliquent, écrivent, changent la taille et lisent les erreurs, dans une
  fenêtre cachée à elles. Une app Electron se teste pareil. Un autre programme : elles voient sa fenêtre (sous Windows) et ce
  qu'il dit, sans cliquer.
- **Historique** : trois pages. Le nombre sur l'onglet, c'est le travail qui attend ton avis.
  - **Versions et tâches** : les versions du code, les tâches faites, les tokens et les copies du jour.
  - **À valider** : ce que chaque IA a fait dans sa copie, à voir, ajouter ou refuser, et le bouton des tests.
  - **GitHub** : mettre ton projet en ligne.
- **« … » à droite des onglets** : la mémoire, la carte, la pause, les équipes, « La main partout », le partage.
  - **Carte** : les fiches de la mémoire, les fichiers et leurs liens, avec chaque IA en couleur sur ce qu'elle touche. Un
    fichier touché par deux IA devient rouge. Molette pour zoomer, double clic pour ouvrir. « Dossier de la mémoire »
    s'ouvre aussi dans Obsidian (« Ouvrir un dossier comme coffre »).
- **Tokens** : ce qu'une commande affiche pour rien (tests réussis, barres de progression) est raccourci avant d'aller à Claude. Les
  erreurs et les fichiers restent entiers.
- **Skills** : une façon de faire, écrite une fois, que toutes tes IA ont dans tous tes projets. Écris-la, prends-la sur GitHub ou
  dans un dossier. Un skill qu'une seule IA avait se partage d'un clic. Brique en donne sept, que tes IA
  lisent au bon moment. En bas de la page, tes règles pour tous tes projets. Une IA déjà
  ouverte voit un nouveau skill après « Relancer ». Tu peux aussi dire à une IA « fais-en un skill ».
- **Outils** : branche un service une fois (Supabase, Notion, Figma…), et toutes tes IA s'en servent. « Brancher » ouvre la
  page du service dans ton navigateur : accepte, c'est tout. Brique garde la connexion, chiffrée sur ce PC : les IA ne la voient
  pas. Elles te demandent avant d'effacer, d'envoyer ou de payer. « Autre service » prend l'adresse ou la commande MCP que donne le
  service. Une IA déjà ouverte voit un nouveau service après « Relancer ». Pas pour un projet reçu de quelqu'un.
- **Comptes IA** : installer et connecter chaque IA, la dictée, la tablette, le journal. « Tester mes IA » essaie chaque
  IA et GitHub pour de vrai, et donne l'erreur exacte si l'une ne marche pas. « Se connecter » ouvre la page
  d'autorisation dans ton navigateur : accepte, et Brique le voit tout seul.
- **Rechercher** (Ctrl+K) : tape quelques lettres pour aller à un projet ou une page, ou une phrase dite dans une
  conversation avec Claude ou Codex, dans n'importe quel projet : un clic la rouvre.

## Travailler à plusieurs IA

- **Lancer une IA** : « Nouvelle conversation », à gauche. Tu peux en lancer plusieurs, de marques différentes. Le mieux :
  2 ou 3, chacune sur une partie différente du projet.
- **Éco, Normal, À fond** : le petit menu sous ta demande choisit la force de l'IA. Éco : économe, pour
  les petites demandes. Normal : le réglage conseillé. À fond : pour un problème difficile, bien plus cher. Il se
  change quand l'IA a fini (Gemini : seulement avant de lancer).
- **Ce qu'elle fait sans te demander** : le menu à côté, le même pour toutes les IA. « Demander » : un oui avant chaque
  changement. « Plan » : elle propose un plan sans rien changer, puis « Faire ce plan ». « Auto » (conseillé) : elle
  travaille seule et ne demande que pour le risqué (sortir du dossier, supprimer beaucoup, publier). « Bypass » : elle ne
  demande plus rien. Il se change même pendant qu'elle travaille (Gemini : seulement avant de lancer).
  La première fois, Codex te demande d'accepter son garde-fou : dis oui.
- **Valider un visuel** : pour un nouvel écran ou un nouveau style, l'IA te montre d'abord une maquette. Clique dedans, regarde-la
  en taille ordinateur ou téléphone : rien ne change dans ton projet. « Valider » : elle l'applique. « Refaire » : dis ce que
  tu veux, avec des images collées si tu veux. Fermée sans répondre, elle t'attend au-dessus de la barre du bas.
- **La main partout** (« … ») : tu ouvres à Claude et Codex tes autres dossiers (Bureau, Documents, Téléchargements…) et
  l'installation de programmes, sans question. Ils demandent encore pour supprimer hors du projet, publier ou changer le PC
  (Codex, si tu as accepté son garde-fou). Pas pour un projet reçu de quelqu'un, ni pour un autre disque. À
  relancer : les IA déjà ouvertes.
- **Équipe** : le chef peut demander des aides (4 au plus). Chacune a sa zone, puis rend un rapport au chef.
- **Le même dossier pour tes IA** : chaque IA que tu ouvres travaille dans ton projet, avec les autres. Celle qui veut
  changer un fichier qu'une autre vient de modifier est arrêtée une fois : elle le relit avant d'écrire.
- **Une copie pour les tâches et les aides** : lancées à plusieurs en même temps, elles travaillent chacune dans une copie
  du projet. Brique assemble leur travail, lance les tests, puis l'ajoute. Si les tests échouent ou si deux IA ont changé
  les mêmes lignes, l'IA corrige elle-même (2 essais), puis c'est toi qui décides dans « À valider ». La copie disparaît
  ensuite et sa conversation est rangée avec celles du projet, dans l'appli Claude aussi. Il faut Git.
- **Relu par une autre IA** (À valider) : le travail fait dans une copie est relu avant d'entrer dans le projet, par une IA
  qui n'a pas suivi la conversation : une autre marque si elle est prête, sinon la même dans une conversation neuve. Elle
  cherche les bugs, les tests affaiblis et le code en trop. Une seule fois, et seulement les changements.
- **Je valide chaque travail** (À valider) : chaque nouvelle IA, chef compris, démarre dans une copie à valider, même si les copies sont désactivées. Relance les IA déjà ouvertes directement dans le projet. Si la copie échoue, le lancement est bloqué.
- **Comparer deux IA** : écris ta demande, puis choisis « Comparer deux IA » dans le menu sous ta demande. Chacune la fait dans sa
  copie. Tu vois les réponses, les changements et les deux sites côte à côte, et tu gardes le meilleur en un clic : l'autre
  disparaît. Ça utilise l'abonnement des deux.
- **Plan commun** : chaque IA note dans le plan l'étape qu'elle prend : « en cours », puis « prête », puis cochée quand son
  travail est dans le projet. Une autre IA ne peut pas prendre la même étape, et Brique la prévient si elle touche aux
  mêmes fichiers. Si une IA s'arrête, son étape redevient libre. Ce que tu demandes hors du plan va dans « Demandes en
  plus ». Tu peux modifier le plan quand tu veux.
- **Entre elles** : les IA peuvent s'envoyer de courts messages et se demander un avis. Elles ne reçoivent d'ordres que de
  toi.
- **Mémoire commune** (« … » › Mémoire) : la même pour toutes les IA, en direct.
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
- **Arrêter une IA** : « Arrêter » pendant qu'elle travaille, la croix en haut pour fermer la conversation.

## Revenir en arrière

- **Revenir à un message** : passe la souris sur ta demande et clique la flèche. La conversation repart de là, et les
  fichiers aussi si tu le laisses coché (tout ce qui a changé depuis, par toi ou une autre IA). Ton message revient dans la
  zone d'écriture. L'ancienne conversation reste à gauche, les fichiers d'avant dans l'historique. Pour Claude et Codex.
- **Annuler le travail d'une IA** : « Annuler » sous sa réponse, ou « … » en haut, puis « Annuler son dernier travail ». Brique montre les
  fichiers qui changent et garde ce que les autres ont fait depuis. Au même endroit, « Remettre son travail ». Si les
  mêmes lignes ont changé depuis, Brique ne touche à rien et propose l'historique.
- **Versions du code** : Brique garde une version après chaque tâche, et toutes les 15 min quand tu modifies toi-même.
  « Revenir à cette version » ne supprime rien : la version d'avant reste dans la liste. Les clés (.env) et les
  dépendances ne changent pas.
- **Marquer comme publiée** : à cliquer quand tu mets une version en ligne. Tu pourras la corriger plus tard sans tes
  nouveautés, puis « Terminer le correctif » les remet.
- **Copies du jour** : un .zip par jour (7 derniers jours, puis une par semaine pendant 2 semaines).
- **Supprimer un projet ou une conversation** : bouton « … » du projet, poubelle de la conversation (à gauche). Tout part dans
  la Corbeille de Windows.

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
- **Longue conversation** : elle coûte plus cher à chaque demande. Pour un autre sujet, prends une nouvelle conversation.
  Claude peut aussi repartir à zéro tout seul : Comptes IA, « Réglages avancés » (éteint par défaut).

## Le reste

- **Dictée** : F8 pour parler au lieu d'écrire. Avec Whisper (Comptes IA), tout reste sur le PC.
- **Fichiers joints** : colle ou dépose une image ou un document dans la barre du bas.
- **GitHub** (Comptes IA, ou Historique) : « Se connecter à GitHub » copie un code et ouvre la page de GitHub : colle-le et
  accepte. Rien à installer. « Dépôt GitHub », sur l'accueil, copie un de tes dépôts sur ce PC : l'IA sait qu'elle travaille
  sur GitHub et envoie chaque travail fini. Cette case (« Travailler sur GitHub ») se change dans l'onglet GitHub du projet.
  La première fois qu'une IA veut écrire sur GitHub, elle te demande. Un seul oui, valable tout le temps et pour toutes tes
  IA (une fois par dépôt public). Brique te demande encore pour rendre public, donner un accès, supprimer ou effacer un
  historique. Tu peux tout retirer dans Comptes IA. Supprimer un dépôt et changer tes clés se fait seulement sur github.com.
  « Envoyer sur GitHub » crée un dépôt privé la première fois, puis envoie ce qui a changé. « Rendre public » laisse tout le monde lire ton
  code. Un fichier qui ressemble à une clé reste sur le PC.
- **Mettre en ligne** (Aperçu) : ton site a une adresse que tout le monde peut ouvrir, gratuitement, avec GitHub Pages.
  Brique construit le site s'il le faut et n'envoie que lui, dans un dépôt public à part. « Mettre à jour » le renvoie, la
  croix le retire. Pour un site seulement : une app avec un serveur ou une base de données ne marche pas là.
- **Partager** : « … » à droite des onglets fait un .zip sans clé ni compte. « Ouvrir un projet partagé » est sur l'accueil.
  Tant que tu ne l'as pas regardé, les IA demandent avant d'agir.
- **Tablette** : Comptes IA, « Accès depuis la tablette ». Le PC reste allumé, il faut Tailscale sur les deux appareils.
- **Ça marche pas ?** : Comptes IA, « Vérifier et réparer ». Sinon « Copier le journal » pour demander de l'aide : les
  clés n'y sont pas. Un écran qui plante se recharge tout seul : tes IA continuent.
