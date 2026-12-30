# Refonte de l'interface — version 1.10.0

Cette version applique la refonte « simplification frontend » (dossier Drive
`secretariat simplification frontend`) à l'application : **même backend, mêmes
données, interface allégée**.

## Ce qui change

| Avant | Après |
|---|---|
| Barre latérale avec 4 groupes et 10 entrées | Côté clair de 232 px, 6 entrées, bouton **+ خطاب جديد** en haut |
| Barre supérieure chargée (imprimer, thème, déconnexion, badge, société) | Titre + société active + menu **⋯** (imprimer · thème · déconnexion · mise à jour) |
| — | **Sous-onglets** (`#subnav`) sous la barre supérieure pour chaque section |
| Accueil : 4 grosses cartes d'indicateurs + tableaux | Accueil : recherche, raccourcis de rédaction, « يحتاج إلى انتباهك », « آخر الخطابات » |
| Archive : tableau de 7 colonnes + barre d'outils | Recherche + « تصفية » repliable + liste de lignes, actions dans un menu **⋯** |
| Rédaction : 8 boutons d'action | 2 actions visibles (archiver, imprimer/PDF) + « المزيد ▾ », champs rares dans « خيارات إضافية » |
| Catalogue : toutes les colonnes | Colonnes techniques masquées, bascule « عرض كل الأعمدة » |
| Réglages : toutes les cartes ouvertes | Cartes repliables (`.fold`) qui mémorisent leur état pendant la session |
| Suivi fournisseurs : tableau horizontal de 10 colonnes | Une carte repliable par dossier |
| Crédits : 7 cartes d'indicateurs + encart de rappel | Une ligne de compteurs + « الإجماليات والقواعد » repliable |

Les couleurs sont plus calmes (fond `#f7f8fa`, bordures fines, aucune ombre),
et le thème sombre reste disponible.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/redesign.css` | **Nouveau.** Toutes les règles de la refonte, chargées après `style.css` (aucune règle de `style.css` supprimée). |
| `src/ux.js` | **Nouveau.** Navigation par sections, sous-onglets, barre de rédaction réduite, réglages repliables, bascule des colonnes, regroupement des boutons secondaires, fermeture des menus. **Aucune logique métier** : les éléments sont déplacés/repliés, leurs gestionnaires restent attachés. |
| `src/index.html` | Barre latérale et barre supérieure simplifiées, `<nav id="subnav">`, inclusion de `redesign` et `ux`. |
| `src/app.js` | Nouvel accueil, archive en lignes, suivi fournisseurs en cartes. |
| `src/credits.js` | En-tête de la zone crédits remplacé par des compteurs + aide repliable. |
| `build.py` | Assemble désormais `redesign.css` (avant les scripts) et `ux.js` (après `app.js`). |
| `tests/redesign.test.js` | **Nouveau.** Vérifie le câblage de la refonte et l'absence de placeholders dans les fichiers construits. |
| `tests/theme.test.js` | Adapté : la navigation n'utilise plus de titres de groupes (`nav-caption`). |

`style.css`, `assets.js`, `templates.js`, `articles.js`, `group.js`,
`document-import.js` et `cairo_embedded.css` sont **inchangés**.

## Reconstruire

```bash
python3 build.py          # régénère index.html et secretariat.html
for t in tests/*.js; do node "$t"; done
PYTHONPATH=. python3 -m unittest discover -s tests -p "test_*.py"
python3 server.py         # http://localhost:8080/
```

## Vérifications effectuées

- Rendu réel chargé dans un DOM simulé (jsdom) sur une base de démonstration :
  accueil (7 raccourcis, alertes), archive (3 lignes + menus ⋯), crédits
  (compteurs + 1 alerte), catalogue (4 articles, bascule colonnes), suivi
  fournisseurs (2 cartes), tableaux de suivi (menu « طباعة وتصدير » avec les
  5 actions), réglages (4 sections repliables) — **aucune erreur JavaScript**.
- Barre de rédaction : 2 actions directes (`archive`, `pdf`) + menu « المزيد »
  (édition du modèle, import de document, Word, brouillon, réinitialiser),
  « خيارات إضافية » replié, formulaire complet conservé.
- Recherche depuis l'accueil : redirige vers l'archive avec le filtre appliqué.
- Menus : fermeture au clic extérieur et avec Échap.
- Suites de tests existantes : toutes vertes (14 tests JS + 9 tests Python).
