import {
  Appointment,
  AppointmentResult,
  AppointmentStatus,
  PRODUCT_KEYS,
  ProductAmounts,
  ProductKey,
  ProductSignatures,
  R2Dossier,
  R2Status,
  RDV_WEEKLY_TARGET,
} from '../types/rdv.ts';
import { formatIsoDate, parseIsoDate } from './dateUtils.ts';

// ============================================================================
// Période de suivi : du vendredi au jeudi suivant
// ============================================================================

/** Vendredi ouvrant la période de suivi qui contient `iso`. */
export function getRdvPeriodStart(iso: string): string {
  const d = parseIsoDate(iso);
  const jsDay = d.getDay(); // 0=dim … 5=ven
  const diff = (jsDay - 5 + 7) % 7;
  d.setDate(d.getDate() - diff);
  return formatIsoDate(d);
}

/** Les 7 jours (vendredi → jeudi) de la période contenant `iso`. */
export function getRdvPeriodDays(iso: string): string[] {
  const start = parseIsoDate(getRdvPeriodStart(iso));
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push(formatIsoDate(d));
  }
  return days;
}

export function addDays(iso: string, delta: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + delta);
  return formatIsoDate(d);
}

export function shiftRdvPeriod(iso: string, deltaWeeks: number): string {
  return addDays(getRdvPeriodStart(iso), deltaWeeks * 7);
}

/**
 * Période visée par l'import du jeudi soir : la semaine qui commence
 * le lendemain. Un import fait le vendredi vise la semaine en cours.
 */
export function getDefaultImportPeriodStart(todayIso: string): string {
  return getRdvPeriodStart(addDays(todayIso, 1));
}

/** Nombre de périodes vendredi→jeudi touchées par l'intervalle [start, end]. */
export function countRdvPeriods(start: string, end: string): number {
  if (!start || !end || end < start) return 0;
  const first = parseIsoDate(getRdvPeriodStart(start));
  const last = parseIsoDate(getRdvPeriodStart(end));
  const diffDays = Math.round((last.getTime() - first.getTime()) / 86400000);
  return Math.floor(diffDays / 7) + 1;
}

export function enumerateDays(start: string, end: string): string[] {
  const out: string[] = [];
  if (!start || !end || end < start) return out;
  let cur = start;
  let guard = 0;
  while (cur <= end && guard < 800) {
    out.push(cur);
    cur = addDays(cur, 1);
    guard++;
  }
  return out;
}

// ============================================================================
// Objectif de 20 rendez-vous
// ============================================================================

export interface ObjectiveProgress {
  posed: number;
  target: number;
  missing: number;
  percent: number; // pourcentage réel, peut dépasser 100
  barPercent: number; // borné 0–100 pour l'affichage
}

export function computeObjective(
  posed: number,
  target: number = RDV_WEEKLY_TARGET
): ObjectiveProgress {
  const safePosed = Math.max(0, Math.floor(posed));
  const safeTarget = Math.max(0, Math.floor(target));
  const missing = Math.max(0, safeTarget - safePosed);
  const percent = safeTarget > 0 ? Math.round((safePosed / safeTarget) * 100) : 0;
  return {
    posed: safePosed,
    target: safeTarget,
    missing,
    percent,
    barPercent: Math.min(100, Math.max(0, percent)),
  };
}

/** Un rendez-vous compte comme « posé » s'il provient de la console (import). */
export function isPosed(appt: Pick<Appointment, 'imported'>): boolean {
  return appt.imported === true;
}

// ============================================================================
// Statut d'un rendez-vous
// ============================================================================

export function deriveAppointmentStatus(result: AppointmentResult): AppointmentStatus {
  if (result.held === 'fait') return 'fait';
  if (result.held === 'non_fait') return 'non_fait';
  return 'a_venir';
}

/**
 * Validation du formulaire de résultat. Retourne la liste des erreurs
 * (vide si le résultat est cohérent et complet).
 */
export function validateAppointmentResult(result: AppointmentResult): string[] {
  const errors: string[] = [];
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  if (result.held === '') {
    errors.push('Indiquez si le rendez-vous a eu lieu.');
    return errors;
  }
  if (result.held === 'non_fait') {
    if (!result.notHeldReason) errors.push('Indiquez le motif.');
    if (result.notHeldReason === 'autre' && !result.notHeldComment.trim()) {
      errors.push('Précisez le motif « Autre ».');
    }
    if (result.notHeldReason === 'report' && result.reportDate && !isoRe.test(result.reportDate)) {
      errors.push('La nouvelle date du report est invalide.');
    }
    return errors;
  }
  if (!result.rdvType) errors.push('Indiquez le type de rendez-vous (R1, R2 ou R3).');
  if (result.rdvType === 'r1') {
    if (!result.r2Fixed) errors.push('Indiquez si un R2 a été fixé.');
    if (result.r2Fixed === 'oui' && !isoRe.test(result.r2Date)) {
      errors.push('Indiquez la date du R2.');
    }
  }
  return errors;
}

// ============================================================================
// Montants : prévisionnel vs réel
// ============================================================================

/** Montants réellement signés (produits au statut « signé » avec un montant). */
export function getActualAmounts(signatures: ProductSignatures): ProductAmounts {
  const out: ProductAmounts = {};
  for (const key of PRODUCT_KEYS) {
    const sig = signatures[key];
    if (sig && sig.status === 'signe' && typeof sig.amount === 'number' && Number.isFinite(sig.amount)) {
      out[key] = sig.amount;
    }
  }
  return out;
}

export interface ComparisonRow {
  product: ProductKey;
  forecast: number | null;
  actual: number | null;
  /** null si l'une des deux données manque. */
  diff: number | null;
}

export function compareAmounts(forecast: ProductAmounts, actual: ProductAmounts): ComparisonRow[] {
  return PRODUCT_KEYS.map((product) => {
    const f = typeof forecast[product] === 'number' ? (forecast[product] as number) : null;
    const a = typeof actual[product] === 'number' ? (actual[product] as number) : null;
    return { product, forecast: f, actual: a, diff: f !== null && a !== null ? a - f : null };
  });
}

export function sumAmounts(amounts: ProductAmounts): number {
  let total = 0;
  for (const key of PRODUCT_KEYS) {
    const v = amounts[key];
    if (typeof v === 'number') total += v;
  }
  return total;
}

/**
 * Statut suggéré d'après les signatures (jamais appliqué automatiquement :
 * le statut du R2 reste indépendant des signatures).
 */
export function suggestR2Status(dossier: Pick<R2Dossier, 'forecast' | 'signatures'>): R2Status | null {
  const sigs = dossier.signatures;
  const signed = PRODUCT_KEYS.filter((k) => sigs[k]?.status === 'signe');
  const touched = PRODUCT_KEYS.filter((k) => sigs[k] && sigs[k]!.status !== '');
  if (touched.length === 0) return null;
  const pending = PRODUCT_KEYS.filter((k) => sigs[k]?.status === 'reporte' || sigs[k]?.status === 'a_signer');
  if (signed.length === 0) return pending.length > 0 ? 'rdv_realise' : 'non_vendu';
  const forecastKeys = PRODUCT_KEYS.filter((k) => typeof dossier.forecast[k] === 'number');
  const allForecastSigned = forecastKeys.length > 0 && forecastKeys.every((k) => sigs[k]?.status === 'signe');
  if (allForecastSigned && pending.length === 0) return 'vente_realisee';
  if (forecastKeys.length === 0 && pending.length === 0 && touched.every((k) => sigs[k]?.status === 'signe')) {
    return 'vente_realisee';
  }
  return 'vente_partielle';
}

const REALIZED_R2: R2Status[] = ['rdv_realise', 'vente_realisee', 'vente_partielle', 'non_vendu'];

export function isR2Realized(status: R2Status): boolean {
  return REALIZED_R2.includes(status);
}

// ============================================================================
// Agrégats du tableau de bord
// ============================================================================

export interface RdvStats {
  posed: number;
  target: number;
  missing: number;
  percent: number;
  done: number;
  notDone: number;
  upcoming: number;
  r1Done: number;
  r2Done: number;
  r2Fixed: number;
  r3Fixed: number;
  signaturesCount: number;
  signedByProduct: Record<ProductKey, number>;
  forecastByProduct: Record<ProductKey, number>;
  /** Prévisionnel restreint aux produits où un montant réel existe (comparaison à périmètre égal). */
  comparableForecastByProduct: Record<ProductKey, number>;
  /** Réel signé restreint aux dossiers où un prévisionnel existe. */
  comparableSignedByProduct: Record<ProductKey, number>;
  /** Nombre de paires (prévisionnel, réel) par produit. */
  comparablePairs: Record<ProductKey, number>;
  signedTotal: number;
  forecastTotal: number;
}

function zeroProducts(): Record<ProductKey, number> {
  return { cu: 0, per: 0, av: 0, ade: 0, prev: 0 };
}

export interface StatsScope {
  start: string;
  end: string;
  /** Nombre de mandataires concernés, pour calculer l'objectif cumulé. */
  agentCount: number;
}

export function inRange(date: string, start: string, end: string): boolean {
  return Boolean(date) && date >= start && date <= end;
}

export function computeRdvStats(
  appointments: Appointment[],
  dossiers: R2Dossier[],
  scope: StatsScope
): RdvStats {
  const appts = appointments.filter((a) => inRange(a.date, scope.start, scope.end));
  const doss = dossiers.filter((d) => inRange(d.refDate, scope.start, scope.end));

  const posed = appts.filter(isPosed).length;
  const periods = countRdvPeriods(scope.start, scope.end);
  const target = RDV_WEEKLY_TARGET * periods * Math.max(0, scope.agentCount);
  const obj = computeObjective(posed, target);

  let done = 0;
  let notDone = 0;
  let upcoming = 0;
  let r1Done = 0;
  let r2Fixed = 0;
  for (const a of appts) {
    if (a.status === 'fait') done++;
    else if (a.status === 'non_fait') notDone++;
    else upcoming++;
    if (a.status === 'fait' && a.result.rdvType === 'r1') {
      r1Done++;
      if (a.result.r2Fixed === 'oui') r2Fixed++;
    }
  }

  const signedByProduct = zeroProducts();
  const forecastByProduct = zeroProducts();
  const comparableForecastByProduct = zeroProducts();
  const comparableSignedByProduct = zeroProducts();
  const comparablePairs = zeroProducts();
  let signaturesCount = 0;
  let r2Done = 0;
  let r3Fixed = 0;
  for (const d of doss) {
    if (isR2Realized(d.status)) r2Done++;
    if (d.r3Fixed === 'oui') r3Fixed++;
    const actual = getActualAmounts(d.signatures);
    for (const key of PRODUCT_KEYS) {
      if (d.signatures[key]?.status === 'signe') signaturesCount++;
      const f = d.forecast[key];
      const a = actual[key];
      if (typeof f === 'number') forecastByProduct[key] += f;
      if (typeof a === 'number') {
        signedByProduct[key] += a;
        if (typeof f === 'number') {
          comparableForecastByProduct[key] += f;
          comparableSignedByProduct[key] += a;
          comparablePairs[key] += 1;
        }
      }
    }
  }

  return {
    posed,
    target: obj.target,
    missing: obj.missing,
    percent: obj.percent,
    done,
    notDone,
    upcoming,
    r1Done,
    r2Done,
    r2Fixed,
    r3Fixed,
    signaturesCount,
    signedByProduct,
    forecastByProduct,
    comparableForecastByProduct,
    comparableSignedByProduct,
    comparablePairs,
    signedTotal: PRODUCT_KEYS.reduce((s, k) => s + signedByProduct[k], 0),
    forecastTotal: PRODUCT_KEYS.reduce((s, k) => s + forecastByProduct[k], 0),
  };
}

/** Rendez-vous passés (ou du jour) sans résultat renseigné. */
export function getAppointmentsToComplete(appointments: Appointment[], todayIso: string): Appointment[] {
  return appointments
    .filter((a) => a.status === 'a_venir' && a.date <= todayIso)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

export function sortAppointments(list: Appointment[]): Appointment[] {
  return [...list].sort((a, b) => {
    const k1 = `${a.date} ${a.time || '99:99'} ${a.clientName}`;
    const k2 = `${b.date} ${b.time || '99:99'} ${b.clientName}`;
    return k1.localeCompare(k2);
  });
}
