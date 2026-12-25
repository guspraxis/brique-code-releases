---
name: brique-ranger
description: À lire avant de nettoyer, simplifier ou réorganiser du code qui marche, pour le rendre plus court et plus clair sans rien changer pour la personne.
---

# Ranger du code

Règle : après, l'appli fait exactement la même chose. Un bug trouvé en route se signale, il se corrige à part.

1. **Un filet d'abord.** Lance les tests. Rien ne couvre la partie ? Écris un test de ce qu'elle fait aujourd'hui.
2. **Choisis ce qui gêne vraiment** : les fichiers qu'on modifie souvent, pas ceux qui dorment.
3. **Dans cet ordre** : enlève ce qui ne sert plus, réunis ce qui est écrit deux fois, donne de vrais noms, puis
   seulement découpe. Un fichier qu'on comprend sans en ouvrir cinq autres est bien découpé.
4. **Un changement à la fois**, tests entre chaque. Rouge : reviens en arrière, ne répare pas par-dessus.
5. **Avant d'effacer**, cherche le nom partout : textes, réglages, scripts, appels faits par un nom construit.

Pièges : ajouter une couche « au cas où », changer le style de tout le projet, réunir deux codes qui se ressemblent mais
changeront pour des raisons différentes.

À la fin : ce qui a disparu, combien de lignes en moins, et ce que tu as laissé exprès.
