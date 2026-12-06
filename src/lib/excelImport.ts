import * as XLSX from 'xlsx';
import { normalizeTeam, TeamId, TeamUser } from '../types/activity.ts';
import {
  Appointment,
  ColumnMappingMemory,
  ImportKind,
  PRODUCT_KEYS,
  ProductAmounts,
  ProductKey,
  R2Dossier,
} from '../types/rdv.ts';
import { addDays } from './rdvLogic.ts';

// ============================================================================
// Champs reconnus dans les fichiers de la console.
// Aucune colonne n'est supposée : l'en-tête réel du fichier est analysé, la
// correspondance est proposée puis confirmée par l'administrateur.
// ============================================================================

export type ImportField =
  | 'mandataire'
  | 'date'
  | 'time'
  | 'client'
  | 'clientFirstName'
  | 'externalId'
  | 'centre'
  | 'arguments'
  | 'products'
  | 'fc_cu'
  | 'fc_per'
  | 'fc_av'
  | 'fc_ade'
  | 'fc_prev';

export interface FieldDef {
  key: ImportField;
  label: string;
  required: boolean;
  synonyms: string[];
  /** Mots qui disqualifient une colonne pour ce champ. */
  exclude?: string[];
}

const COMMON_FIELDS: FieldDef[] = [
  {
    key: 'mandataire',
    label: 'Mandataire',
    required: true,
    synonyms: [
      'mandataire', 'nom mandataire', 'conseiller', 'nom conseiller', 'conseiller commercial',
      'agent', 'commercial', 'collaborateur', 'vendeur', 'utilisateur', 'consultant',
      'charge de clientele', 'attribue a', 'affecte a', 'responsable',
    ],
    exclude: ['id', 'email', 'mail', 'telephone', 'tel'],
  },
  {
    key: 'date',
    label: 'Date du rendez-vous',
    required: true,
    synonyms: [
      'date rdv', 'date du rdv', 'date de rdv', 'date rendez vous', 'date du rendez vous',
      'date r2', 'date du r2', 'date et heure', 'date heure', 'date', 'jour', 'debut', 'date debut',
    ],
    exclude: ['naissance', 'creation', 'saisie', 'modification', 'maj', 'prise', 'pose', 'export', 'import', 'fin'],
  },
  {
    key: 'time',
    label: 'Heure',
    required: false,
    synonyms: ['heure', 'heure rdv', 'heure du rdv', 'heure debut', 'heure de debut', 'horaire', 'creneau'],
    exclude: ['fin', 'creation', 'saisie', 'prise'],
  },
  {
    key: 'client',
    label: 'Nom du client',
    required: false,
    synonyms: [
      'nom client', 'nom du client', 'client', 'client nom', 'prospect', 'nom prospect',
      'contact', 'nom contact', 'nom', 'nom de famille', 'souscripteur',
    ],
    exclude: ['conseiller', 'mandataire', 'agent', 'commercial', 'utilisateur', 'collaborateur', 'prenom', 'fichier', 'id', 'email', 'mail', 'telephone', 'tel', 'adresse'],
  },
  {
    key: 'clientFirstName',
    label: 'Prénom du client',
    required: false,
    synonyms: ['prenom', 'prenom client', 'prenom du client', 'client prenom', 'prenom prospect', 'prenom contact'],
    exclude: ['conseiller', 'mandataire', 'agent', 'commercial', 'utilisateur'],
  },
  {
    key: 'externalId',
    label: 'Identifiant du rendez-vous',
    required: false,
    synonyms: ['id rdv', 'id rendez vous', 'identifiant rdv', 'numero rdv', 'num rdv', 'ref rdv', 'reference rdv', 'id', 'identifiant', 'reference', 'ref'],
    exclude: ['client', 'conseiller', 'mandataire', 'agent'],
  },
  {
    key: 'centre',
    label: 'Centre',
    required: false,
    synonyms: ['centre', 'agence', 'site', 'equipe', 'plateau', 'bureau'],
  },
];

const R2_EXTRA_FIELDS: FieldDef[] = [
  {
    key: 'arguments',
    label: 'Points à argumenter',
    required: false,
    synonyms: [
      'points a argumenter', 'point a argumenter', 'a argumenter', 'argumentaire', 'arguments',
      'argument', 'points', 'points cles', 'besoins', 'commentaire', 'commentaires', 'observations',
      'observation', 'notes', 'remarques',
    ],
  },
  {
    key: 'products',
    label: 'Produits concernés',
    required: false,
    synonyms: ['produits concernes', 'produits', 'produit', 'solutions', 'offres', 'offre'],
    exclude: ['montant'],
  },
  ...PRODUCT_KEYS.map<FieldDef>((k) => ({
    key: `fc_${k}` as ImportField,
    label: `Prévisionnel ${productAliasLabel(k)}`,
    required: false,
    synonyms: productAliases(k),
    exclude: ['signe', 'reel', 'realise', 'date', 'statut'],
  })),
];

function productAliasLabel(k: ProductKey): string {
  return { cu: 'CU', per: 'PER', av: 'Assurance vie', ade: 'ADE', prev: 'Prévoyance' }[k];
}

function productAliases(k: ProductKey): string[] {
  switch (k) {
    case 'cu':
      return ['cu'];
    case 'per':
      return ['per', 'plan epargne retraite'];
    case 'av':
      return ['assurance vie', 'av'];
    case 'ade':
      return ['ade', 'assurance emprunteur', 'assurance des emprunteurs'];
    case 'prev':
      return ['prevoyance', 'prev'];
  }
}

export function getFieldDefs(kind: ImportKind): FieldDef[] {
  if (kind === 'agenda') return COMMON_FIELDS;
  return [
    ...COMMON_FIELDS.map((f) => (f.key === 'date' ? { ...f, required: false } : f)),
    ...R2_EXTRA_FIELDS,
  ];
}

// ============================================================================
// Normalisation
// ============================================================================

export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Nom normalisé, indépendant de l'ordre nom/prénom et des accents. */
export function normalizePersonName(value: unknown): string {
  return normalizeText(value).split(' ').filter(Boolean).sort().join(' ');
}

function containsPhrase(haystackTokens: string[], phrase: string): boolean {
  const p = phrase.split(' ').filter(Boolean);
  if (p.length === 0) return false;
  for (let i = 0; i + p.length <= haystackTokens.length; i++) {
    let ok = true;
    for (let j = 0; j < p.length; j++) {
      if (haystackTokens[i + j] !== p[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

// ============================================================================
// Lecture du classeur
// ============================================================================

export interface SheetData {
  name: string;
  rows: unknown[][];
  /** Numéro de la première ligne lue dans Excel (1-based). */
  firstRowNumber: number;
}

export function readWorkbook(data: ArrayBuffer | Uint8Array): SheetData[] {
  const wb = XLSX.read(data, { type: 'array', cellDates: false });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: '',
      blankrows: true,
    });
    const ref = ws['!ref'];
    const firstRowNumber = ref ? XLSX.utils.decode_range(ref).s.r + 1 : 1;
    return { name, rows, firstRowNumber };
  });
}

function scoreHeader(header: string, def: FieldDef): number {
  const norm = normalizeText(header);
  if (!norm) return 0;
  const tokens = norm.split(' ');
  if (def.exclude?.some((ex) => containsPhrase(tokens, ex))) return 0;
  let best = 0;
  def.synonyms.forEach((syn, idx) => {
    if (norm === syn) best = Math.max(best, 200 - idx);
    else if (containsPhrase(tokens, syn)) best = Math.max(best, 100 - idx - tokens.length);
  });
  return best;
}

/** Repère la ligne d'en-tête parmi les 20 premières lignes. */
export function detectHeaderRow(rows: unknown[][], kind: ImportKind): number {
  const defs = getFieldDefs(kind);
  let bestIdx = 0;
  let bestScore = -1;
  const max = Math.min(rows.length, 20);
  for (let i = 0; i < max; i++) {
    const cells = rows[i] ?? [];
    let hits = 0;
    for (const cell of cells) {
      if (typeof cell !== 'string') continue;
      if (defs.some((d) => scoreHeader(cell, d) > 0)) hits++;
    }
    if (hits > bestScore) {
      bestScore = hits;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export interface SheetTable {
  headerRowIndex: number;
  headers: string[];
  dataRows: unknown[][];
  /** Numéro de ligne Excel de chaque ligne de données. */
  rowNumbers: number[];
}

export function extractTable(
  rows: unknown[][],
  headerRowIndex: number,
  firstRowNumber = 1
): SheetTable {
  const rawHeaders = rows[headerRowIndex] ?? [];
  const width = Math.max(
    rawHeaders.length,
    ...rows.slice(headerRowIndex + 1).map((r) => r.length),
    0
  );
  const seen = new Map<string, number>();
  const headers: string[] = [];
  for (let i = 0; i < width; i++) {
    let h = String(rawHeaders[i] ?? '').replace(/\s+/g, ' ').trim();
    if (!h) h = `Colonne ${i + 1}`;
    const count = seen.get(h) ?? 0;
    seen.set(h, count + 1);
    headers.push(count === 0 ? h : `${h} (${count + 1})`);
  }
  const dataRows: unknown[][] = [];
  const rowNumbers: number[] = [];
  rows.forEach((r, i) => {
    if (i <= headerRowIndex) return;
    if (!r.some((c) => String(c ?? '').trim() !== '')) return;
    dataRows.push(r);
    rowNumbers.push(firstRowNumber + i);
  });
  return { headerRowIndex, headers, dataRows, rowNumbers };
}

export type ColumnMapping = Partial<Record<ImportField, string>>;

/** Proposition automatique : chaque colonne n'est attribuée qu'à un seul champ. */
export function autoDetectMapping(headers: string[], kind: ImportKind): ColumnMapping {
  const defs = getFieldDefs(kind);
  const candidates: Array<{ field: ImportField; header: string; score: number }> = [];
  for (const def of defs) {
    for (const h of headers) {
      const s = scoreHeader(h, def);
      if (s > 0) candidates.push({ field: def.key, header: h, score: s });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const mapping: ColumnMapping = {};
  const usedHeaders = new Set<string>();
  for (const c of candidates) {
    if (mapping[c.field] || usedHeaders.has(c.header)) continue;
    mapping[c.field] = c.header;
    usedHeaders.add(c.header);
  }
  return mapping;
}

export interface MappingCheck {
  ok: boolean;
  /** Colonnes mémorisées absentes du nouveau fichier. */
  missingHeaders: string[];
  /** Champs obligatoires non associés. */
  missingRequired: string[];
}

export function checkMapping(
  mapping: ColumnMapping,
  headers: string[],
  kind: ImportKind
): MappingCheck {
  const headerSet = new Set(headers);
  const missingHeaders = Object.values(mapping).filter(
    (h): h is string => Boolean(h) && !headerSet.has(h as string)
  );
  const defs = getFieldDefs(kind);
  const missingRequired = defs
    .filter((d) => d.required && !mapping[d.key])
    .map((d) => d.label);
  if (kind === 'r2' && !mapping.client && !mapping.date) {
    missingRequired.push('Nom du client ou date du R2');
  }
  return {
    ok: missingHeaders.length === 0 && missingRequired.length === 0,
    missingHeaders,
    missingRequired,
  };
}

/**
 * Compare la correspondance mémorisée aux colonnes du nouveau fichier.
 * Retourne les colonnes mémorisées qui ont disparu (structure modifiée).
 */
export function detectStructureChange(
  saved: ColumnMappingMemory | null,
  headers: string[]
): string[] {
  if (!saved) return [];
  const headerSet = new Set(headers);
  return Object.values(saved.mapping).filter((h) => h && !headerSet.has(h));
}

// ============================================================================
// Conversion des cellules
// ============================================================================

const MONTHS_FR: Record<string, number> = {
  janvier: 1, janv: 1, jan: 1, fevrier: 2, fevr: 2, fev: 2, mars: 3, mar: 3, avril: 4, avr: 4,
  mai: 5, juin: 6, juillet: 7, juil: 7, aout: 8, septembre: 9, sept: 9, sep: 9,
  octobre: 10, oct: 10, novembre: 11, nov: 11, decembre: 12, dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function validYmd(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const dim = new Date(y, m, 0).getDate();
  if (d > dim) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** Numéro de série Excel -> date ISO + heure (si partie décimale). */
export function excelSerialToParts(serial: number): { date: string | null; time: string } {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return { date: null, time: '' };
  const days = Math.floor(serial);
  const base = Date.UTC(1899, 11, 30);
  const d = new Date(base + days * 86400000);
  const date = validYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  const frac = serial - days;
  return { date, time: frac > 1e-6 ? fractionToTime(frac) : '' };
}

function fractionToTime(frac: number): string {
  const totalMinutes = Math.round(frac * 24 * 60);
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function parseTimeString(s: string): string {
  const m = s.match(/(\d{1,2})\s*(?:h|:)\s*(\d{2})?(?:\s*:\s*\d{2})?/i);
  if (!m) return '';
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return '';
  return `${pad2(h)}:${pad2(min)}`;
}

/** Lit une date (et éventuellement une heure) depuis une cellule. */
export function parseDateCell(value: unknown): { date: string | null; time: string } {
  if (value === null || value === undefined || value === '') return { date: null, time: '' };
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return {
      date: validYmd(value.getFullYear(), value.getMonth() + 1, value.getDate()),
      time:
        value.getHours() || value.getMinutes()
          ? `${pad2(value.getHours())}:${pad2(value.getMinutes())}`
          : '',
    };
  }
  if (typeof value === 'number') return excelSerialToParts(value);
  const s = String(value).trim();
  if (!s) return { date: null, time: '' };
  if (/^\d+(\.\d+)?$/.test(s)) return excelSerialToParts(Number(s));

  // ISO : 2026-12-11 ou 2026-12-11T14:30
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(.+))?/);
  if (m) {
    return {
      date: validYmd(Number(m[1]), Number(m[2]), Number(m[3])),
      time: m[4] ? parseTimeString(m[4]) : '',
    };
  }
  // Français : 11/12/2026, 11-12-26, 11.12.2026 (+ heure éventuelle)
  m = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\D+(.+))?/);
  if (m) {
    let y = Number(m[3]);
    if (m[3].length === 2) y += 2000;
    return {
      date: validYmd(y, Number(m[2]), Number(m[1])),
      time: m[4] ? parseTimeString(m[4]) : '',
    };
  }
  // Texte : « vendredi 11 décembre 2026 à 14h30 »
  const norm = normalizeText(s);
  m = norm.match(/(\d{1,2}) ([a-z]+) (\d{4})(?: (.+))?/);
  if (m && MONTHS_FR[m[2]]) {
    return {
      date: validYmd(Number(m[3]), MONTHS_FR[m[2]], Number(m[1])),
      time: m[4] ? parseTimeString(s.slice(s.search(/\d{1,2}\s*[h:]/i))) : '',
    };
  }
  return { date: null, time: '' };
}

export function parseTimeCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${pad2(value.getHours())}:${pad2(value.getMinutes())}`;
  }
  if (typeof value === 'number') {
    if (value >= 0 && value < 1) return fractionToTime(value);
    if (value >= 20000) return excelSerialToParts(value).time;
    return '';
  }
  return parseTimeString(String(value));
}

/** Montant en euros. null si la cellule est vide ; NaN si illisible. */
export function parseAmountCell(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  let s = String(value).trim();
  if (!s || s === '-' || s === '–') return null;
  s = s.replace(/[\s  ]/g, '').replace(/€|eur(os?)?/gi, '');
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

function cellText(value: unknown, max: number): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

// ============================================================================
// Lecture des lignes
// ============================================================================

export interface ParsedRow {
  rowNumber: number; // numéro de ligne dans Excel (1-based)
  agentName: string;
  date: string; // '' si inconnue
  time: string;
  clientName: string;
  externalId: string;
  centre: string;
  arguments: string;
  productsText: string;
  forecast: ProductAmounts;
  errors: string[];
  warnings: string[];
}

export function parseRows(
  table: SheetTable,
  mapping: ColumnMapping,
  kind: ImportKind,
  team: TeamId
): ParsedRow[] {
  const idx = (field: ImportField): number => {
    const h = mapping[field];
    return h ? table.headers.indexOf(h) : -1;
  };
  const col = {
    mandataire: idx('mandataire'),
    date: idx('date'),
    time: idx('time'),
    client: idx('client'),
    clientFirstName: idx('clientFirstName'),
    externalId: idx('externalId'),
    centre: idx('centre'),
    arguments: idx('arguments'),
    products: idx('products'),
  };
  const get = (row: unknown[], i: number): unknown => (i >= 0 ? row[i] : undefined);

  return table.dataRows.map((row, i) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const rowNumber = table.rowNumbers[i] ?? table.headerRowIndex + 2 + i;

    const agentName = cellText(get(row, col.mandataire), 100);
    if (!agentName) errors.push('Mandataire manquant');

    let date = '';
    let time = '';
    if (col.date >= 0) {
      const raw = get(row, col.date);
      const parsed = parseDateCell(raw);
      if (parsed.date) {
        date = parsed.date;
        time = parsed.time;
      } else if (cellText(raw, 50)) {
        errors.push(`Date illisible : « ${cellText(raw, 40)} »`);
      } else if (kind === 'agenda') {
        errors.push('Date manquante');
      } else {
        warnings.push('Date du R2 absente');
      }
    }
    if (col.time >= 0) {
      const raw = get(row, col.time);
      const t = parseTimeCell(raw);
      if (t) time = t;
      else if (cellText(raw, 20)) warnings.push(`Heure illisible : « ${cellText(raw, 20)} »`);
    }

    const last = cellText(get(row, col.client), 80);
    const first = cellText(get(row, col.clientFirstName), 60);
    const clientName = [last, first].filter(Boolean).join(' ').slice(0, 120);
    if (!clientName && (col.client >= 0 || col.clientFirstName >= 0)) {
      warnings.push('Nom du client absent');
    }

    const externalId = cellText(get(row, col.externalId), 80);
    const centre = cellText(get(row, col.centre), 60);
    if (centre) {
      const n = normalizeText(centre);
      const other: TeamId = team === 'rouen' ? 'tours' : 'rouen';
      if (n.includes(other) && !n.includes(team)) {
        errors.push(`Ligne du centre « ${centre} » : hors du centre importé`);
      }
    }

    const forecast: ProductAmounts = {};
    if (kind === 'r2') {
      for (const key of PRODUCT_KEYS) {
        const c = idx(`fc_${key}` as ImportField);
        if (c < 0) continue;
        const amount = parseAmountCell(row[c]);
        if (amount === null) continue;
        if (Number.isNaN(amount)) {
          warnings.push(`Montant ${productAliasLabel(key)} illisible : « ${cellText(row[c], 30)} »`);
        } else if (amount < 0) {
          warnings.push(`Montant ${productAliasLabel(key)} négatif ignoré`);
        } else {
          forecast[key] = Math.round(amount * 100) / 100;
        }
      }
      if (!clientName && !date) errors.push('Ni client ni date : R2 impossible à identifier');
    }

    return {
      rowNumber,
      agentName,
      date,
      time,
      clientName,
      externalId,
      centre,
      arguments: kind === 'r2' ? cellText(get(row, col.arguments), 3000) : '',
      productsText: kind === 'r2' ? cellText(get(row, col.products), 500) : '',
      forecast,
      errors,
      warnings,
    };
  });
}

// ============================================================================
// Association des mandataires
// ============================================================================

export interface AgentMatch {
  uid: string | null;
  how: 'alias' | 'exact' | 'none' | 'ambiguous';
  /** Comptes proches, à confirmer par l'administrateur. */
  suggestions: string[];
  /** Le compte trouvé appartient à l'autre centre. */
  otherTeam: boolean;
}

export function matchAgent(
  rawName: string,
  users: TeamUser[],
  aliases: Record<string, string>,
  team: TeamId
): AgentMatch {
  const key = normalizePersonName(rawName);
  const mandataires = users.filter((u) => u.role === 'mandataire' || u.role === 'admin');
  if (!key) return { uid: null, how: 'none', suggestions: [], otherTeam: false };

  const aliasUid = aliases[key];
  if (aliasUid && mandataires.some((u) => u.uid === aliasUid)) {
    const u = mandataires.find((x) => x.uid === aliasUid)!;
    return { uid: aliasUid, how: 'alias', suggestions: [], otherTeam: normalizeTeam(u.team) !== team };
  }

  const exact = mandataires.filter((u) => normalizePersonName(u.fullName) === key);
  const exactTeam = exact.filter((u) => normalizeTeam(u.team) === team);
  if (exactTeam.length === 1) {
    return { uid: exactTeam[0].uid, how: 'exact', suggestions: [], otherTeam: false };
  }
  if (exactTeam.length > 1 || exact.length > 1) {
    return { uid: null, how: 'ambiguous', suggestions: (exactTeam.length ? exactTeam : exact).map((u) => u.uid), otherTeam: false };
  }
  if (exact.length === 1) {
    // Même nom mais autre centre : à confirmer.
    return { uid: null, how: 'none', suggestions: [exact[0].uid], otherTeam: true };
  }

  // Suggestions : nom de famille commun ou initiale du prénom.
  const tokens = key.split(' ').filter((t) => t.length > 1);
  const suggestions = mandataires
    .filter((u) => {
      const ut = normalizePersonName(u.fullName).split(' ');
      return tokens.some((t) => ut.includes(t));
    })
    .sort((a, b) => Number(normalizeTeam(b.team) === team) - Number(normalizeTeam(a.team) === team))
    .slice(0, 4)
    .map((u) => u.uid);
  return { uid: null, how: 'none', suggestions, otherTeam: false };
}

// ============================================================================
// Planification : création, mise à jour, doublons
// ============================================================================

export type PlanAction = 'create' | 'update' | 'unchanged' | 'doubt' | 'error' | 'skip';
export type DoubtDecision = 'update' | 'create' | 'skip';

export interface PlannedRow {
  row: ParsedRow;
  ownerUid: string | null;
  action: PlanAction;
  existingId: string;
  reason: string;
  changes: string[];
  /** Décision par défaut pour un doublon potentiel (modifiable par l'administrateur). */
  decision: DoubtDecision;
  /** Rendez-vous de l'agenda à relier (import R2). */
  linkAppointmentId: string;
}

const NEAR_DAYS = 21;

function normClient(s: string): string {
  return normalizePersonName(s);
}

function isNear(a: string, b: string, days = NEAR_DAYS): boolean {
  if (!a || !b) return false;
  return a >= addDays(b, -days) && a <= addDays(b, days);
}

export function planAgendaImport(
  rows: Array<{ row: ParsedRow; ownerUid: string | null }>,
  existing: Appointment[]
): PlannedRow[] {
  const claimed = new Set<string>();
  const seenInFile = new Set<string>();

  return rows.map(({ row, ownerUid }) => {
    const base: PlannedRow = {
      row,
      ownerUid,
      action: 'create',
      existingId: '',
      reason: '',
      changes: [],
      decision: 'create',
      linkAppointmentId: '',
    };
    if (row.errors.length > 0) return { ...base, action: 'error', reason: row.errors.join(' · ') };
    if (!ownerUid) return { ...base, action: 'error', reason: 'Mandataire non associé à un compte' };

    const client = normClient(row.clientName);
    const fileKey = [ownerUid, row.date, row.time, client, row.externalId].join('|');
    if (seenInFile.has(fileKey)) {
      return { ...base, action: 'skip', reason: 'Ligne en double dans le fichier' };
    }
    seenInFile.add(fileKey);

    const mine = existing.filter((a) => a.ownerUid === ownerUid && !claimed.has(a.id));

    const diffOf = (a: Appointment): string[] => {
      const ch: string[] = [];
      if (a.date !== row.date) ch.push(`date ${a.date} → ${row.date}`);
      if (row.time && a.time !== row.time) ch.push(`heure ${a.time || '—'} → ${row.time}`);
      if (row.clientName && normClient(a.clientName) !== normClient(row.clientName)) ch.push(`client « ${a.clientName || '—'} » → « ${row.clientName} »`);
      if (row.externalId && a.externalId !== row.externalId) ch.push('identifiant console');
      if (!a.imported) ch.push('rattaché à la console (compte comme posé)');
      return ch;
    };
    const matched = (a: Appointment, certain: boolean, reason: string): PlannedRow => {
      claimed.add(a.id);
      const changes = diffOf(a);
      const hasResult = a.status !== 'a_venir';
      if (!certain || (hasResult && a.date !== row.date)) {
        return {
          ...base,
          action: 'doubt',
          existingId: a.id,
          changes,
          decision: 'update',
          reason: hasResult && a.date !== row.date
            ? `${reason} — résultat déjà saisi, la date diffère`
            : reason,
        };
      }
      if (changes.length === 0) return { ...base, action: 'unchanged', existingId: a.id, reason };
      return { ...base, action: 'update', existingId: a.id, changes, decision: 'update', reason };
    };

    // 1. Identifiant console
    if (row.externalId) {
      const byId = mine.find((a) => a.externalId === row.externalId);
      if (byId) return matched(byId, true, 'Même identifiant console');
    }
    // 2. Même client, même date
    if (client) {
      const sameDay = mine.filter((a) => a.date === row.date && normClient(a.clientName) === client);
      if (sameDay.length >= 1) {
        const exactTime = sameDay.find((a) => !row.time || !a.time || a.time === row.time);
        return matched(exactTime ?? sameDay[0], true, 'Même client, même date');
      }
      // 3. Même client, date proche : probable report
      const near = mine
        .filter((a) => normClient(a.clientName) === client && isNear(a.date, row.date) && !(row.externalId && a.externalId && a.externalId !== row.externalId))
        .sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(row.date)) - Math.abs(Date.parse(b.date) - Date.parse(row.date)));
      if (near.length > 0) {
        return matched(near[0], false, `Même client déjà prévu le ${near[0].date} : déplacement probable`);
      }
      // Rendez-vous sans client le même jour, même heure : à confirmer
      const anonymous = mine.find((a) => a.date === row.date && !a.clientName && row.time && a.time === row.time);
      if (anonymous) return matched(anonymous, false, 'Même jour, même heure (client absent de l\'existant)');
      return base;
    }
    // 4. Sans nom de client
    if (row.time) {
      const sameSlot = mine.find((a) => a.date === row.date && a.time === row.time);
      if (sameSlot) {
        return matched(sameSlot, !sameSlot.clientName, sameSlot.clientName ? 'Même créneau, client différent possible' : 'Même jour, même heure');
      }
      return base;
    }
    const sameDayNoClient = mine.filter((a) => a.date === row.date && !a.time && !a.clientName);
    if (sameDayNoClient.length > 0) {
      return matched(sameDayNoClient[0], false, 'Rendez-vous sans client ni heure déjà présent ce jour-là');
    }
    return base;
  });
}

export function planR2Import(
  rows: Array<{ row: ParsedRow; ownerUid: string | null }>,
  existing: R2Dossier[],
  appointments: Appointment[]
): PlannedRow[] {
  const claimed = new Set<string>();
  const seenInFile = new Set<string>();

  return rows.map(({ row, ownerUid }) => {
    const base: PlannedRow = {
      row,
      ownerUid,
      action: 'create',
      existingId: '',
      reason: '',
      changes: [],
      decision: 'create',
      linkAppointmentId: '',
    };
    if (row.errors.length > 0) return { ...base, action: 'error', reason: row.errors.join(' · ') };
    if (!ownerUid) return { ...base, action: 'error', reason: 'Mandataire non associé à un compte' };

    const client = normClient(row.clientName);
    const fileKey = [ownerUid, row.date, client, row.externalId].join('|');
    if (seenInFile.has(fileKey)) return { ...base, action: 'skip', reason: 'Ligne en double dans le fichier' };
    seenInFile.add(fileKey);

    // Rendez-vous de l'agenda correspondant (même client, même date)
    const appt = client && row.date
      ? appointments.find((a) => a.ownerUid === ownerUid && a.date === row.date && normClient(a.clientName) === client)
      : undefined;
    const linkAppointmentId = appt?.id ?? '';

    const mine = existing.filter((d) => d.ownerUid === ownerUid && !claimed.has(d.id));
    const diffOf = (d: R2Dossier): string[] => {
      const ch: string[] = [];
      if (row.date && d.r2Date !== row.date) ch.push(`date ${d.r2Date || '—'} → ${row.date}`);
      if (row.time && d.r2Time !== row.time) ch.push(`heure ${d.r2Time || '—'} → ${row.time}`);
      if (row.clientName && normClient(d.clientName) !== normClient(row.clientName)) ch.push('nom du client');
      if (row.arguments && d.arguments !== row.arguments) ch.push('points à argumenter');
      if (row.productsText && d.productsText !== row.productsText) ch.push('produits concernés');
      for (const k of PRODUCT_KEYS) {
        if (typeof row.forecast[k] === 'number' && d.forecast[k] !== row.forecast[k]) {
          ch.push(`prévisionnel ${productAliasLabel(k)}`);
        }
      }
      if (row.externalId && d.externalId !== row.externalId) ch.push('identifiant console');
      if (linkAppointmentId && !d.appointmentId) ch.push('lien avec l\'agenda');
      return ch;
    };
    const matched = (d: R2Dossier, certain: boolean, reason: string): PlannedRow => {
      claimed.add(d.id);
      const changes = diffOf(d);
      if (!certain) return { ...base, action: 'doubt', existingId: d.id, changes, decision: 'update', reason, linkAppointmentId };
      if (changes.length === 0) return { ...base, action: 'unchanged', existingId: d.id, reason, linkAppointmentId };
      return { ...base, action: 'update', existingId: d.id, changes, decision: 'update', reason, linkAppointmentId };
    };

    if (row.externalId) {
      const byId = mine.find((d) => d.externalId === row.externalId);
      if (byId) return matched(byId, true, 'Même identifiant console');
    }
    if (client) {
      const sameClient = mine.filter((d) => normClient(d.clientName) === client);
      const sameDate = sameClient.find((d) => !row.date || !d.r2Date || d.r2Date === row.date);
      if (sameDate) return matched(sameDate, true, 'Même client, même R2');
      const near = sameClient.find((d) => isNear(d.r2Date, row.date, 45));
      if (near) return matched(near, false, `Même client, R2 prévu le ${near.r2Date} : report probable`);
      return { ...base, linkAppointmentId };
    }
    // Sans client : même date et même heure
    const slot = mine.find((d) => d.r2Date === row.date && row.time && d.r2Time === row.time);
    if (slot) return matched(slot, false, 'Même date et heure, client inconnu');
    return { ...base, linkAppointmentId };
  });
}

export interface PlanSummary {
  total: number;
  create: number;
  update: number;
  unchanged: number;
  doubt: number;
  error: number;
  skip: number;
}

export function summarizePlan(plan: PlannedRow[]): PlanSummary {
  const s: PlanSummary = { total: plan.length, create: 0, update: 0, unchanged: 0, doubt: 0, error: 0, skip: 0 };
  for (const p of plan) s[p.action]++;
  return s;
}

/** Dates min/max des lignes valides (pour charger l'existant à comparer). */
export function getRowsDateRange(rows: ParsedRow[]): { min: string; max: string } | null {
  const dates = rows.map((r) => r.date).filter(Boolean).sort();
  if (dates.length === 0) return null;
  return { min: dates[0], max: dates[dates.length - 1] };
}
