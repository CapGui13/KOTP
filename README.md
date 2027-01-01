# KOTP — King Of The Provence

Classement de bridge du Comité de Provence — saison 2026/2027, **premières séries FFB (IV), honoraires inclus, sans seuil de PP**.

- Le site public utilise `index.html` (GitHub Pages).
- Les **PP gagnés** sont vérifiés à la demande via GitHub Actions. La programmation automatique est volontairement désactivée.
- Le même contrôle peut être lancé à tout moment depuis **Actions → MAJ PP KOTP → Run workflow → Run workflow**.
- Le classement, les tris et les couleurs restent accessibles aux visiteurs, **sans compte FFB**.
- Les PP Base restent inchangés ; les abattements sont recalculés selon le barème IV (25 % à 35 %). Si la FFB change de saison ou si une requête échoue définitivement, **le site n'est pas modifié**.

## Configuration (une fois)

1. Ouvrir **Settings → Secrets and variables → Actions → New repository secret** sur ce dépôt. Créer les trois secrets :
   - `FFB_EMAIL` : adresse e-mail de connexion FFB (pas uniquement un numéro de licence).
   - `FFB_PASSWORD` : mot de passe de connexion FFB.
   - `FFB_FIREBASE_API_KEY` : clé de configuration Firebase utilisée par la FFB (à recopier depuis ton ancien HTML KOTP local, valeur de `FIREBASE_API_KEY`, sans la publier dans le dépôt).
   Ne jamais écrire ces valeurs dans un fichier, un commit, une issue ou un chat.
2. Dans **Settings → Pages**, choisir **Deploy from a branch**, branche `main`, dossier `/ (root)`, puis **Save**.
3. Dans **Settings → Actions → General → Workflow permissions**, s'assurer que GitHub Actions est autorisé à écrire dans le dépôt (le workflow demande `contents: write`).
4. Déclencher **Actions → MAJ PP KOTP → Run workflow** une première fois pour vérifier la connexion et les classements de la base. Si la FFB impose un code de validation supplémentaire, le mode automatique devra être adapté.

Page publique, une fois Pages activé : **https://capgui13.github.io/KOTP/**.


## Contenu

- `.github/workflows/update-pp.yml` : bouton de lancement manuel + publication après validation.
- `scripts/update-pp.mjs` : authentification Firebase/FFB, lecture des classements et calcul atomique des PP.
- `tests/update-pp.test.mjs` : tests sans accès réseau ni identifiants.
- `index.html` : interface publique avec données intégrées et classements.

Le programme consulte les mêmes API que la version KOTP d'origine via le relais FFB existant. Le HTML public est en lecture seule : aucun formulaire de connexion, mot de passe, jeton de session ni clé Firebase ne figure dans son code.

**Alerte GitHub historique :** la clé Firebase figurait dans un ancien commit public. La suppression du HTML actuel ne supprime pas l'historique Git. Les clés API Firebase web sont souvent publiques par conception mais doivent être restreintes côté propriétaire du projet ; les réglages de la clé FFB ne sont pas sous le contrôle de ce dépôt.
## MAJ depuis KOTP

Pour renseigner, remplacer ou supprimer un token GitHub fine-grained limité au dépôt KOTP (Actions : Read and write), ouvrir explicitement https://capgui13.github.io/KOTP/cfg . Cette adresse ouvre la fenêtre de configuration par-dessus le classement ; la fermeture ramène à l’adresse normale. Le classement normal ne propose aucun accès à la configuration ; seul MAJ apparaît si un token est enregistré. Le token reste dans le stockage local du navigateur (partagé par les pages de la même origine) et est uniquement envoyé à api.github.com. Ne pas utiliser de token général ni d’appareil partagé. Supprimer le token via l’adresse de configuration ci-dessus. Le suivi indique les phases du workflow et confirme la publication grâce à la date des PP ; aucun pourcentage fictif. La programmation automatique reste désactivée.

### Vérifications individuelles en mode admin

En mode admin uniquement, une coche avant le rang indique les fiches vérifiées manuellement depuis la dernière MAJ globale. Elles restent visibles d’un jour à l’autre, puis sont réinitialisées lors de la prochaine MAJ globale réelle ou du changement de saison. Lors d’un lot manuel, consigner dans `verifiedByDay` (`index.html`, hors bloc `EMBEDDED_DATA`) le jour réel (Europe/Paris), l’ID de saison, le timestamp `globalAt` de la dernière MAJ globale et les ID joueurs PP/licence vérifiés, y compris les relevés confirmés sans changement. Si un autre lot est traité le même jour et pour la même référence globale, compléter les listes sans les écraser. Ne pas compléter ce journal par simple déduction de dates globales ni de rangs recalculés. Le journal est préservé lors de la sérialisation des données et fonctionne hors connexion.

### Watchlist

La sélection est intégrée au snapshot par identifiants joueur dans `watchlist`. Elle est mémorisée naturellement lors des mises à jour PP. Le bouton Watchlist apparaît uniquement en mode administrateur (token enregistré). Le classement complet est affiché par défaut au chargement ; les joueurs de la sélection portent une étoile après le cartouche de série uniquement en mode admin, dans le classement complet. Les rangs demeurent ceux du classement général. La sélection est lisible dans le code source public, mais n’est pas signalée dans l’interface publique.

Les fiches hors Provence, relevées manuellement, sont conservées dans `watchlist_external`. Elles apparaissent seulement dans la Watchlist admin, sans marqueur particulier ; aucun rang Provence ni rang par critère ne leur est attribué. Les données de classement régional, les compteurs et la MAJ PP globale restent inchangés. Comme les autres données de la Watchlist, elles restent lisibles dans le code source public. Les records de carrière sont confirmés manuellement à partir des captures ; les saisons non relevées ne sont pas inventées.

### Fluidité des tris

Le tri réutilise les lignes existantes et ne retouche le rang que si le critère change. Les positions selon chaque critère et le placement des badges (par largeur réelle, typographie et mode admin) sont mis en cache jusqu'au rechargement. Les modes admin/public, la recherche, la Watchlist et les changements de format reconstruisent quand nécessaire. `tests/sort-perf-quick.cjs` permet une comparaison Chromium locale alternée sur deux fichiers HTML, sans requête FFB. Les mesures dépendent de la machine ; elles ne sont pas un temps garanti sur un téléphone.
