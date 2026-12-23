---
name: brique-deboguer
description: À lire avant de corriger un bug, un test qui échoue ou un comportement bizarre, pour trouver la vraie cause d'abord.
---

# Déboguer

Règle : pas de correction tant que tu ne peux pas dire « ça casse parce que… », preuve à l'appui.

1. **Reproduis.** Lance le plus petit cas qui montre le problème (un test, ou `node -e`). Lis l'erreur en entier.
2. **Remonte.** Pars de la valeur fausse et suis-la jusqu'à l'endroit où elle devient fausse. C'est là qu'on corrige,
   pas là où ça se voit.
3. **Vérifie ton idée** avec une seule petite expérience. Fausse ? Reviens à 2, n'empile pas les essais.
4. **Cherche les jumeaux.** Qui d'autre utilise le code fautif ? La même erreur est-elle recopiée ailleurs ?
   Corrige à la source, une seule fois.
5. **Garde un test** qui échouait avant et passe après, puis lance tous les tests.

Pièges : cacher l'erreur (`try` vide, valeur par défaut), changer le test pour qu'il passe, ajouter une attente au hasard.

Trois corrections ratées : arrête-toi, dis ce que tu sais et ce que tu ne comprends pas.
