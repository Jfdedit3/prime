# YTM studio — client YouTube Music non officiel

![Icône de l'application](docs/icon.png)

**YTM studio** (application Windows « YTM Desktop ») est un client de bureau pour YouTube
Music. L'interface est entièrement maison : accueil, recherche, bibliothèque, file d'attente,
paroles synchronisées et écran « en lecture ». La musique est jouée par le **lecteur YouTube
Music officiel**, dans une fenêtre cachée de l'application.

> Projet communautaire **non officiel**, sans affiliation avec Google, YouTube, YouTube Music
> ou le projet YTM Listen. Aucun téléchargement de flux, aucune suppression de publicité,
> aucun contournement de protection. Un compte YouTube Music est nécessaire pour le son
> Premium ; sans compte, les publicités du lecteur officiel restent présentes.

---

## Télécharger

Les binaires ne sont **pas versionnés** dans le dépôt. Ils sont produits par l'intégration
continue :

- **Release** : onglet [Releases](https://github.com/Jfdedit3/prime/releases) du dépôt,
  fichier `YTMDesktop-3.0.0-win32-x64.zip` et son empreinte `.sha256`.
- **Artefact de build** : onglet *Actions* → dernier run *Windows build* →
  `YTMDesktop-win-x64`.

Décompresse l'archive, puis lance `YTM Desktop.exe`.

Vérifier l'empreinte :

```powershell
Get-FileHash .\YTMDesktop-3.0.0-win32-x64.zip -Algorithm SHA256
Get-Content .\YTMDesktop-3.0.0-win32-x64.zip.sha256
```

```bash
sha256sum -c YTMDesktop-3.0.0-win32-x64.zip.sha256
```

Configuration : Windows 10 ou 11, 64 bits. Aucun navigateur ni runtime à installer.

---

## Premier démarrage

### 1. Ajouter une clé API YouTube

La recherche et les tendances utilisent l'**API YouTube Data v3**, avec **ta propre clé**.
La clé reste sur ton PC, dans `%APPDATA%\YTM Desktop\settings.json`.

1. Ouvre la fenêtre **Paramètres** (roue dentée) → **Google Cloud**.
2. Crée un projet, puis active **YouTube Data API v3**.
3. Crée une **clé API** et colle-la dans YTM studio. Laisse la clé sans restriction
   d'adresse IP ni de site web : une application de bureau ne peut pas envoyer de referrer.
4. Clique **Enregistrer et tester**.

Sans clé, l'application reste utilisable pour ta bibliothèque locale, mais la recherche et
les tendances sont désactivées. L'API gratuite a un quota quotidien ; en cas de dépassement,
la recherche s'arrête jusqu'au lendemain.

### 2. Se connecter à YouTube Music (facultatif)

Le bouton **Connexion** ouvre une fenêtre YouTube Music. Connecte-toi avec ton compte
Google, puis ferme la fenêtre : la session est conservée et le lecteur caché l'utilise.

- La connexion intégrée peut être refusée par Google. Dans ce cas, la lecture publique
  fonctionne toujours, sans Premium.
- Si une bannière de cookies apparaît, accepte-la dans cette fenêtre.
- YTM studio ne supprime ni les publicités ni les restrictions du lecteur officiel.

---

## Fonctionnalités

- **Interface 100 % personnalisée** : barre latérale, accueil, recherche, bibliothèque,
  file d'attente, écran « en lecture », thème sombre et couleur d'accent au choix.
- **Recherche officielle** : titres, artistes et tendances musicales par l'API YouTube.
- **Lecture** : lecteur YouTube Music officiel dans une fenêtre cachée, avec lecture,
  pause, suivant, précédent, avance/retour et volume.
- **File d'attente** : lecture depuis un résultat, la bibliothèque ou l'historique ;
  aléatoire et répétition (non, tout, titre).
- **Bibliothèque locale** : favoris et historique, conservés dans
  `%APPDATA%\YTM Desktop\library.json`.
- **Paroles synchronisées** : récupérées auprès de [LRCLIB](https://lrclib.net), avec
  surlignage de la ligne courante quand la version synchronisée existe.
- **Écran « En lecture »** : grande pochette, fond flouté, paroles, commandes complètes.
- **Raccourcis clavier** : `Espace` lecture/pause, `←`/`→` ±5 s, `M` muet, `F` favori,
  `Q` file d'attente, `Ctrl+K` recherche, `Échap` fermer. `F11` plein écran, `F12` outils.
- **Touches multimédia** et **icône de zone de notification** avec lecture/pause et
  suivant/précédent.
- **Fenêtre** : géométrie mémorisée, mode toujours au-dessus, réduction/agrandissement.
- **100 % local** : aucune télémétrie, aucun serveur du projet. Seules les requêtes
  nécessaires partent vers Google (API et lecteur) et LRCLIB (paroles).

---

## Compiler

Prérequis : Node.js 24 et npm. Le runtime Windows (Electron castlabs ECS 45.5.0+wvcus,
~152 Mo) est téléchargé automatiquement dans `.cache/` au premier build, puis réutilisé.

```bash
npm ci
npm run build:win
```

Produit :

```
dist/win-unpacked/                     Application complète
  YTM Desktop.exe                      Exécutable (icône et version appliquées)
  resources/app/                       Code de l'application
dist/YTMDesktop-3.0.0-win32-x64.zip
dist/YTMDesktop-3.0.0-win32-x64.zip.sha256
```

Options :

- `node scripts/build-win.mjs --no-zip` : prépare `dist/win-unpacked` sans archive.
- `ECS_VERSION=45.5.0+wvcus` : change la version du runtime castlabs.
- Place une archive `electron-v45.5.0+wvcus-win32-x64.zip` dans `.cache/` pour éviter le
  téléchargement.

Le script vérifie l'en-tête PE, la taille de l'exécutable, les ressources de version, la
présence des fichiers de l'application et calcule le SHA-256 de l'archive. Aucun outil
propriétaire n'est utilisé : `resedit` écrit l'icône et les versions, `archiver` crée le ZIP.

---

## Intégration continue

`.github/workflows/build-windows.yml` s'exécute sur un runner Windows à chaque push sur
`main` :

1. `npm ci` puis `npm run build:win` ;
2. vérification du SHA-256 et des ressources de version de l'exécutable ;
3. **test de démarrage réel** : l'application est lancée avec `--smoke-out=…`, doit charger
   son interface, écrire un marqueur JSON puis se fermer avec le code 0 ;
4. publication de l'archive ZIP en artefact ;
5. attachement à la release GitHub lorsqu'un tag `v*` est poussé.

Créer une release :

```bash
git tag v3.0.0
git push origin v3.0.0
```

---

## Structure du projet

```
src/main/main.js        Processus principal : fenêtre, lecteur caché, API YouTube, IPC
src/preload/preload.js  Pont sécurisé (contextIsolation, sandbox)
src/renderer/           Interface : index.html, style.css, ui.js
scripts/build-win.mjs   Packaging Windows : runtime ECS, icône, version, ZIP, SHA-256
build/icon.ico          Icône de l'application (7 tailles)
tools/make-icon.js      Générateur d'icône sans dépendance
docs/icon.png           Aperçu de l'icône
```

### Architecture

Une `BrowserWindow` sans cadre affiche l'interface locale. Une seconde `BrowserWindow`,
cachée, charge `music.youtube.com` avec une session persistante (`persist:ytm`). Le
processus principal lit l'état du lecteur (`<video>` et Media Session) et lui envoie les
commandes. L'interface ne charge aucune page web : elle parle au processus principal par
IPC. La clé API et la bibliothèque restent en local.

L'API YouTube sert uniquement à chercher des titres et à lire les tendances. La lecture
passe toujours par le lecteur officiel : le projet ne télécharge pas l'audio et ne retire
pas les publicités.

---

## Limites connues

- L'application n'est pas officielle et peut cesser de fonctionner si YouTube Music change
  son lecteur ou son site.
- La connexion Google intégrée peut être refusée. Le son Premium dépend alors d'une session
  déjà acceptée par Google ; les publicités restent présentes sinon.
- Pas de téléchargement, pas d'enregistrement, pas de blocage de publicité.
- L'API YouTube a un quota gratuit limité ; une clé personnelle est nécessaire.
- Les paroles dépendent de LRCLIB et peuvent manquer ou être décalées.
- L'application n'est pas signée numériquement : SmartScreen peut prévenir au premier
  lancement (*Informations complémentaires → Exécuter quand même*).
- La qualité audio dépend du lecteur YouTube Music et du compte connecté.

---

## Mentions légales

« YouTube », « YouTube Music » et « Google » sont des marques de Google LLC. Ce projet
n'est ni approuvé, ni sponsorisé, ni affilié à Google. « YTM Listen » est un projet distinct,
sans lien avec ce dépôt. L'utilisateur doit respecter les conditions d'utilisation de
YouTube et disposer des droits nécessaires sur les contenus écoutés. Le code est fourni à
des fins personnelles et éducatives, sans garantie.
