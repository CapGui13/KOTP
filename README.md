# KOTP — King Of The Provence

Classement de bridge du Comité de Provence — saison 2026/2027, **premières séries FFB (IV), honoraires inclus, sans seuil de PP**.

- Le site public utilise `index.html` (GitHub Pages).
- Les **PP gagnés** sont vérifiés chaque **dimanche à 20 h 00, heure de Paris** grâce à GitHub Actions.
- Si une MAJ réussie est déjà publiée depuis le dimanche courant (heure de Paris), le lancement automatique ne contacte pas la FFB et ne modifie pas le classement. La prochaine MAJ automatique est prévue le dimanche suivant. Un lancement retardé par GitHub après minuit respecte aussi cette règle.
- Le même contrôle peut être lancé à tout moment depuis **Actions → MAJ PP KOTP → Run workflow → Run workflow**.
- Le classement, les tris et les couleurs restent accessibles aux visiteurs, **sans compte FFB**.
- Les PP Base et les abattements enregistrés restent inchangés. Si la FFB change de saison ou si une requête échoue définitivement, **le site n'est pas modifié**.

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

> GitHub peut retarder ou exceptionnellement omettre un lancement planifié. Le déclenchement manuel reste disponible.

## Contenu

- `.github/workflows/update-pp.yml` : calendrier + bouton de lancement manuel + publication automatique.
- `scripts/update-pp.mjs` : authentification Firebase/FFB, lecture des classements et calcul atomique des PP.
- `tests/update-pp.test.mjs` : tests sans accès réseau ni identifiants.
- `index.html` : interface publique avec données intégrées et classements.

Le programme consulte les mêmes API que la version KOTP d'origine via le relais FFB existant. Le HTML public est en lecture seule : aucun formulaire de connexion, mot de passe, jeton de session ni clé Firebase ne figure dans son code.

**Alerte GitHub historique :** la clé Firebase figurait dans un ancien commit public. La suppression du HTML actuel ne supprime pas l'historique Git. Les clés API Firebase web sont souvent publiques par conception mais doivent être restreintes côté propriétaire du projet ; les réglages de la clé FFB ne sont pas sous le contrôle de ce dépôt.
## MAJ depuis KOTP

Pour renseigner, remplacer ou supprimer un token GitHub fine-grained limité au dépôt KOTP (Actions : Read and write), ouvrir explicitement https://capgui13.github.io/KOTP/cfg . Cette adresse ouvre la fenêtre de configuration par-dessus le classement ; la fermeture ramène à l’adresse normale. Le classement normal ne propose aucun accès à la configuration ; seul MAJ apparaît si un token est enregistré. Le token reste dans le stockage local du navigateur (partagé par les pages de la même origine) et est uniquement envoyé à api.github.com. Ne pas utiliser de token général ni d’appareil partagé. Supprimer le token via l’adresse de configuration ci-dessus. Le suivi indique les phases du workflow et confirme la publication grâce à la date des PP ; aucun pourcentage fictif. La programmation automatique est inchangée.
