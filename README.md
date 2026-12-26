# Melofinds 🎛️

Moteur de recherche de prods YouTube pour rappeurs. Tu décris la prod que tu veux,
l'algo trouve les type beats, **lit toute la description de chaque vidéo** et te dit
si tu peux vraiment sortir ton son sur Spotify sans payer.

## Ce que fait l'algo

1. **Comprend ta description** : « rapide, énergique et musicale » → ambiances
   (rapide, énergique, mélodique) → courants de rap (Melodic bounce, Jerk, Rage)
   → artistes US « type beat » (Lil Uzi Vert, Nettspend, Playboi Carti…) → plage
   de BPM conseillée → requêtes YouTube. Tout est affiché dans
   « 🧠 Ce que l'algo a utilisé ».
   La base couvre plus de 60 courants : les grands (trap, drill, plugg, rage,
   boom bap…) et les plus pointus (bedroom, lo-fi sombre / TeamSESH, G59,
   horrorcore, rare phonk, Memphis 90s, trap metal, rap rock, punk rap,
   industrial, trip hop, glitch hop, hip house, grime, Lex Luger, Toronto / OVO,
   chiptune, country trap…). Les courants pointus ne sortent que si on les
   nomme, si on cite un de leurs artistes (FR ou US), ou si l'ambiance colle
   vraiment (« intime, fait maison, mélancolique » → bedroom). Le nom le plus
   précis gagne : « trap metal » ne lance pas de la trap classique.
2. **Cherche sur YouTube** et récupère la **description complète** de chaque vidéo.
3. **Vérifie la licence dans la description** (la description fait foi, pas le titre) :
   | Catégorie | Ça veut dire |
   |---|---|
   | ✅ **Free for profit** | Sortie sur Spotify & co sans payer (souvent avec crédit) |
   | ⏳ **Up to** | Free for profit jusqu'à X streams (ex. « Up to 5K streams »), ensuite licence |
   | 🎧 **Free** | Gratuit pour YouTube/SoundCloud seulement, payer pour Spotify |
   | 💸 **Payant** | Lease / exclu à acheter, ou prod déjà vendue |
   | ❓ **Inconnu** | Rien de clair |

   ⚠️ **Titres trompeurs** : si le titre dit « FREE FOR PROFIT » mais que la
   description dit « for Spotify you need to buy a lease », « Spotify ❌ »,
   « YouTube only », « DM me before releasing »… la prod est **retirée de
   Free for profit** et signalée.
   La lecture se fait phrase par phrase : « A license must be purchased to use for
   profit (Spotify, Apple Music…) », « free for profit for YouTube or SoundCloud
   placement », « youtube monetization only », « only applies to YouTube », « usage
   non lucratif », « this beat is not free »… Une pub pour la lease (fichier sans tag,
   exclu, « je conseille d'acheter ») ne retire pas une prod de Free for profit.
   Si seul le titre dit « free for profit » et que YouTube n'a donné que le début de
   la description, la prod est marquée **« FFP ? à vérifier »** et rangée dans « À vérifier » (plus dans Free for profit). La date de version est affichée en bas de la page de recherche.
   Testé sur ~60 vraies descriptions YouTube / SoundCloud (`test/fixtures/real-licenses.json`).
   **Descriptions cachées par YouTube** (mode sans clé, chaîne d'un beatmaker…) : si
   Melofinds PC 3.18+ est connecté, l'app les lui demande ; il lit la page YouTube depuis
   ta connexion et les renvoie, et le verdict se met à jour tout seul.
4. **Range et filtre** : cases de licences, limite « Up to » minimum, crédit
   obligatoire, tri/filtre **BPM** (à activer), style de rap, et **recherche dans
   les descriptions** (`spotify`, `wav`, `"free for profit"`, `-lease` pour exclure).
   **Durée minimum** (bouton « Durée ») : 1:00+, 2:00+, 3:00+ ou ta propre durée (`2:20`) ;
   tri « Plus longues » / « Plus courtes ».
   **Tunebat** : quand une prod n'a pas de BPM ou de clé, l'app les cherche sur
   [Tunebat](https://tunebat.com) (prods sorties sur Spotify par leur beatmaker) et
   les affiche **en bleu** (« · Tunebat » / « BPM · TB »). Un résultat n'est gardé que
   s'il colle vraiment (même beatmaker, titre proche ou même durée) : jamais de faux BPM.
5. **S'adapte à l'appareil** : sur mobile, recherche plus légère (moins de requêtes
   et de données), mise en page compacte, ouverture dans l'appli YouTube. Sur PC,
   recherche plus complète, grille de cartes et lecteur intégré.
6. **Historique & favoris** : chaque demande est gardée avec les requêtes
   utilisées. ⭐ pour la mettre en favori et la relancer en un clic. 💾 pour
   garder une prod.

## Mode 3D (facultatif)

Melofinds s'ouvre en 2D. **Paramètres** (la roue en haut) → **Activer le mode 3D** : le choix est retenu sur l'appareil. Un grand meuble-machine sert de menu principal.
Chaque objet a sa niche et son nom (la loupe : Rechercher, la machine à cheminée : Promo, le grand écran : Mes sons…).
On clique, et la caméra **entre dans l'objet** (le verre de la loupe, l'écran de Promo, le cœur, le cadran…) : la page y est déjà.
Le grand écran montre le dernier son modifié sur le PC, puis les autres, en boucle. L'onglet **Menu** à droite ramène au
menu. Le même interrupteur remet l'affichage d'avant. Dans le programme PC (**Réglages** → **Activer le mode 3D**), la machine remplace tout le menu : elle remplit la fenêtre, lit tes projets directement sur le disque, et **FLmake**, **Réglages** et **Appareils** sont des postes de plus (`pc/mf_app.py`, `artifact/pcapp.js`). Tout ce que fait la 2D y est : clic droit sur un projet ou un son (ouvrir dans FL, renommer, clé / BPM, icône, favori, sons, dossier, vidéo), double-clic, cartes à glisser pour les ranger, téléchargement en direct. Le menu et les raccourcis du navigateur y sont coupés ; **F11** met le logiciel en plein écran. Rien de 3D n'est téléchargé tant que le mode n'est pas activé.

**Bruitages** : en 3D, chaque objet a son bruit au survol et au clic (verre pour la loupe, vapeur pour Promo, ressort pour l'horloge…), et les pages aussi. De vrais enregistrements CC0 (`scripts/sfx/SOURCES.md`), réglés bas et sans saturation. Rien pendant qu'un son joue ou que le micro enregistre, ni sur les boutons de lecture et les barres d'avancement. Interrupteur **Bruitages** dans Paramètres / Réglages.

- `artifact/sfx.js` : quel bruit pour quoi, et le silence ; `scripts/sfx/mix.py` : le montage → `artifact/sfx.flac`, `artifact/sfx.json`
- `src/core/machine.js` : formes sculptées, plan du meuble, palette, mouvements (testé par `test/machine.test.js`)
- `artifact/machine3d.js` : la scène, les portes (`gate`), la caméra et l'interface
- `artifact/pages3d.js` : les pages ; chaque carte, bouton et titre est un vrai volume placé pile sous son texte
- `artifact/mode3d.css` : la place et la couleur de chaque matière (`column-rule-color` donne la couleur du volume)
- Si une forme ou une couleur change dans `machine.js`, augmenter `M3_SHAPE_V` (les sculptures sont gardées en cache)

## L'ouvrir dans Claude (sans rien installer)

Une version de Melofinds est publiée comme page dans Claude : elle s'ouvre
dans le navigateur, sur PC comme sur mobile.

- **Recherche** : tu décris ta prod, tu cliques « Lancer » → la page cherche
  les type beats sur YouTube, ouvre chaque vidéo, lit sa description et
  t'affiche les liens rangés : Free for profit, Up to, Free, Payant, titres
  trompeurs. Elle passe par le connecteur gratuit **Parallel Search**
  (à brancher une fois dans claude.ai → Paramètres → Connecteurs).
- **Vérifier** : colle le titre et la description d'une vidéo → verdict immédiat.
- **Ma liste** : les prods gardées, triées par licence, BPM et style, avec
  recherche dans les descriptions.
- **Historique & favoris** : gardés dans ton compte Claude.

Le code de cette page est dans `artifact/` ; `npm run build:artifact`
produit `dist/melofinds.html` (même moteur que l'appli, tout en un fichier).

## Version web (pour écouter les prods dans l'app)

La page Claude interdit tout lecteur vidéo. La version web n'a pas cette limite :
un clic sur une prod lance le son dans la page (lecteur YouTube caché + mini-barre),
avec toujours un bouton « YouTube » pour ouvrir la vidéo.

- Adresse : https://kimany91.github.io/Melofinds/
- Fichier : `docs/index.html` (généré par `npm run build:artifact`)
- Mise en ligne (une fois) : GitHub → Settings → Pages → « Deploy from a branch »
  → choisir la branche qui contient `docs/` et le dossier `/docs` → Save.
- Recherche **sans clé** : via les serveurs publics Piped (miroirs libres de YouTube),
  avec bascule automatique si l'un tombe. En octobre 2026, ils donnent les vidéos,
  les vues, la date et le début de la description ; la description complète et les
  likes sont souvent bloqués par YouTube (l'app le signale dans la fiche de la prod).
- Facultatif : une clé YouTube Data API v3 gratuite (collée dans l'app, gardée dans
  ton navigateur) pour lire toutes les descriptions et les likes. Quota : environ
  25 recherches par jour et par clé.

## Lecteur sans pub (version web, téléphone, fenêtre du PC)

Le son de la prod est lu directement (flux audio via Piped, logiciel libre déjà utilisé pour
la recherche) dans un lecteur audio du site : pas de pub YouTube. Ce lecteur répond aux mêmes
commandes que le lecteur YouTube (lecture, pause, avance, volume, boucle, Rec), donc tout le
reste du site marche pareil. Si Piped ne répond pas (5 s) ou que le son ne se lit pas, le site
repasse tout seul sur le lecteur YouTube intégré (avec ses pubs) et réessaie Piped 20 min plus
tard.

## Envois vers le PC et limite de ntfy.sh

ntfy.sh (relais gratuit) limite les requêtes et les envois **par connexion internet**. Le PC
interroge tous ses appareils en **une seule requête** par tour, n'envoie la liste des projets à
chaque changement qu'aux appareils utilisés depuis 30 min, et son signe de vie qu'aux appareils
utilisés ces 3 derniers jours. Si ntfy.sh demande quand même de ralentir (429), le site le dit
(au lieu de « Pas de réseau ») et renvoie la prod tout seul une à deux minutes plus tard.

## Écoute téléphone verrouillé (version web)

Sur mobile : commandes sur l'écran verrouillé quand le téléphone les propose, tentative
de relance si le téléphone coupe la prod, reprise au retour sur l'appli et prod suivante
de la liste à la fin. Le lecteur YouTube intégré est souvent coupé par le téléphone quand
l'écran se verrouille (YouTube réserve l'écoute en arrière-plan à son abonnement).

## Rec : rapper sur la prod (version web)

Bouton **Rec** dans la barre de lecture (ou « Rec dessus » dans la fiche d'une prod) :
la prod repart du début (décompte 3 s en option) et le micro enregistre ta voix, comme
un dictaphone. Chaque prise retient où elle commence dans la prod : à la réécoute, la voix
repart calée sur la prod (réglage fin du calage si besoin). Les prises restent dans le
navigateur (onglet **Recs**) et se téléchargent. Conseil : mets des écouteurs.

Qualité : la voix est enregistrée **brute et sans perte** (échantillons PCM copiés tels
quels par un AudioWorklet, stockés en WAV 24 bits), micro sans anti-écho, sans réduction
de bruit et sans gain automatique. L'anti-écho reste en option pour enregistrer sans
écouteurs, mais il abîme la voix. Le volume de la voix (jusqu'à 300 %) passe par un
limiteur qui ne touche que les crêtes au-dessus de -1 dB : pas de compression, pas de
souffle remonté. La réécoute et le .wav téléchargé sont calculés de la même façon.

## Télécharger les prods sur ton PC (même loin de chez toi)

Installateur Windows : **MelofindsSetup.exe**
(https://github.com/kimany91/Melofinds/releases/latest/download/MelofindsSetup.exe),
un installateur standard (Inno Setup, `pc/installer.iss`) : il demande où installer le
programme, où arrivent les prods et (facultatif) le code du téléphone, copie le programme
et ses outils (yt-dlp, ffmpeg, Deno — inclus, rien n'est téléchargé après coup), crée les
raccourcis bureau + menu Démarrer, propose le lancement avec Windows et s'inscrit dans
« Applications installées » avec un désinstalleur standard.

Antivirus : pour éviter les fausses alertes, le programme est construit en dossier (pas
d'exe qui s'auto-extrait), avec un lanceur PyInstaller recompilé, sans UPX, avec icône et
informations de version ; il n'utilise ni script caché, ni PowerShell, ni `taskkill`. La
construction analyse l'installateur avec Windows Defender avant de le publier.

Le raccourci ouvre le **panneau de gestion** (avec un bouton « Ouvrir Melofinds Web » qui
ouvre le site dans Chrome) :
- **Accueil** : « Mettre en ligne » / « Mettre hors ligne », dernières prods reçues ;
- **Appareils** : téléphones appairés (nom, type, dernière activité), renommer, retirer.
  « Ajouter un appareil » affiche un **QR code** : le scanner avec l'appli Android
  (« Scanner le QR code du PC », scanner de Google, sans accès à l'appareil photo pour
  Melofinds), dans l'app web (appareil photo) ou avec l'appareil photo du téléphone (le lien
  ouvre Melofinds et relie tout seul). Le PC crée le code et la clé ; la clé est après « # »
  dans le lien, jamais envoyée à un serveur. La fenêtre du QR code écoute elle-même le
  téléphone (flux ntfy : une seule requête, réponse dans la seconde, même si le programme en
  ligne est occupé) et lui répond aussitôt ; le téléphone n'affiche « relié ✓ » qu'une fois
  cette réponse reçue (sinon « Ton PC ne répond pas » au bout de 75 s). Un téléphone qui a
  scanné n'est jamais retiré en fermant la fenêtre. Coller le code du téléphone reste possible ;
- **Dossier & réglages** : dossier des projets, emplacement du programme, journal,
  mises à jour, désinstallation (les prods restent dans leur dossier).
- **Numéro de version** : après 3.20, Melofinds PC est passé à **1.20.1**. Pour les
  comparaisons, 1.20 et plus vient après 3.20 ; `version.json` donne aussi 3.20.1
  (« version ») aux PC encore en 3.x pour qu'ils se mettent à jour tout seuls.

- Nom du fichier : `Titre [Clé, BPM] [Licence].wav`, avec la licence lue par l'app :
  `[FFP]` (free for profit), `[F]` (free) ou `[FFP, UPTO 5000]` ; le titre YouTube est
  nettoyé de ses « FREE », « free for profit », « FFP »…
- **Licence revérifiée par le PC** (3.17) : il lit la description complète avec yt-dlp.
  Si elle limite à YouTube / SoundCloud, exige une licence pour Spotify & co ou parle
  d'usage non lucratif, la prod est rangée en `[F]` même si l'app disait free for profit
  (titre « FREE FOR PROFIT », description que YouTube lui avait cachée). Une prod que l'app
  n'avait pas pu lire passe en `[FFP]` si la description le dit clairement.
- Clé ou BPM manquants : ceux trouvés sur Tunebat (par le téléphone ou par le PC) sont
  rangés à part dans le nom, marqués **(Finded)** : `Titre [C# min] [(Finded) 150 BPM]
  [FFP].wav`, `Titre [(Finded) Key B minor, 140 BPM].wav`. Ce qui est écrit par le beatmaker
  reste sans marque et passe toujours avant. Dans l'APK, « Sur mon PC » cherche d'abord le BPM
  et la clé sur Tunebat ; sinon, dès qu'ils sont trouvés (bouton BPM, fiche), l'app les envoie et le PC **renomme la prod partout** (dossier, sons, projet FL)
  — jamais par-dessus les valeurs du beatmaker. Une correction à la main part sans
  « (Finded) ». Anciens noms `[TB …]` toujours compris. FLmake utilise aussi ces valeurs
  (BPM du projet, clé de Graillon) et le panneau les affiche en bleu.
- Sécurité : envois signés (HMAC-SHA256, clé qui ne passe jamais par ntfy) ; un envoi ne
  contient qu'un identifiant de vidéo ; seul un vrai .wav entre dans l'unique dossier
  choisi sur le PC ; 15 min max par vidéo, 40 par heure, envois de plus de 48 h refusés.
- **Reconnexion automatique** : le PC reste en ligne quand tu fermes le panneau, quand tu
  redémarres l'ordinateur (lancement avec Windows, toujours inscrit), après une mise à jour
  et après un souci réseau ou une coupure de veille (il se réannonce au téléphone). Il ne
  reste hors ligne que si tu appuies sur « Mettre hors ligne » dans le panneau (retenu,
  même après un redémarrage). Une erreur sur une prod ne l'arrête jamais.
- Mises à jour : bouton « Mettre à jour le PC » dans l'app, « Vérifier maintenant » dans le
  panneau (et vérification quotidienne). L'installateur arrête le programme le temps de
  remplacer ses fichiers puis le remet en ligne, même si l'installation échoue ; lancée
  depuis le panneau, celui-ci se rouvre tout seul. Journal : `updates/installation.log`.
  Le programme n'accepte que les versions publiées sur ce dépôt
  (`releases/latest/download/version.json`, empreinte SHA-256 vérifiée).
- Construction : `.github/workflows/pc-build.yml` (Windows) teste, construit le programme
  et l'installateur, fait une vraie installation + désinstallation, une vraie **mise à jour**
  depuis la dernière version publiée (panneau ouvert, puis fermeture du panneau, plantage,
  redémarrage, « Mettre hors ligne »), l'analyse avec Windows
  Defender et publie la version `pc-v<VERSION>`. Pour publier une mise à jour : changer `VERSION` dans
  `pc/mf_core.py` et pousser.
- Code : `pc/` (`melofinds_pc.py` point d'entrée, `mf_core.py`, `mf_worker.py`,
  `mf_install.py`, `mf_gui.py`, `installer.iss`) · tests : `npm run test:pc`.

### Panneau PC : barre, icônes, animations, recherche

- Barre latérale **fixe** (icône + nom toujours visibles). Les animations répondent à la
  souris seulement : couleurs en fondu au survol (menu, boutons, cartes), flash au clic sur
  play, bouton de la barre d'écoute qui s'enfonce, indicateur de page qui glisse. Le logo
  **égaliseur** ne bouge que quand un son joue.
- **Rechercher** : le vrai site Melofinds est rangé **dans** la page (Windows : fenêtre Edge /
  Chrome en mode application, profil `web-panel`, barre de titre cachée, elle suit la taille
  du logiciel ; `pc/mf_embed.py`). Reliée à ce PC la première fois (« Sur mon PC »). Si ça
  échoue : la raison s'affiche, avec « Réessayer » et « Ouvrir dans une fenêtre ». Vérifié à
  chaque construction (capture d'écran dans le journal de la CI).
- Icônes **Lucide** (licence ISC, texte dans `pc/mf_icons.py` et `pc/assets/LICENSE-lucide.txt`),
  rendues en PNG aux couleurs du logiciel et intégrées (`pc/mf_icons.py`).
- **Mes projets FL** : liste lue en arrière-plan, seulement quand le dossier change (plus de
  gel de la fenêtre) ; un dossier qui contient plusieurs chansons (« FL STUDIO PROJECT » de FL)
  donne **une chanson = un projet**, avec ses versions.

## Promo : vidéo TikTok / Reels avec tes paroles (Melofinds PC)

Dans Melofinds PC, **Promo** (menu de gauche) est une page du logiciel lui-même (pas de
navigateur ; seule la fenêtre Instagram en est un) :

1. **Ton son** : un son de tes projets FL (ou un fichier), le début et la durée de l'extrait
   (10 à 60 s). Facultatif : la **voix seule** (export de ta piste voix) pour des paroles
   encore plus justes.
2. **Les paroles** : écrites automatiquement par **Whisper** (OpenAI, MIT) via whisper.cpp
   (MIT), **sur ton PC** (rien n'est envoyé). Modèle large-v3-turbo, téléchargé une fois
   (~550 Mo) depuis les dépôts officiels et vérifié (empreinte publiée). Chaque mot est daté
   (alignement DTW) ; une phrase reste à l'écran jusqu'à la suivante (pas de trou). Tu peux
   corriger le texte, recaler une ligne (±0,1 s), en ajouter ou en retirer.
3. **Le visuel** : ta vidéo, ou une vidéo Instagram. Les comptes de visualizers
   (otisaltaiexp, godhandusa, psxsht, violetnmarlowne, et ceux que tu ajoutes) s'ouvrent
   dans une fenêtre Instagram normale où tu choisis ; « Utiliser cette vidéo » la télécharge
   (lien choisi par toi, yt-dlp ; si Instagram demande d'être connecté, connecte-toi dans
   cette fenêtre). Le nom du compte est gardé pour la mention.
4. **Le style** : Impact, Pixel ou Gras (polices libres OFL), en haut / au milieu / en bas,
   taille réglable. L'aperçu à droite (image du visuel) joue le son avec les paroles en direct.
5. **La vidéo** : 1080x1920, 30 i/s, H.264 + AAC, dans `Promo/Vidéos` du dossier des projets.
6. **La description** à copier : titre, tes # (« Toujours mettre ces # » les garde) et
   `visuel : @compte` à la fin.

Fichiers : `pc/mf_promo.py` (paroles, sous-titres, vidéo, visuels), `pc/mf_promo_gui.py` (la page), pont site ↔ logiciel
dans `pc/mf_embed.py` (le site n'appelle le PC que dans la fenêtre du logiciel, les fichiers
ne sont désignés que par des jetons donnés par le PC). Vérifié à chaque construction sur
Windows : vraie voix sur un beat → paroles datées → vidéo (image dans le journal de la CI).

## Bouton « BPM » : Tunebat Analyzer

Quand la description ne donne pas le BPM ou la clé, chaque prod a un petit bouton **BPM** :
- **Appli Android** : un appui télécharge la prod (son YouTube, NewPipe Extractor, dans le
  cache de l'appli), la convertit en WAV et la donne à l'outil **Tunebat Analyzer**
  (tunebat.com/Analyzer) dans une fenêtre visible, comme si tu la déposais : Tunebat
  l'analyse dans le navigateur (le fichier n'est envoyé à aucun serveur). La clé, le BPM et
  le Camelot sont lus dans son tableau, puis **le fichier est effacé** et la fenêtre se ferme.
  Si Tunebat demande une vérification, c'est toi qui la fais. Code : `TunebatActivity.java`,
  `YtStream.java` (téléchargement), `AudioPcm.java` (WAV).
- **Site web avec Melofinds PC** (1.20.6+, en ligne) : le même appui demande au PC (commande
  `tba` via ntfy.sh) ; il télécharge la prod en .wav temporaire et la donne à Tunebat Analyzer
  dans une petite fenêtre **Edge** (toujours sur Windows) ou Chrome, avec un profil à part,
  pilotée en local par le protocole DevTools (`pc/mf_tunebat.py`, rien à installer). Le fichier
  est choisi dans « Select Files » comme à la main ; clé et BPM reviennent à l'app.
- **Prods reçues sur le PC** : si la clé ou le BPM ne sont ni dans la description ni trouvés
  sur Tunebat, le .wav passe aussi par l'Analyzer avant d'être nommé (« (Finded) »).
  Réglage « Tunebat Analyzer automatique » dans le panneau (activé par défaut).
- **YouTube bloque le PC** (« Sign in to confirm you're not a bot ») : le PC met yt-dlp à jour
  et réessaie une fois ; sinon l'app affiche quoi faire. Réglages → « Compte YouTube » :
  connexion une fois à un compte (compte secondaire conseillé) dans une fenêtre Edge / Chrome
  à part ; les cookies YouTube / Google de ce profil sont donnés à yt-dlp (`--cookies`, fichier
  privé), relus avant de réessayer. « Déconnecter » efface tout (`pc/mf_ytlogin.py`).
- **Site web sans PC** : un site ne peut pas télécharger la prod ; « Ouvrir Tunebat Analyzer »
  avec un fichier de la prod, puis « Je connais le BPM / la clé » pour les noter.
- Les valeurs s'affichent **en bleu** (« BPM · TB ») et partent au PC (« (Finded) » dans le
  nom) ; la description du beatmaker reste prioritaire.

## « Déjà posé dessus » : les sons de rappeurs sur la prod

Dans le panneau d'une prod, **Chercher qui a posé dessus** :
- **Appli Android** : le téléphone cherche sur YouTube et SoundCloud (NewPipe Extractor,
  gratuit, sans clé) le nom de la prod et le beatmaker (« Lune prod Orin », « prod. Orin »…).
  Les autres prods (type beat, instru, free…), les tutos et les vidéos du beatmaker sont
  écartés (`src/core/usedby.js`). Puis il **compare le son** de chaque morceau à celui de la
  prod, comme Shazam (`SoundPrint.java` : pics du spectre reliés deux à deux, même décalage
  dans le temps = même prod, même avec une voix par-dessus). Les sons ne vont que dans le
  cache de l'appli et sont effacés aussitôt.
- Affiché : **✓ Même prod** (vérifié au son), ou **Cite la prod** (le titre cite la prod et
  le beatmaker, son pas vérifiable). Dans le doute, rien : pas de faux « même prod ».
- Essais (prods synthétiques avec voix, réencodées en AAC / Opus) : 12 sons sur 12 reconnus,
  aucune erreur sur 87 paires de prods différentes, même avec la même batterie, le même
  tempo et la même clé. Limite : une prod accélérée ou pitchée n'est pas reconnue au son.
- **Site web** : liens de recherche YouTube, SoundCloud et Spotify.

## Mini-jeu pendant la recherche

Pendant qu'une recherche charge (web et APK), un petit jeu façon dinosaure de Chrome :
tu es une note 🎵 qui saute (toucher, espace ou flèche du haut) par-dessus des barres
d'égaliseur ; plus loin, des bémols ♭ volent (reste au sol dessous). La vitesse monte, le
record est gardé. Le jeu se ferme dès que la recherche est finie (partie en cours ou
non ; le record est gardé). ✕ pour le fermer avant.

## App Android (APK)

La même app que la version web, plus ce que seul Android permet. Lien :
**https://github.com/kimany91/Melofinds/releases/download/apk/Melofinds.apk** (aussi en
bas de la page de recherche). Elle affiche l'app web de GitHub Pages : les nouveautés
arrivent **sans réinstaller** ; hors connexion, un écran « Pas de connexion ».

- **Tunebat Analyzer** : bouton BPM (voir plus haut) : la prod est téléchargée, analysée par
  Tunebat dans une fenêtre visible, puis effacée.
- **Déjà posé dessus** (voir plus haut) : recherche YouTube / SoundCloud et comparaison du son.
- **Onglet Téléphone** (seulement dans l'appli) : le bouton téléphone d'une prod la télécharge
  dans **Musique / Melofinds Instru** (son YouTube d'origine en .m4a, nommé comme sur le PC :
  `Titre [Clé, BPM] [Licence]`, jamais « free » ; `src/core/prodname.js`). Le dossier est
  choisi une fois dans le sélecteur d'Android : l'appli n'a accès qu'à lui (aucune permission
  fichiers ou médias). Il reste si l'appli est désinstallée : après une réinstallation,
  « Choisir le dossier » le retrouve avec les prods (index `.melofinds.json` dans le dossier).
  Lecture hors connexion par le lecteur d'Android (`PhonePlayerService.java`) : continue écran
  verrouillé, commandes sur l'écran verrouillé et le casque, pause si le casque est débranché.
  Chaque prod a sa miniature (gardée dans `.thumbs/`), une couleur tirée de la miniature au
  téléchargement (gardée, elle ne change plus), ses pastilles clé / BPM / licence et ses
  étiquettes (« Luther type beat », « Drill », « Énergique »… : `src/core/prodtags.js`) ; un
  appui sur une étiquette cherche les prods du téléphone qui l'ont. Favoris (gardés dans le
  dossier), modes de lecture (à la suite, aléatoire, en boucle), loupe : ouvre la prod dans la
  recherche principale. Le son AAC de YouTube est réécrit en MP4 normal au téléchargement
  (sinon le lecteur d'Android ne sait pas avancer dans la prod).
  Bouton PC (PC relié, en ligne) : Melofinds PC télécharge la prod en .wav dans un dossier
  temporaire (jamais dans ton dossier de prods, 4 gardés au plus, tout effacé à l'arrêt) et la
  joue avec le lecteur intégré à Windows ; la barre « Sur ton PC » met en pause ou arrête.
  Seule la dernière demande compte ; une demande de plus de 3 min (PC éteint) est ignorée. Le panneau du PC a une barre d'écoute en bas (miniature, couleur de la prod comme sur le téléphone, pastilles clé / BPM, pause, arrêt, barre d'avance cliquable).
  Sans connexion au démarrage, l'écran « Pas de connexion » (`apk/www`) liste les prods du
  dossier et les joue. Code : `PhoneLibrary.java`, `PhonePlayerService.java`.
- **Descriptions complètes** (licence, BPM, clé) : quand YouTube ne donne que le début,
  l'appli lit la page de la vidéo depuis le téléphone, sinon via NewPipe Extractor
  (`YtDescription.java`) ; puis le
  PC en secours. Pour le site web : clé YouTube **du site** (API officielle gratuite,
  réservée à l'adresse du site, constante `SITE_YT_KEY` dans `artifact/app.js`) si elle est
  créée — 1 unité pour 50 vidéos, personne n'a de clé à taper. Les services « sans clé »
  (YouTube Operational API, Invidious, Jina…) ne marchent plus en 2026.
- **Retour haptique** léger sur chaque action (selon le réglage « vibrations » du
  téléphone), plus marqué quand le BPM est trouvé. La version web Android vibre aussi.
- **Sécurité** : permissions Internet, micro (« Rec dessus ») et lecture en arrière-plan
  seulement : aucun accès aux fichiers ni aux médias du téléphone (le dossier Melofinds Instru
  passe par le sélecteur d'Android) ; le son de la prod ne va que dans le cache de l'appli
  et il est effacé après Tunebat ; la fenêtre Tunebat ne va que sur Tunebat.
- Code : `android/` (Capacitor 8, module natif `MelofindsNativePlugin.java`),
  `capacitor.config.json`, `apk/www` (écran hors connexion), construction
  `.github/workflows/apk-build.yml` (version GitHub « apk », jamais « dernière »).
  Signature : clé jamais dans le dépôt, dans les secrets `APK_KEYSTORE_B64` et
  `APK_KEYSTORE_PASSWORD` : chaque APK s'installe en **mise à jour** (même clé à chaque
  fois, vérifiée par son empreinte ; sans les secrets, la construction s'arrête au lieu de
  prendre une clé au hasard).

## Playlist collée dans la recherche

Colle le lien d'une playlist YouTube dans la barre de recherche (même **non répertoriée** ;
pas privée) : toutes ses vidéos s'affichent, licences vérifiées comme une recherche, avec
les mêmes filtres et tris (`playlistIdOf` / `parsePlaylistPage` dans `src/core/ytparse.js`).
- Avec ta clé YouTube : l'API officielle (`playlistItems`, 50 vidéos par unité).
- Appli Android : le téléphone lit la playlist (NewPipe, `YtPlaylist.java`, 500 vidéos au
  plus) puis toutes les descriptions.
- Site sans clé : Piped (pas toujours disponible). Version Claude : la page de la playlist.
- Les « mix » automatiques de YouTube (liens `list=RD…`) ne sont pas des playlists : ignorés.
- Tri **« Dernières ajoutées à la playlist »** (par défaut en mode playlist) : date d'ajout
  donnée par l'API avec ta clé ; sinon l'ordre de la playlist, la fin d'abord (YouTube ajoute
  les nouvelles vidéos à la fin).

## Chaîne du beatmaker (version web)

Chaque prod affiche le **logo de la chaîne** qui l'a postée. Un appui dessus lance le
**mode chaîne** : **toutes** les vidéos de ce beatmaker, sans les filtres de la recherche
(titres sans « type beat » compris, toutes licences cochées, pas de filtre BPM / durée /
vérifiées). Licences toujours vérifiées ; filtre texte, cases de licences (propres à la
chaîne) et tris restent dispo, dont **« Plus récentes »**. « Plus de résultats » charge la suite ; le bandeau en haut donne le lien de la
chaîne YouTube et ✕ ramène à ta recherche. Avec une clé YouTube : liste des mises en ligne
de la chaîne (quelques unités de quota seulement) ; sans clé : la page de la chaîne sur Piped.

## Onglet « File d'attente » (version web)

- **En cours** : la prod que le PC télécharge en ce moment ; **En attente** : celles qui
  attendent leur tour (ou que le PC recevra en se rallumant) ; **Dernières arrivées**.
  Un appui sur une prod ouvre **sa fiche** (licence, description, lien de la vidéo YouTube
  d'origine). **✕ annule** une prod en attente : le PC la saute (PC 3.17 ou plus), même si
  l'annulation arrive pendant qu'il télécharge la précédente. « Annuler » dans le message
  la remet dans la file.
- **Sur ton PC** : tous les projets du dossier des projets, en cartes à leur couleur et
  avec leur icône. Clé / BPM (en bleu si trouvés avec Tunebat), licence, favori ★.
  **Renommer** (tout le projet, comme dans le panneau du PC), **Icône et couleur**.
- **Écouter** l'instru et tous les sons du projet. Les noms avec une version (`0.1`,
  `v2`, `1.3.3`…) sont triés par version, la plus récente est marquée « dernière ».
  Le PC envoie une copie d'écoute légère (AAC 96 kb/s, ~2 Mo pour 3 min), découpée en
  pièces jointes ntfy.sh de 1,9 Mo.
- **Toujours à jour** : le PC envoie la liste de ses projets dès qu'il se met en ligne,
  à chaque changement (nouveau projet, renommage, nouvelle version… pas les sauvegardes
  auto de FL), et une dernière fois quand il s'arrête. Chaque nouveau son exporté dans
  un projet (« Haze 1.4.wav ») part tout seul en copie d'écoute. Quand Windows s'éteint,
  le téléphone est prévenu tout de suite (« PC éteint »).
- Versions reconnues : `0.1`, `1.3.3`, `v2`, `version 3`, `Haze_2` (nouvelle version de
  FL), dans le dossier du projet et ses sous-dossiers (.wav, .mp3, .flac, .m4a…).
- **Sons gardés sur le téléphone** : la **dernière version** de chaque projet (sinon son
  instru) arrive toute seule sur le téléphone, sans rien demander : le téléphone dit au
  PC ce qui lui manque, le PC l'envoie petit à petit (copie d'écoute AAC 64 à 96 kb/s,
  une seule pièce jointe pour une prod de 3 min). Une barre « 12 / 30 sons sur ce
  téléphone » suit l'avancement ; chaque carte dit « ✓ Écoutable hors ligne ». Les
  autres versions s'écoutent à la demande quand le PC est allumé.
- **« Vider et retélécharger »** (PC allumé et en ligne seulement, avec confirmation) :
  efface tous les sons gardés sur le téléphone (toutes les versions), puis le PC renvoie
  seulement la dernière version de chaque projet. Rien n'est effacé sur le PC.
- **PC éteint** : la liste des projets et les sons gardés (200 au plus) restent sur le
  téléphone : tout se voit et s'écoute. Un renommage, un style ou un favori fait PC
  éteint part dès qu'il se rallume.
- PC trop ancien (avant 3.11) : l'onglet le dit, avec un bouton « Mettre à jour le PC ».
- Limites de ntfy.sh (gratuit) : pièces jointes gardées 3 h, 20 Mo par 3 h et ~250
  envois par jour pour le PC ; le PC envoie donc au plus 25 copies d'écoute par heure
  (17 Mo par 3 h), la liste seulement quand elle change (toutes les 3 min au plus) ou
  quand l'app la demande, et se signale toutes les 50 min.
- À désactiver dans Melofinds PC → Réglages → « Écouter et gérer depuis l'app web ».

## Le panneau Melofinds PC

Même style que Melofinds Web, avec un menu à gauche :

- **File d'attente** : en ligne / hors ligne, la **barre de téléchargement** de la prod
  qui arrive (recherche, téléchargement en %, conversion en WAV, projet FL), la liste des
  prods **en attente**, puis les dernières prods reçues.
- **Mes projets FL** : tous les projets du **dossier des projets** (un seul dossier : il
  n'y a plus de dossier des prods à part). Chaque prod reçue y arrive dans son propre
  dossier, avec son projet FL :
  `Titre [C# min, 150 BPM] [FFP]/Titre [C# min, 150 BPM] [FFP].wav` et `….flp`.
  Les projets sont des **cartes encadrées** dans leur couleur, avec leur icône : chaque
  projet a une couleur automatique ; **clic sur l'icône** (ou « Icône et couleur… ») pour
  en choisir une parmi 12 couleurs et 50 icônes (le style suit le projet renommé).
  **Double-clic** : ouvrir dans FL. **Glisser une carte**, comme une icône du bureau de
  Windows : elle suit la souris et les autres se poussent pour lui faire de la place
  (ordre gardé, aussi dans l'app web ; les nouveaux projets arrivent en haut).
  **Lecteur dans chaque carte** : le son principal (dernière version, sinon l'instru,
  sinon ton dernier export) avec ▶ / pause, barre de lecture cliquable et durée ; **▾**
  affiche les autres versions et exports (lecteur de Windows : .wav, .mp3…).
  **Sons créés par FL** mis à part, jamais pris pour l'instru, une version ou le son
  principal : enregistrements au nom automatique (`Projet_2026-09-20 14-12-20_Piste`),
  dossiers Recorded / Rendered / Sliced beats, samples du projet (sons de moins de 3 s ou
  utilisés par le .flp, comme « Basic 808 Clap »). Dans l'app web : « Créés par FL ».
  Chaque carte montre la **durée** de la prod et, pour une prod envoyée depuis l'app,
  **« ▶ Voir la vidéo YouTube »**, qui ouvre la vidéo dans Chrome. Le lien est gardé à
  la réception : écrit dans le .wav lui-même (commentaire, sans réencoder : il suit la
  prod même renommée ou déplacée à la main) et dans les réglages. Pour les prods reçues
  avant, le téléphone envoie au PC les liens qu'il connaît.
  Clé, BPM, instru, date ; **♪ Sons** : l'instru et tous les sons du projet, versions
  (`0.1`, `1.3.3`…) dans l'ordre, à écouter ici ; recherche, **favoris ★**, **ouvrir dans FL** (crée le projet
  FLmake s'il n'y a encore que la prod), écouter l'instru, ouvrir le dossier, et
  **renommer** : le dossier du projet et tous les fichiers qui portent son nom (prod,
  projet, sauvegardes, exports) prennent le nouveau nom, et les chemins enregistrés dans
  les projets FL suivent (tout ou rien : en cas de problème, tout est remis comme avant).
- **FLmake**, **Appareils**, **Réglages**.

Une prod déjà reçue n'est « déjà sur ton PC » que si son fichier y est encore : supprimée
ou déplacée, elle est retéléchargée quand tu la renvoies.

## FLmake : un projet FL Studio prêt pour chaque prod (Melofinds PC)

Onglet **FLmake** du panneau Melofinds PC. Une fois activé, pour chaque prod reçue :

1. Melofinds PC copie **ton preset de voix** : un projet modèle FL que tu fais une
   fois (insert 2 : ton preset de voix avec Graillon et ton micro en entrée ; piste du
   haut « INSTRU » reliée à l'insert 1, piste « VOICE » à l'insert 2).
2. Il met le **BPM** de la prod, pose **l'instru au début de la piste « INSTRU »**
   (sinon la piste du haut ; clip à la bonne longueur, canal « clip audio » créé
   s'il n'y a pas déjà un son sur cette piste) et **enregistre le projet dans le
   dossier de la prod**, à côté du .wav, comme une sauvegarde FL
   (`Titre [C# min, 150 BPM] [FFP]/Titre [C# min, 150 BPM] [FFP].flp`). Une prod venue
   d'ailleurs (bouton « Tester ») est copiée dans son nouveau dossier de projet.
3. Il **ouvre FL Studio** sur le projet (une seule fois si plusieurs prods arrivent
   d'un coup). Le script **Melofinds FLmake** règle alors **Graillon sur la clé de la
   prod** et sauvegarde.

Le projet est modifié directement dans le fichier `.flp` (`pc/mf_flmake.py`) : seuls
le tempo, le titre, le canal de l'instru et son clip changent, le reste du modèle est
recopié octet pour octet. Formats vérifiés sur de vrais projets FL 20, FL 25 et FL 2026
(relus avec PyFLP et flpkit) : clips de 32 / 60 / 80 octets selon la version, événement
172 sur 1 octet depuis FL 25, tempo absent quand il vaut la valeur par défaut. Le script FL a besoin d'un port MIDI
(FL Studio ne lance ses scripts que sur un port MIDI) : loopMIDI (gratuit) + « Controller
type : Melofinds FLmake » dans les réglages MIDI de FL, une seule fois. Sans lui, tout le
reste marche ; seule la clé de Graillon est à régler à la main (elle est dans le nom).

## Lancer l'app complète (recherche YouTube automatique)

Il faut [Node.js](https://nodejs.org) 18 ou plus. Aucune dépendance à installer.

```bash
npm start                      # http://localhost:3000
```

### Source des vidéos

- **Avec une clé YouTube Data API** (recommandé, plus fiable) :
  ```bash
  YOUTUBE_API_KEY=AIza... npm start
  ```
  Clé gratuite sur <https://console.cloud.google.com> → « YouTube Data API v3 ».
  Quota gratuit : ~100 recherches YouTube par jour (une recherche Melofinds
  en utilise 3 à 8 ; les résultats sont mis en cache 6 h). Tu peux aussi coller
  ta clé dans ⚙️ Réglages de l'app.
- **Sans clé** : l'app lit directement les pages YouTube. Plus lent, et peut
  casser si YouTube change ses pages.
- **Démo** (prods fictives, pour tester l'interface) :
  ```bash
  npm run demo
  ```

Pour l'ouvrir sur ton téléphone : lance le serveur sur ton PC et ouvre
`http://<ip-de-ton-pc>:3000` depuis le téléphone (même Wi-Fi).

## Tests

```bash
npm test
```

## Organisation du code

```
server.js              serveur HTTP + API /api/search
src/core/license.js    lecture des descriptions → catégorie de licence, titres trompeurs, infos clés
src/core/planner.js    description → ambiances → courants → artistes → requêtes
src/core/genres.js     base de connaissances (courants, artistes US, BPM)
src/core/bpm.js        BPM et tonalité
src/core/tunebat.js    clé / BPM manquants via Tunebat (choix strict du bon morceau)
src/core/filter.js     filtres, tris, recherche dans les descriptions
src/search.js          orchestration de la recherche
src/youtube/           sources : API officielle, pages YouTube, démo
public/                interface (HTML/CSS/JS, sans framework)
```
