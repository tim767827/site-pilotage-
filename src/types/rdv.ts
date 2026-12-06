import { TeamId } from './activity.ts';

// ============================================================================
// AGENDA & SUIVI DES RENDEZ-VOUS / SUIVI DES R2
// Modèle commun aux centres de Rouen et de Tours : chaque document porte
// `team`, `ownerUid` et une période (semaine vendredi → jeudi).
// ============================================================================

/** Objectif hebdomadaire de rendez-vous posés par mandataire. */
export const RDV_WEEKLY_TARGET = 20;

/** Durée de conservation avant proposition d'archivage (mois). */
export const RETENTION_MONTHS = 12;

export type ProductKey = 'cu' | 'per' | 'av' | 'ade' | 'prev';

export const PRODUCTS: Array<{ key: ProductKey; label: string }> = [
  { key: 'cu', label: 'CU' },
  { key: 'per', label: 'PER' },
  { key: 'av', label: 'Assurance vie' },
  { key: 'ade', label: 'ADE' },
  { key: 'prev', label: 'Prévoyance' },
];

export const PRODUCT_KEYS: ProductKey[] = PRODUCTS.map((p) => p.key);

export function getProductLabel(key: ProductKey): string {
  return PRODUCTS.find((p) => p.key === key)?.label ?? key;
}

/** Montants par produit. Une clé absente = donnée inconnue (jamais 0 implicite). */
export type ProductAmounts = Partial<Record<ProductKey, number>>;

// ---------------------------------------------------------------------------
// Rendez-vous (agenda)
// ---------------------------------------------------------------------------

export type AppointmentStatus = 'a_venir' | 'fait' | 'non_fait';

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  a_venir: 'À venir',
  fait: 'Fait',
  non_fait: 'Non fait',
};

/** Origine d'un rendez-vous. Seul l'import administrateur compte comme « posé ». */
export type AppointmentSource = 'import' | 'r2_from_r1' | 'r3_from_r2' | 'report';

export type AppointmentKind = '' | 'r1' | 'r2' | 'r3';

export type NotHeldReason = 'absent' | 'annulation' | 'report' | 'autre';

export const NOT_HELD_REASON_LABELS: Record<NotHeldReason, string> = {
  absent: 'Client absent',
  annulation: 'Annulation',
  report: 'Report',
  autre: 'Autre',
};

export type YesNo = '' | 'oui' | 'non';

/** Résultat saisi par le mandataire (ou corrigé par l'administrateur). */
export interface AppointmentResult {
  held: '' | 'fait' | 'non_fait';
  notHeldReason: '' | NotHeldReason;
  notHeldComment: string;
  /** Nouvelle date en cas de report. */
  reportDate: string;
  reportAppointmentId: string;
  rdvType: '' | 'r1' | 'r2' | 'r3';
  /** R1 : un R2 a-t-il été fixé ? */
  r2Fixed: YesNo;
  r2Date: string;
  r2Time: string;
  r2AppointmentId: string;
  /** R2 / R3 : dossier de suivi R2 associé (signatures). */
  dossierId: string;
  comment: string;
}

export const EMPTY_RESULT: AppointmentResult = {
  held: '',
  notHeldReason: '',
  notHeldComment: '',
  reportDate: '',
  reportAppointmentId: '',
  rdvType: '',
  r2Fixed: '',
  r2Date: '',
  r2Time: '',
  r2AppointmentId: '',
  dossierId: '',
  comment: '',
};

export interface DateChange {
  /** Ancienne date (YYYY-MM-DD) */
  fromDate: string;
  fromTime: string;
  toDate: string;
  toTime: string;
  /** ISO datetime du changement */
  changedAt: string;
  byName: string;
  origin: 'import' | 'mandataire' | 'admin';
}

export interface Appointment {
  id: string;
  ownerUid: string;
  ownerName: string;
  team: TeamId;
  date: string; // YYYY-MM-DD
  time: string; // '' ou HH:MM
  clientName: string; // '' si absent du fichier
  /** Vendredi ouvrant la semaine de suivi (YYYY-MM-DD). */
  periodStart: string;
  monthKey: string;
  source: AppointmentSource;
  /** true si le rendez-vous figure dans un import de la console (compte comme « posé »). */
  imported: boolean;
  kind: AppointmentKind;
  /** Identifiant fourni par la console, si le fichier en contient un. */
  externalId: string;
  importId: string;
  parentAppointmentId: string;
  dossierId: string;
  status: AppointmentStatus;
  result: AppointmentResult;
  dateHistory: DateChange[];
  lastAuditId: string;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// ---------------------------------------------------------------------------
// Dossiers R2 (suivi des R2)
// ---------------------------------------------------------------------------

export type R2Status =
  | 'a_traiter'
  | 'rdv_realise'
  | 'vente_realisee'
  | 'vente_partielle'
  | 'non_vendu'
  | 'a_reprogrammer';

export const R2_STATUS_LABELS: Record<R2Status, string> = {
  a_traiter: 'À traiter',
  rdv_realise: 'Rendez-vous réalisé',
  vente_realisee: 'Vente réalisée',
  vente_partielle: 'Vente partielle',
  non_vendu: 'Non vendu',
  a_reprogrammer: 'À reprogrammer',
};

export const R2_STATUSES = Object.keys(R2_STATUS_LABELS) as R2Status[];

export type SignatureStatus = '' | 'signe' | 'reporte' | 'annule' | 'a_signer';

export const SIGNATURE_STATUS_LABELS: Record<Exclude<SignatureStatus, ''>, string> = {
  signe: 'Signé',
  a_signer: 'À signer',
  reporte: 'Reporté',
  annule: 'Annulé',
};

export interface ProductSignature {
  status: SignatureStatus;
  /** Montant réellement signé (uniquement si status = signe). */
  amount: number | null;
  /** Date prévue en cas de report. */
  plannedDate: string;
  /** Date de signature effective. */
  signedDate: string;
}

export type ProductSignatures = Partial<Record<ProductKey, ProductSignature>>;

export type DossierSource = 'import' | 'r1' | 'agenda';

export interface R2Dossier {
  id: string;
  ownerUid: string;
  ownerName: string;
  team: TeamId;
  clientName: string;
  r2Date: string; // '' si inconnue
  r2Time: string;
  /** Date de référence toujours renseignée (r2Date ou début de période d'import). */
  refDate: string;
  periodStart: string;
  source: DossierSource;
  importId: string;
  externalId: string;
  /** Champs importés — jamais modifiables par le mandataire. */
  arguments: string;
  productsText: string;
  forecast: ProductAmounts;
  /** Champs saisis par le mandataire. */
  status: R2Status;
  signatures: ProductSignatures;
  fmrSigned: YesNo;
  remainingSignatures: YesNo;
  r3Fixed: YesNo;
  r3Date: string;
  r3AppointmentId: string;
  appointmentId: string;
  r1AppointmentId: string;
  comment: string;
  dateHistory: DateChange[];
  lastAuditId: string;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// ---------------------------------------------------------------------------
// Imports, journal, paramètres
// ---------------------------------------------------------------------------

export type ImportKind = 'agenda' | 'r2';

export interface RdvImportRecord {
  id: string;
  kind: ImportKind;
  team: TeamId;
  fileName: string;
  sheetName: string;
  periodStart: string;
  periodEnd: string;
  importedByUid: string;
  importedByName: string;
  rowsTotal: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  status: 'success' | 'partial';
  warnings: string[];
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  entityType: 'appointment' | 'dossier';
  entityId: string;
  ownerUid: string;
  team: TeamId;
  actorUid: string;
  actorName: string;
  actorRole: 'admin' | 'mandataire';
  action: string;
  summary: string;
  before: string;
  after: string;
  createdAt?: unknown;
}

/** Correspondance colonnes mémorisée par centre et type d'import. */
export interface ColumnMappingMemory {
  headers: string[];
  mapping: Record<string, string>;
}

export interface ImportSettings {
  id: TeamId;
  team: TeamId;
  /** nom normalisé tel qu'il apparaît dans la console -> uid du compte */
  aliases: Record<string, string>;
  agendaMapping: ColumnMappingMemory | null;
  r2Mapping: ColumnMappingMemory | null;
  updatedAt?: unknown;
}
