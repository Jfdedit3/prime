# Ubuntu KDE pour Android

Application Android qui installe et lance le bureau **KDE Plasma** du système
**Ubuntu 26.04 LTS arm64** publié par [DroidDeck](https://github.com/Droid-Deck/DroidDeck),
puis l’affiche dans l’application (VNC local, sans root).

Le code vit dans `android/`, à côté de l’application Windows YTM studio. Les deux
projets sont indépendants.

---

## Ce que fait l’application

1. Elle lit le catalogue officiel de DroidDeck
   (`Droid-Deck/DroidDeck-Components/linuxfs-ubuntu.json`) et télécharge le
   système Ubuntu arm64 (environ 294 Mo) avec vérification SHA-256.
2. Elle extrait l’archive `tar.zst` dans ses fichiers privés, puis lit
   `usr/share/droiddeck/desktop-pack.json` pour télécharger le pack du bureau
   KDE (environ 834 Mo) et l’extrait par-dessus.
3. Au premier démarrage, elle installe dans le système les paquets qui manquent
   au bureau : `plasma-session-x11`, `kwin-x11`, serveur VNC TigerVNC, noVNC,
   websockify (`apt`, quelques centaines de Mo).
4. Elle lance proot (le binaire patché de DroidDeck) sur la racine Ubuntu, puis
   KDE Plasma en X11 dans un serveur VNC local. noVNC diffuse le bureau dans une
   WebView.

Rien n’est rooté et rien n’est modifié hors de l’application.

### Fichiers

```
android/app/src/main/java/io/github/jfdedit3/ubuntukde/
  MainActivity.kt                 écran principal, WebView, journaux
  install/DroidDeck.kt            catalogue, pack du bureau, suppressions
  install/Downloader.kt           téléchargement reprenable + SHA-256
  install/TarZst.kt               extraction tar.zst (liens, droits, sécurité)
  install/RuntimeInstaller.kt     installation du système et du bureau
  session/GuestSession.kt         proot, montages, apt, session Plasma
android/app/src/main/assets/
  provision.sh                    paquets apt du premier démarrage
  session.sh                      Xvnc + websockify + startplasma-x11
android/scripts/fetch-proot.mjs   récupère le pack proot de DroidDeck au build
```

---

## Construire

Prérequis : JDK 17, Node.js 24, Android SDK 35 (build-tools 35.0.0).

```bash
cd android
./gradlew :app:assembleDebug
```

Le build télécharge le pack proot de DroidDeck (`libproot.so` et
`libproot-loader.so`, 260 Ko) et le copie dans `app/src/main/jniLibs/arm64-v8a/`.
Le SHA-256 est épinglé dans `scripts/fetch-proot.mjs`.

Résultat : `app/build/outputs/apk/debug/app-debug.apk`.

Tests JVM de l’extracteur :

```bash
./gradlew :app:testDebugUnitTest
```

---

## Installer sur le téléphone

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

L’APK est signé avec la clé de debug. Il faut autoriser l’installation
d’applications inconnues. Architecture : **arm64-v8a uniquement**.

Conseils avant le premier démarrage :

- Wi-Fi et environ 7 Go libres.
- Android 12 et plus : activer **Options pour les développeurs → Désactiver les
  restrictions de processus enfants** (`Disable child process restrictions`).
  Sans ce réglage, Android peut tuer les processus du bureau.
- Désactiver l’optimisation de la batterie pour l’application.

---

## Limites

- Le bureau tourne avec un rendu logiciel (llvmpipe) dans un serveur VNC : pas
  d’accélération GPU, donc une interface lente sur les petits appareils.
- Une seule résolution, 1280 × 800.
- Pas de son, pas de micro, pas de caméra.
- La session X11 dépend de `plasma-session-x11` dans Ubuntu 26.04. Si le paquet
  disparaît des dépôts, il faudra passer par une session Wayland et un autre
  transport d’image.
- L’application n’a pas été testée sur un téléphone réel pendant son écriture :
  seule la compilation, les tests JVM et le téléchargement des composants
  officiels ont été vérifiés.
- `apt` prend les paquets Plasma dans le dépôt Ubuntu du moment. Si une version
  a changé depuis la fabrication du système DroidDeck, l’installation des
  paquets peut échouer (conflit de version). Le journal indique la cause.
- Une préparation `apt` ne peut pas être annulée : l’application attend la fin
  ou l’échec.
- Aucune mise à jour automatique du système : la réinstallation supprime les
  fichiers du système et repart du catalogue DroidDeck.

---

## Licences et attribution

- Le système Ubuntu et le bureau KDE sont **produits par le projet DroidDeck**
  (GPL-3.0) et téléchargés depuis leurs releases.
- `libproot.so` et `libproot-loader.so` viennent du pack proot de DroidDeck,
  eux-mêmes dérivés de [proot](https://proot.gitlab.io/proot/) (GPL-2.0+). Le
  code source est dans `Droid-Deck/DroidDeck` (`tools/proot`).
- Ce projet n’est ni approuvé, ni sponsorisé, ni affilié à DroidDeck, à KDE, à
  Canonical ou à Google.
- Aucune garantie. Utilise l’application à tes risques.
