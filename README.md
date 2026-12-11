# Prime Video Desktop — client non officiel pour Windows

![Icône de l'application](docs/icon.png)

Petite application native Windows qui ouvre **Amazon Prime Video** comme une application
de bureau : fenêtre sans onglets ni barre d'adresse, session mémorisée, icône de zone de
notification et commandes de lecture natives.

> Projet communautaire **non officiel**, sans aucune affiliation avec Amazon.
> Aucun contournement de DRM. Un abonnement Amazon Prime actif est nécessaire.

---

## Télécharger

| Fichier | Description |
| --- | --- |
| [`dist/PrimeVideoDesktop.exe`](dist/PrimeVideoDesktop.exe) | Exécutable Windows 64 bits autonome (~63 Mo). Aucune installation, aucun runtime .NET à installer. |
| [`dist/PrimeVideoDesktop.exe.sha256`](dist/PrimeVideoDesktop.exe.sha256) | Empreinte SHA-256 du binaire. |

Vérifier l'empreinte :

```powershell
cd dist
(Get-Content PrimeVideoDesktop.exe.sha256) -eq "$((Get-FileHash PrimeVideoDesktop.exe -Algorithm SHA256).Hash.ToLowerInvariant())  PrimeVideoDesktop.exe"
```

```bash
cd dist && sha256sum -c PrimeVideoDesktop.exe.sha256
```

Windows SmartScreen peut afficher un avertissement : le binaire n'est pas signé
numériquement. Choisir **Informations complémentaires → Exécuter quand même**.

Configuration requise : Windows 10 (1809 ou plus récent) ou Windows 11, 64 bits,
**Microsoft Edge** installé (présent par défaut sur Windows 10/11).

---

## Pourquoi la lecture passe par Microsoft Edge

Prime Video chiffre ses vidéos avec **Widevine** et exige une signature VMP de production
pour délivrer les licences. Ce n'est pas une limite de ce projet :

- Un navigateur embarqué **WebView2** ne contient pas Widevine (seulement PlayReady).
- Un **Electron** standard ne contient pas Widevine non plus.
- Le fork **castlabs ECS** inclut Widevine, mais les services commerciaux refusent la
  signature de développement ; il faut signer l'application via le service EVS, avec un
  compte, à chaque build.

Plutôt que de livrer un lecteur qui affiche une erreur au moment de lire une vidéo, cette
application pilote **Microsoft Edge en mode application** : Edge est déjà installé, signé
par Microsoft et compatible Widevine. La fenêtre n'a ni onglets ni barre d'adresse et
utilise un profil dédié, séparé de la navigation quotidienne.

Le reste est natif : fenêtre d'accueil, réglages, icône de notification et commandes média.

---

## Fonctionnalités

- **Lecteur en mode application** : fenêtre Prime Video sans interface de navigateur.
- **Session persistante** : la connexion au compte est conservée localement.
- **Commandes depuis la zone de notification** : lecture/pause, reculer/avancer de 10 s,
  son, image dans l'image, plein écran, recharger la page.
- **Toujours au-dessus** : garde le lecteur au premier plan.
- **Écran maintenu allumé** pendant la lecture (détection de l'état de la vidéo).
- **Démarrage avec Windows** en zone de notification.
- **Réglages natifs** : choix du navigateur (Edge, Chrome ou automatique),
  réinitialisation de la session, dossier de données.
- **Instance unique** : relancer l'exécutable ramène la fenêtre existante au premier plan.
- **Géométrie mémorisée** : taille, position et état maximisé de la fenêtre du lecteur.
- **100 % local** : aucun serveur, aucun compte tiers, aucune télémétrie.

---

## Utilisation

1. Lancer `PrimeVideoDesktop.exe`.
2. Au premier lancement, cliquer sur **Ouvrir Prime Video**, puis se connecter au compte
   Amazon.
3. Fermer la fenêtre du lecteur ferme l'application. La croix de la fenêtre d'accueil
   aussi.
4. L'icône dans la zone de notification permet de rouvrir le lecteur, d'accéder aux
   réglages et de quitter.

La connexion est enregistrée dans :

```
%LOCALAPPDATA%\PrimeVideoDesktop\profile-edge\
```

Le journal de diagnostic se trouve dans `%LOCALAPPDATA%\PrimeVideoDesktop\desktop.log`.

> La fenêtre d'accueil n'apparaît plus ensuite si l'option « Ouvrir le lecteur au
> démarrage » est cochée.

---

## Compiler

Prérequis : [SDK .NET 8](https://dotnet.microsoft.com/download) et Node.js (uniquement pour
régénérer l'icône).

### Windows (PowerShell)

```powershell
pwsh build/build-win64.ps1
```

### Linux, macOS ou WSL

```bash
./build/build-win64.sh
```

L'exécutable est produit dans `dist/PrimeVideoDesktop.exe` (fichier unique, autonome,
compression activée).

### Intégration continue

Le workflow [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml)
compile sur un runner Windows, vérifie la somme de contrôle, lance un **test de démarrage**
(la fenêtre d'accueil doit apparaître puis se fermer proprement), publie l'exécutable en
artefact et l'attache à la release lorsqu'un tag `v*` est poussé :

```bash
git tag v1.0.0
git push origin v1.0.0
```

---

## Structure du projet

```
src/PrimeVideoDesktop/
  Program.cs            Point d'entrée, instance unique, icône
  MainHost.cs           Cycle de vie : zone de notification, lecteur, réglages
  HomeForm.cs           Fenêtre d'accueil native
  SettingsForm.cs       Réglages natifs
  PlayerSession.cs      Lancement et surveillance du lecteur Edge/Chrome
  MediaBridge.cs        Client DevTools local : état et commandes média
  Theme.cs              Thème sombre et contrôles personnalisés
  TrayController.cs     Icône et menu de la zone de notification
  EngineDetector.cs     Détection de Microsoft Edge et Google Chrome
  Settings.cs           Réglages persistants (JSON)
  SleepBlocker.cs       Maintien de l'écran allumé
  StartupRegistration.cs  Démarrage avec Windows
  NativeMethods.cs      Interop Win32 (fenêtre, DWM, veille)
build/                  Scripts de publication
tools/make-icon.js      Générateur d'icône sans dépendance
docs/icon.png           Aperçu de l'icône
dist/                   Binaire Windows publié et empreinte SHA-256
```

### Comment fonctionne le contrôle média

Le lecteur est lancé avec `--remote-debugging-port=<port libre>`, sur l'interface locale
uniquement. L'application s'y connecte et exécute de petits scripts dans la page pour lire
l'état de l'élément `<video>` (lecture, position, durée, son, PiP) et envoyer des commandes.
Si la connexion ne répond plus, elle est recréée automatiquement ; en dernier recours,
l'application relance le connecteur. Aucune requête ne sort de la machine.

---

## Vérifications effectuées

- Compilation `Release` sans avertissement avec le SDK .NET 8.
- Publication `win-x64` autonome en fichier unique : `dist/PrimeVideoDesktop.exe`
  (PE32+ x86-64, ressources de version et icône présentes).
- Test du protocole média (`MediaBridge`) contre un faux serveur DevTools local :
  connexion, lecture d'état, lecture/pause, ±10 s, son, PiP, plein écran, rechargement et
  reprise après coupure de la connexion — tous passés.
- Le workflow Windows exécute en plus un test de démarrage réel : il lance l'exécutable,
  attend la fenêtre « Prime Video Desktop » et vérifie la fermeture propre.

Le binaire n'a pas été exécuté sur une machine Windows pendant la préparation de cette
version : la fenêtre d'accueil, l'icône de notification et le lancement d'Edge restent à
valider visuellement sur un poste Windows (le test de démarrage ci-dessus s'en charge à
chaque build).

---

## Limites connues

- Le lecteur est une fenêtre **Microsoft Edge** en mode application : son cadre et sa barre
  de titre sont ceux du navigateur.
- La qualité maximale (HD, 4K) dépend de Windows, d'Edge, du compte et du titre ; Prime
  Video applique ses propres règles de DRM.
- Aucune fonction de téléchargement, de publicité contournée ou d'enregistrement.
- Le projet ne modifie pas Prime Video : il ne fait qu'ouvrir le site dans un profil isolé.

---

## Mentions légales

« Amazon », « Prime » et « Prime Video » sont des marques d'Amazon.com, Inc. ou de ses
sociétés affiliées. Ce projet n'est ni approuvé, ni sponsorisé, ni affilié à Amazon.
L'utilisateur doit disposer d'un abonnement valide et respecter les conditions
d'utilisation d'Amazon. Le code source est fourni à des fins personnelles et éducatives.
