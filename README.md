# Prime Video Desktop — catalogue et lecteur Windows

L’application ouvre désormais un catalogue de films et séries inspiré de l’architecture de CinePulse ([vidsrc-wrapper](https://github.com/madireis/vidsrc-wrapper)). L'interface a été réécrite en HTML/CSS/JavaScript sans dépendance de rendu supplémentaire, afin de conserver le packaging Electron existant.

## Démarrage

1. Lancez l’exécutable Windows.
2. Cliquez sur **Paramètres** et renseignez votre [API Read Access Token TMDB](https://developer.themoviedb.org/docs/authentication-application). Le jeton est vérifié puis chiffré localement via Electron safeStorage lorsque disponible. Sans jeton, le lecteur reste accessible.
3. Parcourez les films, séries et tendances, recherchez un titre, affichez les offres françaises (données JustWatch via TMDB), les saisons et épisodes, et ajoutez des favoris.
4. Le lecteur accepte les fichiers locaux, les URL HTTPS directes de médias que vous êtes autorisé à lire et les sous-titres WebVTT. Il mémorise la position par fichier ou URL et épisode. Les fournisseurs externes sont décrits dans la section suivante.
5. Le film libre **Big Buck Bunny** est disponible en démonstration (© 2008 Blender Foundation / www.bigbuckbunny.org, CC BY 3.0).
6. Le bouton **Prime Video officiel** ouvre l’ancien client Electron avec son propre stockage de session et Widevine. Un abonnement valide et une signature VMP peuvent être nécessaires.

Le catalogue TMDB et les données de disponibilité ne fournissent pas de flux de lecture. Aucun contournement de DRM. Ce produit utilise l’API TMDB mais n’est ni approuvé ni certifié par TMDB. Projet indépendant, sans affiliation avec Amazon.

## Fournisseurs externes

Le sélecteur reprend les cinq noms de CinePulse : VidSrc, VidSrc Pro, SuperEmbed, 2Embed et GoDrive. Pour un film ou un épisode, le lecteur construit une URL à partir des identifiants TMDB et du numéro de saison/épisode. Cliquez sur **Charger le fournisseur** pour ouvrir une iframe isolée ; les fenêtres surgissantes et la navigation de la fenêtre principale sont bloquées. Le choix du fournisseur est mémorisé. La lecture, les langues et les droits de diffusion des services tiers ne sont pas vérifiés ni garantis. N'utilisez ces services que pour des contenus autorisés ; aucun contournement de DRM, proxy ou extraction de flux n'est inclus. La reprise de lecture à la seconde reste réservée au lecteur HTML5 local.

## Compilation

```bash
npm ci
npm run build:win
```

Le workflow Windows vérifie la syntaxe JavaScript, l’intégrité du ZIP et le démarrage du nouveau catalogue. Les fichiers vidéo, le jeton et l’historique ne sont pas inclus dans le ZIP.

---

## Documentation de l’ancien client officiel


![Icône de l'application](docs/icon.png)

Prime Video **dans une fenêtre native**, avec un lecteur intégré : pas de Microsoft Edge,
pas de Chrome, pas d'onglets. L'application embarque son propre moteur de rendu et le module
de lecture **Widevine** fourni par la distribution [castlabs ECS](https://github.com/castlabs/electron-releases).

> Projet communautaire **non officiel**, sans aucune affiliation avec Amazon.
> Aucun contournement de DRM. Un abonnement Amazon Prime actif est nécessaire.

---

## Télécharger

Les binaires dépassent la limite de 100 Mo par fichier de GitHub : ils ne sont donc **pas
versionnés dans le dépôt**. Ils sont produits par l'intégration continue :

- **Release** : onglet *Releases* du dépôt, fichier `PrimeVideoDesktop-2.0.1-win32-x64.zip`
  et son empreinte `.sha256` (créés lorsqu'un tag `v*` est poussé).
- **Artefact de build** : onglet *Actions* → dernier run *Windows build* →
  `PrimeVideoDesktop-win-x64`.

Décompressez l'archive, puis lancez `Prime Video Desktop.exe` depuis le dossier
`Prime Video Desktop`.

Vérifier l'empreinte :

```powershell
Get-FileHash .\PrimeVideoDesktop-2.0.1-win32-x64.zip -Algorithm SHA256
Get-Content .\PrimeVideoDesktop-2.0.1-win32-x64.zip.sha256
```

```bash
sha256sum -c PrimeVideoDesktop-2.0.1-win32-x64.zip.sha256
```

Configuration requise : Windows 10 ou 11, 64 bits. Aucun runtime à installer, aucun
navigateur requis.

---

## La lecture vidéo et la signature VMP

Prime Video chiffre ses vidéos avec **Widevine** et vérifie la signature **VMP** de
l'application avant de délivrer une licence. C'est une exigence d'Amazon, pas une limite de
ce projet.

- WebView2 (le navigateur intégré de Windows) ne contient **pas** Widevine.
- Electron standard ne contient **pas** Widevine.
- La distribution **castlabs ECS** le contient : c'est celle utilisée ici.
- castlabs fournit un service gratuit, **EVS**, pour signer l'application. Un compte
  (adresse e-mail) est nécessaire et la signature est à refaire à chaque nouvelle version.

**Si la lecture est refusée (erreur 7132 ou « une erreur s'est produite »)**, l'application
n'est pas signée pour ce PC. La fenêtre *Paramètres* affiche les commandes exactes à lancer
dans une invite de commandes, avec Python 3 installé :

```powershell
pip install castlabs-evs
python -m castlabs_evs.account signup
python -m castlabs_evs.vmp sign-pkg "C:\Chemin\vers\Prime Video Desktop"
```

Relancez ensuite l'application. Guide officiel :
<https://github.com/castlabs/electron-releases/wiki/EVS>.

### Premier démarrage et dépannage

Au premier lancement, l'application télécharge le module Widevine (environ 20 Mo) depuis
les serveurs de Google. L'écran de démarrage affiche le temps écoulé et laisse la main au
bouton **Ouvrir sans attendre** au bout de 15 secondes. L'attente est limitée à **90
secondes** : si le module ne répond pas, l'application affiche un diagnostic au lieu de
rester bloquée.

Si le téléchargement échoue :

- vérifiez que `update.googleapis.com` et `clients2.google.com` sont accessibles
  (antivirus, pare-feu, proxy) ;
- cliquez sur **Redémarrer l'application** pour relancer le téléchargement (une nouvelle
  tentative n'est possible qu'au démarrage) ;
- consultez **Paramètres → Module de lecture** : statut, version et dossier du CDM ;
- ouvrez le journal avec **Ouvrir le journal** et cherchez la ligne `Installation Widevine`.

L'application vérifie elle-même la présence du module (bouton **Vérifier Widevine** dans les
paramètres) et affiche un diagnostic clair en cas de problème.

---

## Fonctionnalités

- **Lecteur intégré** : le site Prime Video est rendu dans la fenêtre de l'application,
  sans navigateur externe.
- **Barre de titre native personnalisée** : retour, avant, recharger/arrêter, accueil,
  titre de la page, épinglage toujours-au-dessus, paramètres, réduire/agrandir/fermer.
- **Plein écran vidéo** : le plein écran HTML de Prime Video remplit l'écran, sans barre.
  `F11` pour le plein écran fenêtre, `Échap` pour en sortir.
- **Session persistante** : la connexion au compte est conservée localement
  (partition `persist:prime`).
- **Liens externes** ouverts dans le navigateur par défaut, jamais dans la fenêtre.
- **Instance unique**, géométrie de fenêtre mémorisée, démarrage rapide.
- **Réglages** : état du module Widevine, commandes de signature EVS à copier, dossier de
  données, réinitialisation de la session, outils de développement.
- **100 % local** : aucun serveur, aucun compte tiers, aucune télémétrie.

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
dist/win-unpacked/                     Application complète (dossier à distribuer)
  Prime Video Desktop.exe              Exécutable renommé, icône et version appliquées
  resources/app/                       Code de l'application
dist/PrimeVideoDesktop-2.0.1-win32-x64.zip
dist/PrimeVideoDesktop-2.0.1-win32-x64.zip.sha256
```

Options :

- `node scripts/build-win.mjs --no-zip` : prépare `dist/win-unpacked` sans créer l'archive.
- `ECS_VERSION=45.5.0+wvcus` : change la version du runtime castlabs.
- Placez une archive `electron-v45.5.0+wvcus-win32-x64.zip` dans `.cache/` pour éviter le
téléchargement.

Le script vérifie l'en-tête PE, la taille de l'exécutable, les ressources de version, la
présence des fichiers de l'application et calcule le SHA-256 de l'archive. Aucun outil
propriétaire n'est utilisé : `resedit` écrit l'icône et les versions, `archiver` crée le ZIP.

### Avec un vrai certificat de signature

Pour éviter l'avertissement SmartScreen, signez l'exécutable **après** le build avec
`signtool` et votre certificat. La signature VMP EVS est indépendante : elle vise le
lecteur Widevine, pas le binaire Windows.

---

## Intégration continue

`.github/workflows/build-windows.yml` s'exécute sur un runner Windows à chaque push sur
`main` :

1. `npm ci` puis `npm run build:win` ;
2. vérification du SHA-256 et des ressources de version de l'exécutable ;
3. **test de démarrage réel** : l'application est lancée avec `--smoke-out=…`, doit charger
   sa fenêtre, écrire un marqueur JSON puis se fermer avec le code 0 ;
4. publication de l'archive ZIP en artefact ;
5. attachement à la release GitHub lorsqu'un tag `v*` est poussé.

Créer une release :

```bash
git tag v2.0.1
git push origin v2.0.1
```

---

## Structure du projet

```
src/main/main.js        Processus principal : fenêtre, WebContentsView, navigation, DRM, IPC
src/preload/preload.js  Pont sécurisé (contextIsolation, sandbox)
src/renderer/           Barre de titre et panneaux (démarrage, bienvenue, paramètres, erreurs)
scripts/build-win.mjs   Packaging Windows : runtime ECS, icône, version, ZIP, SHA-256
build/icon.ico          Icône de l'application (7 tailles)
tools/make-icon.js      Générateur d'icône sans dépendance
docs/icon.png           Aperçu de l'icône
```

### Architecture

Une `BrowserWindow` sans cadre sert de coque : sa page locale dessine la barre de titre et
les panneaux. Le site Prime Video est affiché par une `WebContentsView` enfant, placée sous
la barre, avec une session persistante dédiée. Les panneaux (paramètres, erreurs) retirent
temporairement cette vue pour s'afficher, puis la remettent en place sans recharger la page.

Le module Widevine est installé au premier démarrage via `components` de castlabs, puis son
état est vérifié dans la page avec `navigator.requestMediaKeySystemAccess`.

Les raccourcis : `F5` recharger, `Alt+←`/`Alt+→` navigation, `F11` plein écran, `F12`
outils de développement, `Échap` quitter le plein écran.

---

## Limites connues

- **Signature VMP obligatoire** : sans elle, Prime Video refuse la lecture (erreur 7132).
  Voir la section dédiée.
- Qualité limitée par Widevine L3 (SD/HD selon le titre et le compte), pas de 4K.
- Pas de téléchargement, pas d'enregistrement, pas de contournement de publicité.
- Le rendu du site dépend de Prime Video : une refonte du site peut casser des éléments.
- L'application n'est pas signée numériquement (SmartScreen peut prévenir au premier
  lancement : *Informations complémentaires → Exécuter quand même*).

---

## Mentions légales

« Amazon », « Prime » et « Prime Video » sont des marques d'Amazon.com, Inc. ou de ses
sociétés affiliées. Ce projet n'est ni approuvé, ni sponsorisé, ni affilié à Amazon.
L'utilisateur doit disposer d'un abonnement valide et respecter les conditions
d'utilisation d'Amazon. Le code source est fourni à des fins personnelles et éducatives.
