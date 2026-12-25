---
name: brique-interface
description: À lire avant de créer ou de changer une page, un écran ou un composant visible, pour une interface belle, claire et qui marche sur téléphone.
---

# Belle interface

**Montre d'abord** un nouvel écran, une refonte ou un changement de style, sans toucher au projet : outil `presenter` de
`Brique`, `elements: [{ titre, html }]`. Le `html` est une page entière qui contient tout (style et script dedans, images en
`data:`, rien du web) : boutons, menus et onglets réagissent, avec les vrais textes. « Valider » : applique-la telle quelle.
« Refaire » : lis ce que la personne dit et ses images, corrige, montre à nouveau. Plusieurs idées : 2 ou 3 éléments et
`choisir`. Une retouche précise (« ce bouton en bleu ») se fait directement.

**Avant de coder**, décide en trois lignes : pour qui, l'action principale, une idée visuelle tirée du sujet
(ses matières, ses couleurs, ses objets). Un projet qui a déjà un style : suis-le.

- **Couleurs** : 1 fond, 1 texte, 1 accent, leurs nuances, en variables CSS. L'accent sert à l'action principale.
  Évite le dégradé violet, le crème + orange brûlé et les cartes toutes pareilles : ça fait « page générée ».
- **Texte** : une police de caractère pour les titres, une lisible pour le reste. 16 px au moins, lignes de 70
  signes au plus. De vrais mots du sujet, jamais de lorem ipsum, ni d'avis ou de chiffres inventés comme vrais.
- **Mise en page** : un élément fort, le reste discret. Espaces réguliers (4, 8, 16, 24, 48…). Varie les sections, sers-toi de la largeur.
- **États** : survol, clavier (`:focus-visible`), chargement, vide, erreur avec quoi faire.
- **Mouvement** : une seule animation utile, coupée avec `prefers-reduced-motion`.

**Toujours** : `lang`, `meta viewport`, vrai `<button>`/`<a>`/`<label>`, `alt`, contraste 4,5:1, boutons de 44 px au
moins, rien qui dépasse à 360 px de large.

Reste dans la demande : pas de serveur ni d'outil en plus. Dis ce qui n'est pas branché (l'envoi d'un formulaire).

**À la fin**, regarde-la avec l'outil `apercu` (tailles telephone et ordinateur) et enlève un élément qui ne sert à rien.
