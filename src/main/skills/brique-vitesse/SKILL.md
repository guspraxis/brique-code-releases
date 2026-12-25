---
name: brique-vitesse
description: À lire quand une page, une appli ou un programme est lent, saccade ou prend trop de mémoire, pour mesurer avant de corriger.
---

# Rendre rapide

Règle : pas de correction sans une mesure avant et la même après. On se trompe presque toujours en devinant.

1. **Mesure** le cas dont la personne se plaint, trois fois, avec assez de données. Note le chiffre.
2. **Trouve où part le temps** : `console.time` ou le profileur, l'onglet réseau, le plan de la requête (`EXPLAIN`). Une seule
   partie prend souvent la moitié du temps : occupe-toi d'elle, pas des autres.
3. **Corrige dans cet ordre** : ne pas faire le travail, le faire une fois, en faire moins, puis seulement le faire plus vite.
4. **Mesure encore.** Moins de 10 % gagnés ? Enlève ta correction, elle complique pour rien.

Les coupables habituels :
- **Page** : images trop lourdes ou sans taille, une grosse bibliothèque pour une petite chose, tout redessiné à chaque frappe.
- **Serveur** : une requête par ligne d'une liste, un index qui manque, des attentes l'une après l'autre au lieu d'ensemble.
- **Programme** : une boucle dans une boucle sur une grande liste, un gros fichier lu en entier, des écouteurs jamais retirés.

À la fin, donne les deux chiffres, et ce que ça change pour la personne.
