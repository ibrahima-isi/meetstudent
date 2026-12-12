import type { Program, School } from '@models/entities';
import type { MediaService } from './media.service';

// Match the catalogue names, since database IDs vary by installation and some codes are null.
const campuses = new Map([
  ['Université Cheikh Anta Diop de Dakar', 'ucad'],
  ['Université Gaston Berger de Saint-Louis', 'ugb'],
  ['Université Iba Der Thiam de Thiès', 'uidt'],
  ['Ecole Polytechnique de Thiès', 'ept'],
  ['Université Amadou Mahtar Mbow', 'uam'],
]);

// More specific disciplines take priority over generic terms such as "gestion".
const subjects: ReadonlyArray<[string, RegExp]> = [
  ['sport', /\bsport|education physique/],
  ['health', /medec|medical|pharma|sante|chirurg|infir|sage.femme|odont|dentair|pediatr|dermat|cardio|patholog|obstet|anesthe|oncolog|clinique|orthop|ophtal|psychi|kinesith|hospital|urolog|radiolog|biomed|sanitaire|paramed|gynec|soins|nutrition|dietet|genetique|veterin|hepato|rhumato|nephro|laryngo|pneumo|maladie|immuno|physiologie|toxicologie|transfusion|medicin|epilept|perinat|vacin|echograph|puericult|geront|parasito|medicam/],
  ['marine', /aquac|peche|halieut|ocean/],
  ['agriculture', /agro|agri|elevage|hortic|animal|vegetal|rural|aliment/],
  ['energy', /energ|solair|photovolt|eolien/],
  ['logistics', /logisti|transport|douane|portuaire|maritime|supply|transit$/],
  ['travel', /touris|hotel|aero|aviation/],
  ['tech', /telecom|reseau|electroni|electri|robotique|objets connect/],
  ['code', /informat|logiciel|numerique|application|web|digital|cyber|full stack|donnees|data|programmation|comput|intelligence artificielle/],
  ['law', /droit|jurid|judicia|notaria|politique|fiscal/],
  ['building', /construct|batiment|civil|architect|urban|travaux publics|topogra|amenagement|conducteur de travaux|geotech|geomatique|hydraulique/],
  ['nature', /environnement|foret|forest|ecolog|biodiv|geogra|durable|territorial|climat|hydro/],
  ['finance', /financ|banq|audit|compt|assurance|bourse|bancair/],
  ['design', /design|graphisme|arts et de la culture|arts plast|infograph|mode et/],
  ['media', /communication|media|journal|audiovis|cinema|photo|spectacle|realisation document/],
  ['math', /math|statisti|actuari|modelisation/],
  ['industry', /automat|industr|mecan|maintenance|production|materiau|electrotech|mecatron|mines|petrol|automobile|minerale|ingenieur|structures metalliques|genie des procedes/],
  ['science', /chimi|biolog|physiq|laboratoire|science de la vie|geolog|biotech|microbio|sciences de la terre|sciences et technologie$/],
  ['business', /gestion|econom|management|marketing|commerce|entrepr|administr|ressources humaines|projet|commercial|affaires|business|qualite|developpement local|secretariat|bureautique|assistanat|evaluation/],
  ['education', /enseign|educat|pedagog|didactique|formation des|professeur/],
];

export function schoolCover(school: School, media: MediaService): string {
  const existing = media.resolveUrl(school.cover) || school.coverImageUrl;
  return existing || `/covers/${campuses.get(school.name) ?? 'campus'}.webp`;
}

export function programCover(program: Program, media: MediaService): string {
  const existing = media.resolveUrl(program.photo) || program.photoImageUrl;
  if (existing) return existing;

  const name = (program.name ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const subject = subjects.find(([, pattern]) => pattern.test(name));
  return `/covers/${subject?.[0] ?? 'books'}.webp`;
}
