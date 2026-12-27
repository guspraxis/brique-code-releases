# Aide de Brique Code

Le mode d'emploi de l'app, pour répondre à la personne.

## Les écrans

- **Bien démarrer** : au premier lancement, 5 étapes : ton PC, ton IA, GitHub et la dictée (facultatifs), prêt. On le revoit avec « Vérifier
  mon installation » sur l'accueil.
- **Projets** (l'accueil) : écris ta demande et envoie. Au-dessus, choisis où l'IA travaille : « Nouveau dossier » (créé à ton premier
  message, pas avant), « Dossier du PC » ou « Dépôt GitHub ». L'IA sait toujours où elle est.
  Sous le texte, choisis l'IA qui le fait. Un projet s'ouvre avec ce premier agent.
- **Dossier du PC** : pour un projet que tu as déjà. Brique trouve tout seul les projets de code de ton PC, le dernier
  utilisé en premier : tape un bout du nom, ou « Parcourir ». Tu peux aussi déposer un dossier sur l'accueil. Il reste à sa place, et Brique ne change aucun de tes
  fichiers : il ajoute les siens (.brique, brique.json, le plan, la mémoire), cachés de ton Git. Il trouve tout seul la
  commande des tests. « Retirer de Brique » l'enlève de la liste ; coche la case pour mettre aussi le dossier à la Corbeille.
- **Mes projets**, dessous : une fiche par projet, avec ses agents ouverts, où en sont ses tâches et un bouton vers son
  cerveau. Celui qui attend ta réponse passe devant. Un clic ouvre la page du projet, « Nouvel agent » aussi, prêt à écrire.
  « … » l'épingle en haut, le renomme, change sa couleur, ouvre son dossier ou le supprime. « Ranger » le sort des listes sans
  rien effacer : il est dans « Rangés ».
- **En direct** : les conversations de tous tes projets, côte à côte. Tu lis et tu réponds sans changer de page.
- **À gauche** : « Nouvel agent » (Ctrl+N), la recherche, « Projets » et « En direct », avec dessous les agents des autres
  projets qui t'attendent, travaillent ou ont fini. Puis tes projets récents : un clic sur l'un ouvre sa page, et ses conversations
  sont dessous. Une conversation fermée reste dans la liste : un clic la rouvre en entier. Passe la souris dessus : la poubelle la supprime.
  En bas, « Connexions », « Skills », « Réglages » et « Aide ». Un point jaune sur « Connexions » : quelque chose t'y attend.
- **En haut** : le nom du projet (un clic ramène à sa page) et ses onglets. Le bouton cerveau (Ctrl+B) garde le cerveau à côté de
  ton travail. « Essayer » démarre le site ou l'app.
- **Projet** : la page du projet. Écris ce que l'agent doit faire, « Lancer » : il part et la zone se vide pour le suivant.
  Une conversation, c'est un agent. Un agent peut lancer ses propres sous-agents, montrés sous lui. Chaque agent a sa carte : ce
  qu'il fait en ce moment, sa dernière capture ; un clic ouvre sa conversation, la croix la ferme. À droite : les tâches à faire,
  où en est GitHub, et les dernières conversations. Sous le nom, ce qu'est le projet : chaque IA le lit en premier.
  « Dans sa copie » (proposé quand un agent est déjà là) évite que deux agents touchent les mêmes fichiers.
- **La barre des agents**, dans « Agents » : ceux qui sont ouverts et ce qu'ils font, un clic va à l'un. « Nouvel agent » en ouvre
  un autre tout de suite. Dans « … » : écrire à tous, ou « Comparer » (deux IA font la même demande, chacune dans sa copie, tu
  gardes la meilleure). À droite, trois affichages : tous côte à côte, un seul, ou les vrais terminaux.
- **Tout en bas** : ce que font tes IA, où en est Autopilot, ce qui attend ton avis, le dossier du projet (un clic l'ouvre),
  GitHub, ce qu'il reste de chaque abonnement, et « Activité » : ce qui s'est passé depuis l'ouverture. Chaque élément se clique.
- **Agents** : les conversations côte à côte. Dans chacune : ta demande, chaque chose que fait l'IA (clique une ligne pour le détail), sa réponse, puis les fichiers
  modifiés, avec « Voir les changements », « Corriger » et « Annuler ». Sa réponse s'affiche pendant qu'elle l'écrit. Si elle
  te pose une question, les boutons sont là, et tu peux dire non avec un mot : elle le lit.
  « Arrêter » l'interrompt. Pour Claude, Codex, Antigravity et OpenCode ; Gemini montre son terminal.
  Chaque colonne a sa zone d'écriture, son modèle et ses droits. Les flèches en haut d'une colonne la mettent seule, en grand.
  Quand l'IA essaie ton site ou regarde une image, la capture est dans la conversation. Un clic l'agrandit.
  Sous la réponse, clique la durée pour voir où le temps est passé. Dans « … » : « Faire relire par une autre IA »
  cherche les erreurs du dernier travail, sans rien changer.
- **Demandes enregistrées** (l'éclair sous ta demande) : tes demandes habituelles, dans tous tes projets. Un clic en envoie
  une. « Enregistrer ce que j'ai écrit » ajoute la tienne.
- **Tâches** : trois colonnes, À faire, En cours et Fini. « + Tâche » en ajoute (une par ligne), « Demander des idées à l'IA » les
  fait écrire. « Lancer un agent » sur une tâche : il la prend, elle passe dans En cours, puis dans Fini quand il a terminé.
  « … » sur une tâche la modifie, la monte ou l'enlève ; elle peut dire quand elle est finie et ce qu'elle attend.
  Le « … » en haut montre le texte (memoire-ia/plan.md). Sous ta demande, le bouton Plan demande à l'IA d'en faire des tâches.
- **Tout faire avec Autopilot** (sur le PC, dans Tâches) : des IA font les étapes libres dans l'ordre, chacune dans sa copie, 3 en
  même temps au plus, et les cochent quand leur travail est dans le projet. Brique prend l'IA à qui il reste le plus
  d'abonnement, ou celle que l'étape demande. « T'attend » : Autopilot a besoin de toi, et son temps s'arrête. Si l'étape
  dit « Fini quand », le travail n'entre dans le projet que si l'IA le confirme. Une commande seule entre accents graves est
  lancée par Brique lui-même. Après un arrêt, « Reprendre » continue l'étape là où elle en était. Brique prévient quand il
  t'attend ou a fini, et garde le PC éveillé pendant ce temps.
- **Fichiers** : lire, chercher et modifier (Ctrl+S enregistre). « Demander à une IA » envoie ta question avec les lignes
  choisies.
- **IA prête d'avance** : quand tu ouvres un projet, ta dernière IA (Claude ou Codex) démarre toute seule. Ton premier
  message part tout de suite. Si tu ne lui dis rien, elle s'arrête quand tu changes de projet. Ça n'use pas l'abonnement.
  À éteindre dans « Réglages ».
- **Aperçu** : lance ton site ou ton app et le montre, en taille ordinateur, tablette ou téléphone. « Studio ·
  Modifier en cliquant » : clique une chose de la page, essaie une couleur ou une taille, ou écris « plus gros, en bleu »,
  et l'IA sait de laquelle tu parles.
  « Montrer » : une photo de la page, tu entoures ce qui ne va pas, tu écris un mot, et l'IA reçoit la photo. Le crayon d'une
  image jointe à ta demande fait pareil. Si le site plante, un bouton donne l'erreur à une IA.
  Les IA s'en servent aussi : elles ouvrent ton site, cliquent, écrivent, changent la taille et lisent les erreurs, dans une
  fenêtre cachée à elles. Une app Electron se teste pareil. Un autre programme : elles voient sa fenêtre (sous Windows) et ce
  qu'il dit, sans cliquer.
- **Internet** : les IA cherchent sur Internet, ouvrent des pages, cliquent et écrivent, dans une fenêtre cachée. Elles lisent
  surtout du texte, court, pour peu de tokens. Clique la ligne « A regardé sur Internet » pour voir ce qu'elles ont lu.
  Aucun de tes comptes n'y est connecté : une page qui demande de se connecter, c'est à toi de l'ouvrir. Certains sites
  refusent les robots. Un projet reçu d'une autre personne attend « J'ai regardé ce projet ».
- **Historique** : trois pages. Le nombre sur l'onglet, c'est le travail qui attend ton avis.
  - **Versions et demandes** : les versions du code, les demandes faites, les tokens et les copies du jour. « Résultats
    par IA » compare tes IA et leurs modèles, « Comparaisons » garde les demandes données à deux IA.
  - **À valider** : ce que chaque IA a fait dans sa copie, à voir, ajouter ou refuser, et le bouton des tests.
  - **GitHub** : mettre ton projet en ligne.
- **« … » à droite des onglets** : la pause, les équipes, « La main partout », le partage.
- **Cerveau** (sur le PC) : tout ce que Brique sait du projet.
  - **Vue d'ensemble** : les fichiers, les fiches et les demandes, avec leurs liens et ce que les IA touchent en ce moment.
    Il est fait de points, en trois dimensions : glisse pour le tourner, clic droit pour le déplacer, molette pour zoomer jusqu'à entrer dedans,
    la touche Début ou les boutons en bas pour revenir. Les traits de lumière
    suivent les vrais liens entre les fichiers. En orange vif, avec un nom et des ondes : un agent y travaille. En orange doux : modifié
    depuis 24 heures. À droite, les parties du projet.
    Clique un point, ou cherche-le : tu vois à quoi il est relié, et « Demander à un agent » l'écrit dans ta demande.
  - **Carte** : les parties du projet et qui a besoin de qui, avec les IA qui y travaillent. Clique sur une partie pour voir
    ses fichiers et sa fiche. En rouge : deux IA sur le même fichier. « Fichiers » montre tout le détail : molette pour zoomer, double clic pour ouvrir. « Dossier de la mémoire »
    s'ouvre aussi dans Obsidian (« Ouvrir un dossier comme coffre »).
  - **Règles et fiches** : tes règles, ce que les IA ont appris et ce qui a été fait.
  - **Contrôle** : lancer les tests, ce qui est à revoir dans la mémoire, ce que les IA reçoivent au départ, et un résumé à
    passer à une nouvelle conversation.
- **Tokens** : ce qu'une commande affiche pour rien (tests réussis, barres de progression) est raccourci avant d'aller à Claude. Les
  erreurs et les fichiers restent entiers.
- **Skills** : une façon de faire, écrite une fois, que toutes tes IA ont dans tous tes projets. Écris-la, prends-la sur GitHub ou
  dans un dossier. Un skill qu'une seule IA avait se partage d'un clic. Brique en donne huit, que tes IA
  lisent au bon moment. En bas de la page, tes règles pour tous tes projets. Une IA déjà
  ouverte voit un nouveau skill après « Relancer ». Tu peux aussi dire à une IA « fais-en un skill ».
- **Connexions** : tout ce qui se branche, sur une page.
  - **IA** : « Connecter » installe ce qu'il faut et ouvre la page de ton compte : accepte, et Brique le voit tout seul. Le reste
    (changer de compte, clé API) est dans « … ».
  - **GitHub** : ton compte, une fois pour toutes.
  - **Services** : branche un service une fois (Supabase, Notion, Figma, ElevenLabs, Higgsfield, Obsidian…), et toutes tes
    IA s'en servent. Elles te demandent avant d'effacer ou d'envoyer. Un service payé avec tes crédits demande un seul oui.
    « Autre service » prend l'adresse ou la commande MCP que donne le service. Pas pour un projet reçu de quelqu'un.
  - **Clés** : les clés API de tes projets (ElevenLabs, OpenAI, Stripe…). Tu en colles une, ou l'IA te la demande dans une
    fenêtre quand un projet en a besoin, avec le lien pour la créer. Elle est chiffrée sur ce PC. Brique la donne au projet quand
    il le lance (« Lancer », Aperçu) : l'IA ne voit que son nom, et si la clé s'affiche quelque part, Brique la cache.
    Une clé collée dans la conversation, ou déjà dans un fichier .env : Brique propose de la ranger. Une clé écrite dans le code :
    rien ne part sur GitHub. Pour un site en ligne ailleurs, « … » › « Copier » la donne à ton hébergeur.
- **Réglages** : les mises à jour, la tablette, le journal, « Ça marche pas ? », ce que Brique fait tout seul.
  « Tester mes IA » essaie chaque IA et GitHub pour de vrai, et donne l'erreur exacte. « Avec ou sans Brique » (réglages
  avancés) donne cinq mêmes demandes à une IA dans Brique et toute seule, puis compare (ça prend une part de ton abonnement).
- **Rechercher** (Ctrl+K) : un projet, une page, un fichier ou un mot dans le projet ouvert, un dossier du PC, ou une phrase dite
  dans une conversation avec Claude ou Codex, dans n'importe quel projet : un clic l'ouvre.

## Travailler à plusieurs IA

- **Lancer un agent** : sur la page du projet, écris et « Lancer ». Recommence pour un autre, de n'importe quelle marque. Le mieux :
  2 ou 3, chacun sur une partie différente du projet.
- **Le modèle et l'effort** : le bouton sous ta demande (« Opus · Élevé »). La liste est celle de ton compte. « Comme dans ton
  compte » garde ton réglage à toi. Un effort plus haut réfléchit plus longtemps et use plus de ton abonnement. Ton choix
  reste pour les conversations suivantes de cette IA. Il se change en pleine conversation, quand l'IA a fini (Codex et
  Antigravity : à tout moment, pour la demande suivante ; Gemini : à la conversation suivante).
- **Orchestrateur** : dans le même menu, à côté de « Un modèle ». L'IA choisie dans la barre devient le chef : elle découpe ta
  demande, donne chaque tâche à une aide, relit et te répond. Le modèle dépend de la taille de la tâche (petite, moyenne,
  grosse, énorme) et des IA que tu as connectées : seulement Claude, seulement Antigravity, ou les deux avec Codex. Une IA
  proche de sa limite passe après les autres. Tu peux fixer un modèle pour chaque taille. Les aides se voient au-dessus de
  la barre et sous leur chef, à gauche : un clic pour lire leur travail. Elles se ferment quand tout est fini. Pour une
  petite demande, un seul modèle coûte moins cher.
- **Testé ou pas** : sous une réponse qui a changé du code, Brique dit ce qui a vraiment été lancé : « Testé : 12 tests
  réussis », « Vu dans l'aperçu », ou « Rien n'a été testé » avec un bouton « Faire tester ».
- **Ce qu'elle fait sans te demander** : le menu à côté, le même pour toutes les IA. « Demander » : un oui avant chaque
  changement. « Plan » : elle propose un plan sans rien changer, puis « Faire ce plan ». « Auto » (conseillé) : elle
  travaille seule et ne demande que pour le risqué (sortir du dossier, lire tes clés, supprimer beaucoup, publier). « Bypass » : elle ne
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
  ensuite et sa conversation est rangée avec celles du projet, dans l'appli Claude aussi (celle d'une aide ne reste pas
  dans la liste : son chef a son rapport). Il faut Git.
- **Relu par une autre IA** (À valider) : le travail fait dans une copie est relu avant d'entrer dans le projet, par une IA
  qui n'a pas suivi la conversation : une autre marque si elle est prête, sinon la même dans une conversation neuve. Elle
  cherche les bugs, les tests affaiblis et le code en trop. Une seule fois, et seulement les changements.
- **Je valide chaque travail** (À valider) : chaque nouvelle IA, chef compris, démarre dans une copie à valider, même si les copies sont désactivées. Relance les IA déjà ouvertes directement dans le projet. Si la copie échoue, le lancement est bloqué.
- **Comparer deux IA** : ajoute une deuxième IA au-dessus de ta demande et choisis « Comparer » (ou « Comparer deux IA » dans le menu dessous). Chacune la fait dans sa
  copie. Tu vois les réponses, les changements et les deux sites côte à côte, et tu gardes le meilleur en un clic : l'autre
  disparaît. Ça utilise l'abonnement des deux.
- **Plan commun** : chaque IA note dans le plan l'étape qu'elle prend : « en cours », puis « prête », puis cochée quand son
  travail est dans le projet. Une autre IA ne peut pas prendre la même étape, et Brique la prévient si elle touche aux
  mêmes fichiers. Si une IA s'arrête, son étape redevient libre. Ce que tu demandes hors du plan va dans « Demandes en
  plus ». Tu peux modifier le plan quand tu veux.
- **Entre elles** : les IA peuvent s'envoyer de courts messages et se demander un avis. Elles ne reçoivent d'ordres que de
  toi.
- **Mémoire commune** (onglet Cerveau) : la même pour toutes les IA, en direct.
  - **Tes règles** : ce que tes IA doivent toujours faire, ou jamais. Écris-les là, ou dis-le à une IA : elle la note.
    Si tu dis « toujours », « jamais » ou « arrête de… », Brique te propose d'en faire une règle. Rien n'est gardé sans toi.
  - **Fiches** : ce que les IA savent de chaque partie, les choix et les pièges. Tu peux les corriger. Brique signale
    celles à revoir (fichier disparu, fiche dépassée ou en double), et une IA les corrige si tu le demandes.
  - **Déjà fait** : Brique note tout seul chaque demande finie, son résultat et les fichiers changés.
  - À chaque demande, Brique rappelle à l'IA les 2 ou 3 notes qui parlent du sujet, une seule fois : ça use peu de
    tokens. Une demande tapée directement dans le terminal de Codex, Antigravity, Gemini ou OpenCode n'a pas ce rappel.
  - Les fiches sont dans le dossier `memoire-ia`, qui s'ouvre aussi dans Obsidian.
- **Limite d'abonnement** : quand une IA l'atteint, elle se met en pause et reprend toute seule à la remise à zéro
  (laisse Brique ouvert). « Passer à… » donne la suite tout de suite à une autre IA, avec un court résumé. Pour que ce
  soit automatique : Réglages, « Passer la suite à une autre IA ». Les jauges de Claude et Codex sont au même endroit.
- **Si une IA s'arrête** : Codex, Antigravity et OpenCode sont relancés tout seuls, dans leur conversation. Si Claude n'a
  pas reçu ta demande, Brique te le dit et propose de la renvoyer.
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

- **IA sur ton PC** (Connexions › IA) : sans abonnement ni limite, avec OpenCode et Ollama (ou LM Studio). Brique propose des
  modèles, les télécharge et les règle. C'est moins fort que Claude ou Codex : bien pour les petites tâches, ou pour
  prendre la suite quand un abonnement est à sa limite.
- **Tokens d'une IA** : le petit nombre en haut de son terminal, mis à jour à la fin de chaque demande. Passe la souris
  dessus pour le détail. Rien ne s'affiche pour Antigravity, Gemini et OpenCode, qui ne le donnent pas.
- **Abonnement** : Brique utilise l'abonnement de chaque IA, payé chez son éditeur. Les prix affichés montrent ce que le
  même travail coûterait à l'usage : ils ne sont pas facturés.
- **Clé API Claude** : Claude Code peut aussi marcher avec une clé Anthropic, payée à l'usage. Une limite par jour bloque alors
  les nouvelles demandes.
- **Longue conversation** : elle coûte plus cher à chaque demande. Pour un autre sujet, prends une nouvelle conversation.
  Claude peut aussi repartir à zéro tout seul : Réglages, « Réglages avancés » (éteint par défaut).

## Ce que les IA peuvent toucher

Les IA sont des programmes sur ton PC, lancés avec ta session Windows. Brique leur donne comme règle de rester dans le dossier du
projet : en « Auto », elles demandent pour en sortir. « La main partout » ouvre plus, « Bypass » ne demande rien. Ce sont des
règles, pas un coffre fermé : garde « Auto », et « Demander » pour un projet que tu ne connais pas.

## Le reste

- **Dictée** : F8 pour parler au lieu d'écrire. Avec Whisper, tout reste sur le PC.
- **Fichiers joints** : colle ou dépose une image ou un document dans la barre du bas.
- **GitHub** (Connexions, ou Historique) : « Se connecter à GitHub » copie un code et ouvre la page de GitHub : colle-le et
  accepte. Rien à installer. « Dépôt GitHub », sur l'accueil, copie un de tes dépôts sur ce PC : l'IA sait qu'elle travaille
  sur GitHub et envoie chaque travail fini. Cette case (« Travailler sur GitHub ») se change dans l'onglet GitHub du projet.
  La première fois qu'une IA veut écrire sur GitHub, elle te demande. Un seul oui, valable tout le temps et pour toutes tes
  IA (une fois par dépôt public). Brique te demande encore pour rendre public, donner un accès, supprimer ou effacer un
  historique. Tu peux tout retirer dans Connexions. Supprimer un dépôt et changer tes clés se fait seulement sur github.com.
  « Envoyer sur GitHub » crée un dépôt privé la première fois, puis envoie ce qui a changé. « Rendre public » laisse tout le monde lire ton
  code. Un fichier qui ressemble à une clé reste sur le PC.
- **Mettre en ligne** (Aperçu) : ton site a une adresse que tout le monde peut ouvrir, gratuitement, avec GitHub Pages.
  Brique construit le site s'il le faut et n'envoie que lui, dans un dépôt public à part. « Mettre à jour » le renvoie, la
  croix le retire. Pour un site seulement : une app avec un serveur ou une base de données ne marche pas là.
- **Partager** : « … » à droite des onglets fait un .zip sans clé ni compte. « Ouvrir un projet partagé » est sur l'accueil.
  Tant que tu ne l'as pas regardé, les IA demandent avant d'agir.
- **Tablette** : Réglages, « Accès depuis la tablette ». Le PC reste allumé, il faut Tailscale sur les deux appareils.
- **Ça marche pas ?** : Réglages, « Vérifier et réparer ». Sinon « Copier le journal » pour demander de l'aide : les
  clés n'y sont pas. Un écran qui plante se recharge tout seul : tes IA continuent.
