// Génère src/core/rimeicons.js : les silhouettes du mode Train (icônes Lucide, licence ISC)
// et les mots qui les font apparaître (« arbre » → l'arbre, « oiseau » → l'oiseau…).
//
//   npm pack lucide-static && tar xzf lucide-static-*.tgz
//   node scripts/build-rimeicons.mjs chemin/vers/package
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) { console.error('usage : node scripts/build-rimeicons.mjs <dossier lucide-static>'); process.exit(1); }

// icône → mots (formes de base ; le pluriel en -s/-x est reconnu tout seul)
const MAP = {
  'tree-deciduous': 'arbre arbres chêne forêt branche racine feuillage bois saule platane',
  'tree-pine': 'sapin pin noël',
  'tree-palm': 'palmier île plage tropiques',
  leaf: 'feuille automne',
  sprout: 'graine germe pousse racines',
  flower: 'fleur jardin printemps pétale bouquet',
  rose: 'rose roses',
  bird: 'oiseau corbeau aigle colombe pigeon moineau corneille hirondelle vol envol ailes aile',
  feather: 'plume légèreté',
  'person-standing': 'mec homme gars frère type bonhomme silhouette inconnu passant soldat voisin pote ami poto keum',
  baby: 'bébé enfant gamin môme gosse petit enfance',
  skull: 'crâne mort mortel tombe cimetière squelette',
  ghost: 'fantôme spectre esprit âme hantise',
  moon: 'lune nuit minuit nocturne',
  'moon-star': 'rêve rêves songe',
  sun: 'soleil été lumière aube midi chaleur',
  sunrise: 'matin lever aurore',
  sunset: 'coucher crépuscule soir',
  star: 'étoile star célébrité gloire',
  sparkles: 'magie paillettes éclat',
  cloud: 'nuage ciel brume',
  'cloud-rain': 'pluie averse larme larmes pleurs',
  'cloud-lightning': 'orage tempête tonnerre foudre',
  zap: 'éclair électricité courant',
  snowflake: 'neige hiver flocon glace froid',
  droplet: 'goutte eau sang sueur',
  wind: 'vent souffle',
  tornado: 'tornade tourbillon cyclone ouragan',
  volcano: 'volcan lave éruption',
  waves: 'vague vagues mer océan marée houle',
  sailboat: 'voilier bateau barque',
  ship: 'navire paquebot naufrage',
  anchor: 'ancre port marin',
  plane: 'avion vol aéroport',
  'train-front': 'train métro gare rails wagon',
  car: 'voiture caisse bolide auto bagnole',
  motorbike: 'moto bécane',
  bike: 'vélo bicyclette',
  helicopter: 'hélicoptère',
  rocket: 'fusée espace décollage',
  heart: 'cœur amour cœurs passion tendresse',
  'heart-crack': 'rupture chagrin brisé peine',
  crown: 'couronne roi reine trône royaume prince princesse empire',
  flame: 'feu flamme flammes incendie brasier braise',
  link: 'chaîne chaînes maillon lien',
  lock: 'cadenas prison cellule serrure barreaux',
  'key-round': 'clé clef',
  smartphone: 'téléphone portable phone écran appel',
  banknote: 'argent billet billets fric oseille thune liasse cash',
  coins: 'pièce pièces monnaie',
  gem: 'diamant bijou joyau cristal',
  wallet: 'portefeuille',
  dog: 'chien chiot',
  cat: 'chat chaton',
  rabbit: 'lapin',
  fish: 'poisson requin',
  snail: 'escargot lenteur',
  turtle: 'tortue',
  rat: 'rat souris',
  bug: 'insecte cafard',
  clock: 'horloge heure heures temps minute aiguille',
  hourglass: 'sablier attente',
  watch: 'montre poignet',
  mic: 'micro micros',
  'mic-vocal': 'rappeur chanteur voix',
  music: 'musique mélodie note son',
  headphones: 'casque écouteurs',
  'gamepad-2': 'manette jeu console joueur',
  'ferris-wheel': 'manège fête foraine',
  'dice-5': 'dé dés hasard chance',
  house: 'maison foyer toit',
  'building-2': 'immeuble tour bâtiment cité ville quartier béton building',
  castle: 'château forteresse',
  church: 'église chapelle prière',
  cross: 'croix',
  route: 'route chemin rue autoroute destin',
  footprints: 'pas trace traces marche',
  mountain: 'montagne sommet cime falaise',
  globe: 'monde planète terre',
  map: 'carte',
  compass: 'boussole direction',
  tent: 'tente camp',
  eye: 'œil yeux regard vue',
  hand: 'main mains paume',
  brain: 'cerveau esprit tête pensée',
  sword: 'épée lame glaive',
  shield: 'bouclier protection armure',
  target: 'cible',
  trophy: 'trophée victoire coupe champion médaille',
  umbrella: 'parapluie',
  guitar: 'guitare',
  'pen-tool': 'stylo plume encre',
  'book-open': 'livre page pages histoire roman',
  mail: 'lettre courrier enveloppe',
  wine: 'vin verre ivresse',
  martini: 'cocktail',
  beer: 'bière',
  coffee: 'café tasse',
  cigarette: 'cigarette clope fumée',
  pill: 'pilule médicament cachet',
  bone: 'os',
  flag: 'drapeau',
  bomb: 'bombe explosion',
  drama: 'masque théâtre',
  'door-open': 'porte sortie',
  glasses: 'lunettes',
  dumbbell: 'muscle haltère salle',
  scale: 'balance justice',
  gavel: 'juge tribunal procès verdict',
  siren: 'sirène gyrophare police',
  ambulance: 'ambulance urgence',
  bus: 'bus',
  bell: 'cloche',
  tv: 'télé télévision',
  camera: 'photo appareil',
  film: 'film cinéma',
  apple: 'pomme',
  cherry: 'cerise',
  cake: 'gâteau anniversaire',
  gift: 'cadeau',
  lightbulb: 'idée ampoule',
  axe: 'hache',
  hammer: 'marteau',
  thermometer: 'fièvre température',
  bed: 'lit sommeil',
  spade: 'pique',
  diamond: 'carreau',
};

const svgInner = (name) => {
  const s = readFileSync(join(dir, 'icons', `${name}.svg`), 'utf8');
  return s.slice(s.indexOf('>', s.indexOf('<svg')) + 1, s.lastIndexOf('</svg>')).replace(/\s+/g, ' ').replace(/ \/>/g, '/>').trim();
};
const icons = {};
const words = {};
for (const [name, list] of Object.entries(MAP)) {
  icons[name] = svgInner(name);
  for (const w of list.split(/\s+/)) if (w && !words[w]) words[w] = name;
}
const license = readFileSync(join(dir, 'LICENSE'), 'utf8').split('\n').slice(0, 16).join('\n// ');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
writeFileSync(join(ROOT, 'src/core/rimeicons.js'), `// Silhouettes du mode Train — GÉNÉRÉ par scripts/build-rimeicons.mjs, ne pas modifier à la main.
// Dessins : Lucide (https://lucide.dev), licence ISC :
// ${license}

export const RIME_ICONS = ${JSON.stringify(icons)};
export const RIME_ICON_WORDS = ${JSON.stringify(words)};
`);
console.log(`${Object.keys(icons).length} silhouettes, ${Object.keys(words).length} mots`);
