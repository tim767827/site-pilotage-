import {
  collection,
  doc,
  DocumentReference,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import { normalizeTeam, TeamId } from '../types/activity.ts';
import {
  Appointment,
  AppointmentResult,
  AuditLog,
  ColumnMappingMemory,
  DateChange,
  EMPTY_RESULT,
  ImportKind,
  ImportSettings,
  PRODUCT_KEYS,
  ProductSignatures,
  R2Dossier,
  RdvImportRecord,
} from '../types/rdv.ts';
import { getRdvPeriodStart, deriveAppointmentStatus } from './rdvLogic.ts';
import { PlannedRow } from './excelImport.ts';

// ============================================================================
// Utilitaires
// ============================================================================

export interface Actor {
  uid: string;
  name: string;
  role: 'admin' | 'mandataire';
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function nowIso(): string {
  return new Date().toISOString();
}

const MAX_HISTORY = 50;

function pushHistory(history: DateChange[], entry: DateChange): DateChange[] {
  return [...history, entry].slice(-MAX_HISTORY);
}

function truncateJson(value: unknown): string {
  const s = JSON.stringify(value ?? null);
  return s.length > 6000 ? `${s.slice(0, 5990)}…` : s;
}

function normalizeResult(raw: Partial<AppointmentResult> | undefined): AppointmentResult {
  return { ...EMPTY_RESULT, ...(raw ?? {}) };
}

function toAppointment(data: Record<string, unknown>): Appointment {
  const a = data as unknown as Appointment;
  return {
    ...a,
    team: normalizeTeam(a.team),
    time: a.time ?? '',
    clientName: a.clientName ?? '',
    result: normalizeResult(a.result),
    dateHistory: Array.isArray(a.dateHistory) ? a.dateHistory : [],
  };
}

function toDossier(data: Record<string, unknown>): R2Dossier {
  const d = data as unknown as R2Dossier;
  return {
    ...d,
    team: normalizeTeam(d.team),
    forecast: d.forecast ?? {},
    signatures: d.signatures ?? {},
    dateHistory: Array.isArray(d.dateHistory) ? d.dateHistory : [],
  };
}

/** Exécute des écritures par lots (limite Firestore : 500 opérations). */
async function commitInChunks(ops: Array<(b: WriteBatch) => void>, chunkSize = 400): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + chunkSize)) op(batch);
    await batch.commit();
  }
}

/** Champs d'un rendez-vous à la création (hors horodatages). */
function newAppointmentDoc(input: {
  id: string;
  ownerUid: string;
  ownerName: string;
  team: TeamId;
  date: string;
  time: string;
  clientName: string;
  source: Appointment['source'];
  imported: boolean;
  kind: Appointment['kind'];
  externalId?: string;
  importId?: string;
  parentAppointmentId?: string;
  dossierId?: string;
  actorUid: string;
}) {
  return {
    id: input.id,
    ownerUid: input.ownerUid,
    ownerName: input.ownerName.slice(0, 100) || 'Mandataire',
    team: input.team,
    date: input.date,
    time: input.time,
    clientName: input.clientName.slice(0, 120),
    periodStart: getRdvPeriodStart(input.date),
    monthKey: input.date.slice(0, 7),
    source: input.source,
    imported: input.imported,
    kind: input.kind,
    externalId: (input.externalId ?? '').slice(0, 80),
    importId: input.importId ?? '',
    parentAppointmentId: input.parentAppointmentId ?? '',
    dossierId: input.dossierId ?? '',
    status: 'a_venir',
    result: { ...EMPTY_RESULT },
    dateHistory: [],
    lastAuditId: '',
    updatedByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function newDossierDoc(input: {
  id: string;
  ownerUid: string;
  ownerName: string;
  team: TeamId;
  clientName: string;
  r2Date: string;
  r2Time: string;
  fallbackDate: string;
  source: R2Dossier['source'];
  importId?: string;
  externalId?: string;
  arguments?: string;
  productsText?: string;
  forecast?: R2Dossier['forecast'];
  appointmentId?: string;
  r1AppointmentId?: string;
  actorUid: string;
}) {
  const refDate = input.r2Date || input.fallbackDate;
  return {
    id: input.id,
    ownerUid: input.ownerUid,
    ownerName: input.ownerName.slice(0, 100) || 'Mandataire',
    team: input.team,
    clientName: input.clientName.slice(0, 120),
    r2Date: input.r2Date,
    r2Time: input.r2Time,
    refDate,
    periodStart: getRdvPeriodStart(refDate),
    source: input.source,
    importId: input.importId ?? '',
    externalId: (input.externalId ?? '').slice(0, 80),
    arguments: (input.arguments ?? '').slice(0, 3000),
    productsText: (input.productsText ?? '').slice(0, 500),
    forecast: input.forecast ?? {},
    status: 'a_traiter',
    signatures: {},
    fmrSigned: '',
    remainingSignatures: '',
    r3Fixed: '',
    r3Date: '',
    r3AppointmentId: '',
    appointmentId: input.appointmentId ?? '',
    r1AppointmentId: input.r1AppointmentId ?? '',
    comment: '',
    dateHistory: [],
    lastAuditId: '',
    updatedByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function auditDoc(input: {
  id: string;
  entityType: AuditLog['entityType'];
  entityId: string;
  ownerUid: string;
  team: TeamId;
  actor: Actor;
  action: string;
  summary: string;
  before: unknown;
  after: unknown;
}) {
  return {
    id: input.id,
    entityType: input.entityType,
    entityId: input.entityId,
    ownerUid: input.ownerUid,
    team: input.team,
    actorUid: input.actor.uid,
    actorName: input.actor.name.slice(0, 100) || 'Utilisateur',
    actorRole: input.actor.role,
    action: input.action.slice(0, 60),
    summary: input.summary.slice(0, 500),
    before: truncateJson(input.before),
    after: truncateJson(input.after),
    createdAt: serverTimestamp(),
  };
}

function apptRef(id: string): DocumentReference {
  return doc(db, 'appointments', id);
}
function dossierRef(id: string): DocumentReference {
  return doc(db, 'r2_dossiers', id);
}
function auditRef(id: string): DocumentReference {
  return doc(db, 'audit_logs', id);
}

// ============================================================================
// Abonnements
// ============================================================================

export function subscribeOwnerAppointments(
  ownerUid: string,
  onData: (list: Appointment[]) => void
): () => void {
  const path = 'appointments';
  const q = query(collection(db, path), where('ownerUid', '==', ownerUid), limit(3000));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => toAppointment(d.data()))),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeAppointmentsInRange(
  start: string,
  end: string,
  onData: (list: Appointment[]) => void
): () => void {
  const path = 'appointments';
  const q = query(
    collection(db, path),
    where('date', '>=', start),
    where('date', '<=', end),
    limit(5000)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => toAppointment(d.data()))),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeOwnerDossiers(
  ownerUid: string,
  onData: (list: R2Dossier[]) => void
): () => void {
  const path = 'r2_dossiers';
  const q = query(collection(db, path), where('ownerUid', '==', ownerUid), limit(2000));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => toDossier(d.data()))),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeDossiersInRange(
  start: string,
  end: string,
  onData: (list: R2Dossier[]) => void
): () => void {
  const path = 'r2_dossiers';
  const q = query(
    collection(db, path),
    where('refDate', '>=', start),
    where('refDate', '<=', end),
    limit(5000)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => toDossier(d.data()))),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeEntityAudit(
  entityId: string,
  ownerUid: string | null,
  onData: (list: AuditLog[]) => void
): () => void {
  const path = 'audit_logs';
  const constraints = [where('entityId', '==', entityId)];
  if (ownerUid) constraints.push(where('ownerUid', '==', ownerUid));
  const q = query(collection(db, path), ...constraints, limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as AuditLog);
      list.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function tsMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (value && typeof value === 'object' && 'seconds' in (value as Record<string, unknown>)) {
    return Number((value as { seconds: number }).seconds) * 1000;
  }
  return Date.now();
}

export function subscribeImportHistory(onData: (list: RdvImportRecord[]) => void): () => void {
  const path = 'rdv_imports';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as RdvImportRecord);
      list.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

// ============================================================================
// Paramètres d'import (correspondances mémorisées)
// ============================================================================

export async function getImportSettings(team: TeamId): Promise<ImportSettings> {
  const path = `import_settings/${team}`;
  try {
    const snap = await getDoc(doc(db, 'import_settings', team));
    if (!snap.exists()) {
      return { id: team, team, aliases: {}, agendaMapping: null, r2Mapping: null };
    }
    const data = snap.data() as ImportSettings;
    return {
      id: team,
      team,
      aliases: data.aliases ?? {},
      agendaMapping: data.agendaMapping ?? null,
      r2Mapping: data.r2Mapping ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function saveImportSettings(
  settings: ImportSettings,
  kind: ImportKind,
  mapping: ColumnMappingMemory
): Promise<void> {
  const path = `import_settings/${settings.team}`;
  try {
    await setDoc(doc(db, 'import_settings', settings.team), {
      id: settings.team,
      team: settings.team,
      aliases: settings.aliases,
      agendaMapping: kind === 'agenda' ? mapping : settings.agendaMapping,
      r2Mapping: kind === 'r2' ? mapping : settings.r2Mapping,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// Imports Excel (administrateur)
// ============================================================================

export async function fetchAppointmentsBetween(start: string, end: string): Promise<Appointment[]> {
  const path = 'appointments';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('date', '>=', start), where('date', '<=', end), limit(10000))
    );
    return snap.docs.map((d) => toAppointment(d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchDossiersBetween(start: string, end: string): Promise<R2Dossier[]> {
  const path = 'r2_dossiers';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('refDate', '>=', start), where('refDate', '<=', end), limit(10000))
    );
    return snap.docs.map((d) => toDossier(d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface ImportCommitInput {
  kind: ImportKind;
  team: TeamId;
  fileName: string;
  sheetName: string;
  periodStart: string;
  periodEnd: string;
  plan: PlannedRow[];
  ownerNames: Record<string, string>;
  existingAppointments: Appointment[];
  existingDossiers: R2Dossier[];
  actor: Actor;
  settings: ImportSettings;
  mapping: ColumnMappingMemory;
}

function shouldCreate(p: PlannedRow): boolean {
  return p.action === 'create' || (p.action === 'doubt' && p.decision === 'create');
}
function shouldUpdate(p: PlannedRow): boolean {
  return p.action === 'update' || (p.action === 'doubt' && p.decision === 'update');
}

export async function commitImport(input: ImportCommitInput): Promise<RdvImportRecord> {
  const importId = makeId(`import_${input.kind}`);
  const apptById = new Map(input.existingAppointments.map((a) => [a.id, a]));
  const dossierById = new Map(input.existingDossiers.map((d) => [d.id, d]));
  const ops: Array<(b: WriteBatch) => void> = [];
  const warnings: string[] = [];
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let skipped = 0;
  const changedAt = nowIso();
  const linkedAppointments = new Set<string>();

  for (const p of input.plan) {
    const r = p.row;
    if (p.action === 'error' || p.action === 'skip' || (p.action === 'doubt' && p.decision === 'skip') || !p.ownerUid) {
      skipped++;
      if (warnings.length < 60) warnings.push(`Ligne ${r.rowNumber} ignorée : ${p.reason || 'décision administrateur'}`);
      continue;
    }
    if (p.action === 'unchanged') {
      unchanged++;
      continue;
    }
    const ownerUid = p.ownerUid;
    const ownerName = input.ownerNames[ownerUid] ?? r.agentName;

    if (input.kind === 'agenda') {
      if (shouldCreate(p)) {
        const id = makeId('rdv');
        ops.push((b) =>
          b.set(apptRef(id), newAppointmentDoc({
            id, ownerUid, ownerName, team: input.team, date: r.date, time: r.time, clientName: r.clientName,
            source: 'import', imported: true, kind: '', externalId: r.externalId, importId, actorUid: input.actor.uid,
          }))
        );
        created++;
      } else if (shouldUpdate(p)) {
        const ex = apptById.get(p.existingId);
        if (!ex) {
          skipped++;
          continue;
        }
        const nextTime = r.time || ex.time;
        const dateMoved = ex.date !== r.date || ex.time !== nextTime;
        const patch: Record<string, unknown> = {
          date: r.date,
          time: nextTime,
          clientName: r.clientName || ex.clientName,
          externalId: r.externalId || ex.externalId,
          imported: true,
          importId,
          periodStart: getRdvPeriodStart(r.date),
          monthKey: r.date.slice(0, 7),
          updatedByUid: input.actor.uid,
          updatedAt: serverTimestamp(),
        };
        if (dateMoved) {
          patch.dateHistory = pushHistory(ex.dateHistory, {
            fromDate: ex.date, fromTime: ex.time, toDate: r.date, toTime: nextTime,
            changedAt, byName: input.actor.name, origin: 'import',
          });
        }
        ops.push((b) => b.update(apptRef(ex.id), patch));
        updated++;
      }
      continue;
    }

    // ---- Import des R2 à travailler ----
    const link = p.linkAppointmentId && !linkedAppointments.has(p.linkAppointmentId) ? p.linkAppointmentId : '';
    if (shouldCreate(p)) {
      const id = makeId('r2');
      ops.push((b) =>
        b.set(dossierRef(id), newDossierDoc({
          id, ownerUid, ownerName, team: input.team, clientName: r.clientName, r2Date: r.date, r2Time: r.time,
          fallbackDate: input.periodStart, source: 'import', importId, externalId: r.externalId,
          arguments: r.arguments, productsText: r.productsText, forecast: r.forecast,
          appointmentId: link, actorUid: input.actor.uid,
        }))
      );
      if (link) {
        linkedAppointments.add(link);
        const appt = apptById.get(link);
        if (appt && !appt.dossierId) {
          ops.push((b) => b.update(apptRef(link), { dossierId: id, updatedByUid: input.actor.uid, updatedAt: serverTimestamp() }));
        }
      }
      created++;
    } else if (shouldUpdate(p)) {
      const ex = dossierById.get(p.existingId);
      if (!ex) {
        skipped++;
        continue;
      }
      const nextDate = r.date || ex.r2Date;
      const nextTime = r.time || ex.r2Time;
      const refDate = nextDate || ex.refDate;
      const patch: Record<string, unknown> = {
        clientName: r.clientName || ex.clientName,
        r2Date: nextDate,
        r2Time: nextTime,
        refDate,
        periodStart: getRdvPeriodStart(refDate),
        externalId: r.externalId || ex.externalId,
        importId,
        // Données importées : remplacées par le nouvel export, jamais par le réel.
        arguments: r.arguments || ex.arguments,
        productsText: r.productsText || ex.productsText,
        forecast: { ...ex.forecast, ...r.forecast },
        updatedByUid: input.actor.uid,
        updatedAt: serverTimestamp(),
      };
      if (nextDate !== ex.r2Date) {
        patch.dateHistory = pushHistory(ex.dateHistory, {
          fromDate: ex.r2Date, fromTime: ex.r2Time, toDate: nextDate, toTime: nextTime,
          changedAt, byName: input.actor.name, origin: 'import',
        });
      }
      if (link && !ex.appointmentId) {
        patch.appointmentId = link;
        linkedAppointments.add(link);
        const appt = apptById.get(link);
        if (appt && !appt.dossierId) {
          ops.push((b) => b.update(apptRef(link), { dossierId: ex.id, updatedByUid: input.actor.uid, updatedAt: serverTimestamp() }));
        }
      }
      ops.push((b) => b.update(dossierRef(ex.id), patch));
      updated++;
    }
  }

  const record: Omit<RdvImportRecord, 'createdAt'> = {
    id: importId,
    kind: input.kind,
    team: input.team,
    fileName: input.fileName.slice(0, 200),
    sheetName: input.sheetName.slice(0, 100),
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    importedByUid: input.actor.uid,
    importedByName: input.actor.name.slice(0, 100),
    rowsTotal: input.plan.length,
    created,
    updated,
    unchanged,
    skipped,
    status: skipped > 0 ? 'partial' : 'success',
    warnings: warnings.slice(0, 60),
  };

  const path = input.kind === 'agenda' ? 'appointments' : 'r2_dossiers';
  try {
    await commitInChunks(ops);
  } catch (error) {
    // Trace de l'échec dans l'historique (les lots déjà validés restent visibles).
    try {
      await setDoc(doc(db, 'rdv_imports', importId), {
        ...record,
        status: 'partial',
        warnings: [`Import interrompu : ${error instanceof Error ? error.message.slice(0, 200) : 'erreur'}`, ...warnings].slice(0, 60),
        createdAt: serverTimestamp(),
      });
    } catch {
      /* l'erreur principale est remontée ci-dessous */
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  try {
    await setDoc(doc(db, 'rdv_imports', importId), { ...record, createdAt: serverTimestamp() });
    await saveImportSettings(input.settings, input.kind, input.mapping);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'rdv_imports');
  }
  return record;
}

/** Mémorise l'association « nom dans la console » → compte. */
export async function saveAgentAlias(settings: ImportSettings, normalizedName: string, uid: string): Promise<ImportSettings> {
  const next: ImportSettings = { ...settings, aliases: { ...settings.aliases, [normalizedName]: uid } };
  const path = `import_settings/${settings.team}`;
  try {
    await setDoc(doc(db, 'import_settings', settings.team), {
      id: settings.team,
      team: settings.team,
      aliases: next.aliases,
      agendaMapping: settings.agendaMapping,
      r2Mapping: settings.r2Mapping,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return next;
}

// ============================================================================
// Résultat d'un rendez-vous (mandataire ou correction administrateur)
// ============================================================================

/** Champs du dossier R2 modifiables depuis une fiche. */
export interface DossierEditable {
  status: R2Dossier['status'];
  signatures: ProductSignatures;
  fmrSigned: R2Dossier['fmrSigned'];
  remainingSignatures: R2Dossier['remainingSignatures'];
  r3Fixed: R2Dossier['r3Fixed'];
  r3Date: string;
  comment: string;
}

export function pickDossierEditable(d: R2Dossier | null): DossierEditable {
  return {
    status: d?.status ?? 'rdv_realise',
    signatures: d?.signatures ?? {},
    fmrSigned: d?.fmrSigned ?? '',
    remainingSignatures: d?.remainingSignatures ?? '',
    r3Fixed: d?.r3Fixed ?? '',
    r3Date: d?.r3Date ?? '',
    comment: d?.comment ?? '',
  };
}

function cleanSignatures(sigs: ProductSignatures): ProductSignatures {
  const out: ProductSignatures = {};
  for (const k of PRODUCT_KEYS) {
    const s = sigs[k];
    if (!s || !s.status) continue;
    out[k] = {
      status: s.status,
      amount: s.status === 'signe' && typeof s.amount === 'number' && Number.isFinite(s.amount) && s.amount >= 0 ? s.amount : null,
      plannedDate: s.status === 'reporte' || s.status === 'a_signer' ? s.plannedDate || '' : '',
      signedDate: s.status === 'signe' ? s.signedDate || '' : '',
    };
  }
  return out;
}

async function loadAppointment(id: string): Promise<Appointment | null> {
  if (!id) return null;
  const snap = await getDoc(apptRef(id));
  return snap.exists() ? toAppointment(snap.data()) : null;
}

/**
 * Lecture tolérante pour un identifiant déterministe : un document inexistant
 * est refusé en lecture par les règles (pas de propriétaire) → null.
 */
async function loadAppointmentIfExists(id: string): Promise<Appointment | null> {
  try {
    return await loadAppointment(id);
  } catch {
    return null;
  }
}

async function loadDossierIfExists(id: string): Promise<R2Dossier | null> {
  if (!id) return null;
  try {
    const snap = await getDoc(dossierRef(id));
    return snap.exists() ? toDossier(snap.data()) : null;
  } catch {
    return null;
  }
}

type Op = (b: WriteBatch) => void;

/**
 * Écritures découpées en étapes courtes (limite d'évaluation des règles
 * Firestore). Chaque étape est atomique ; les créations utilisent des
 * identifiants déterministes, donc un nouvel enregistrement après un échec
 * réutilise ce qui a déjà été créé au lieu de créer des doublons.
 */
class StepPlan {
  steps: Op[][] = [];
  add(...ops: Op[]) {
    if (ops.length) this.steps.push(ops);
  }
  async run() {
    for (const step of this.steps) {
      const batch = writeBatch(db);
      for (const op of step) op(batch);
      await batch.commit();
    }
  }
}

function originOf(actor: Actor): DateChange['origin'] {
  return actor.role === 'admin' ? 'admin' : 'mandataire';
}

/**
 * Déplace un R2/R3 créé dans l'application (avec historique). Un rendez-vous
 * issu de la console ou déjà renseigné n'est jamais déplacé.
 */
function moveChildOp(child: Appointment, date: string, time: string, actor: Actor): Op | null {
  if (child.date === date && (child.time === time || !time)) return null;
  if (child.status !== 'a_venir') return null; // résultat déjà saisi : on ne déplace pas
  if (child.imported) return null; // rendez-vous de la console : la console fait foi
  return (b) =>
    b.update(apptRef(child.id), {
      date,
      time: time || child.time,
      periodStart: getRdvPeriodStart(date),
      monthKey: date.slice(0, 7),
      dateHistory: pushHistory(child.dateHistory, {
        fromDate: child.date, fromTime: child.time, toDate: date, toTime: time || child.time,
        changedAt: nowIso(), byName: actor.name, origin: originOf(actor),
      }),
      updatedByUid: actor.uid,
      updatedAt: serverTimestamp(),
    });
}

function moveDossierDateOp(d: R2Dossier, date: string, time: string, actor: Actor, extra: Record<string, unknown> = {}): Op {
  return (b) =>
    b.update(dossierRef(d.id), {
      r2Date: date,
      r2Time: time,
      refDate: date,
      periodStart: getRdvPeriodStart(date),
      dateHistory: pushHistory(d.dateHistory, {
        fromDate: d.r2Date, fromTime: d.r2Time, toDate: date, toTime: time,
        changedAt: nowIso(), byName: actor.name, origin: originOf(actor),
      }),
      ...extra,
      updatedByUid: actor.uid,
      updatedAt: serverTimestamp(),
    });
}

export interface SaveResultInput {
  appointment: Appointment;
  result: AppointmentResult;
  actor: Actor;
  /** Dossier R2 existant à utiliser (R2/R3 réalisés). */
  dossier: R2Dossier | null;
  dossierPatch: DossierEditable | null;
}

export async function saveAppointmentResult(input: SaveResultInput): Promise<void> {
  const { appointment: appt, actor } = input;
  const path = `appointments/${appt.id}`;
  try {
    const plan = new StepPlan();
    const result: AppointmentResult = { ...EMPTY_RESULT, ...input.result };
    let apptDossierId = appt.dossierId;

    // Nettoyage des branches non pertinentes
    if (result.held !== 'non_fait') {
      result.notHeldReason = '';
      result.notHeldComment = '';
    }
    if (result.notHeldReason !== 'report') result.reportDate = '';
    if (result.held !== 'fait') result.rdvType = '';
    if (result.rdvType !== 'r1') result.r2Fixed = '';
    if (result.r2Fixed !== 'oui') {
      result.r2Date = '';
      result.r2Time = '';
    }

    // --- Cas R1 : R2 fixé -> rendez-vous R2 + dossier R2 liés ---
    if (result.rdvType === 'r1' && result.r2Fixed === 'oui' && result.r2Date) {
      const childId = result.r2AppointmentId || appt.result.r2AppointmentId || `${appt.id}_r2`;
      const dossierId = `${appt.id}_dos`;
      result.r2AppointmentId = childId;
      const child = await loadAppointmentIfExists(childId);
      if (child) {
        const move = moveChildOp(child, result.r2Date, result.r2Time, actor);
        if (move) {
          plan.add(move);
          const d = await loadDossierIfExists(child.dossierId);
          if (d && d.r2Date !== result.r2Date) plan.add(moveDossierDateOp(d, result.r2Date, result.r2Time, actor));
        }
      } else {
        if (!(await loadDossierIfExists(dossierId))) {
          plan.add((b) =>
            b.set(dossierRef(dossierId), newDossierDoc({
              id: dossierId, ownerUid: appt.ownerUid, ownerName: appt.ownerName, team: appt.team,
              clientName: appt.clientName, r2Date: result.r2Date, r2Time: result.r2Time,
              fallbackDate: result.r2Date, source: 'r1', appointmentId: childId, r1AppointmentId: appt.id,
              actorUid: actor.uid,
            }))
          );
        }
        plan.add((b) =>
          b.set(apptRef(childId), newAppointmentDoc({
            id: childId, ownerUid: appt.ownerUid, ownerName: appt.ownerName, team: appt.team,
            date: result.r2Date, time: result.r2Time, clientName: appt.clientName,
            source: 'r2_from_r1', imported: false, kind: 'r2', parentAppointmentId: appt.id,
            dossierId, actorUid: actor.uid,
          }))
        );
      }
    }

    // --- Report : nouveau rendez-vous à la nouvelle date (l'ancien reste dans l'historique) ---
    if (result.held === 'non_fait' && result.notHeldReason === 'report' && result.reportDate) {
      const newId = result.reportAppointmentId || appt.result.reportAppointmentId || `${appt.id}_rep`;
      result.reportAppointmentId = newId;
      const existing = await loadAppointmentIfExists(newId);
      if (existing) {
        const move = moveChildOp(existing, result.reportDate, '', actor);
        if (move) plan.add(move);
      } else {
        plan.add((b) =>
          b.set(apptRef(newId), newAppointmentDoc({
            id: newId, ownerUid: appt.ownerUid, ownerName: appt.ownerName, team: appt.team,
            date: result.reportDate, time: '', clientName: appt.clientName, source: 'report', imported: false,
            kind: appt.kind, parentAppointmentId: appt.id, dossierId: appt.dossierId, actorUid: actor.uid,
          }))
        );
      }
      // Le dossier R2 suit son rendez-vous reporté (ancienne date conservée).
      const d = await loadDossierIfExists(appt.dossierId);
      if (d && (d.appointmentId === appt.id || !d.appointmentId) && d.r2Date !== result.reportDate) {
        plan.add(moveDossierDateOp(d, result.reportDate, '', actor, { appointmentId: newId }));
      }
    }

    // --- R2 / R3 réalisés : signatures dans le dossier R2 ---
    if (result.held === 'fait' && (result.rdvType === 'r2' || result.rdvType === 'r3') && input.dossierPatch) {
      const dossierId = input.dossier?.id || appt.dossierId || `${appt.id}_dos`;
      apptDossierId = dossierId;
      result.dossierId = dossierId;
      const existingDossier = input.dossier ?? (await loadDossierIfExists(dossierId));
      await addDossierSteps(plan, {
        dossier: existingDossier,
        newDossierBase: existingDossier
          ? null
          : {
              id: dossierId, ownerUid: appt.ownerUid, ownerName: appt.ownerName, team: appt.team,
              clientName: appt.clientName, r2Date: appt.date, r2Time: appt.time, fallbackDate: appt.date,
              source: 'agenda', appointmentId: appt.id, actorUid: actor.uid,
            },
        patch: input.dossierPatch,
        actor,
        parentAppointmentId: appt.id,
        linkAppointmentId: existingDossier && !existingDossier.appointmentId ? appt.id : '',
      });
    } else if (result.rdvType !== 'r2' && result.rdvType !== 'r3') {
      result.dossierId = '';
    }

    // Étape finale : le résultat et son entrée d'historique, ensemble.
    const auditId = makeId('audit');
    const status = deriveAppointmentStatus(result);
    plan.add(
      (b) =>
        b.set(auditRef(auditId), auditDoc({
          id: auditId, entityType: 'appointment', entityId: appt.id, ownerUid: appt.ownerUid, team: appt.team, actor,
          action: actor.role === 'admin' ? 'correction_admin' : appt.status === 'a_venir' ? 'saisie_resultat' : 'modification_resultat',
          summary: `${appt.clientName || 'Rendez-vous'} du ${appt.date} : ${status}`,
          before: { status: appt.status, result: appt.result },
          after: { status, result },
        })),
      (b) =>
        b.update(apptRef(appt.id), {
          status,
          result,
          dossierId: apptDossierId,
          lastAuditId: auditId,
          updatedByUid: actor.uid,
          updatedAt: serverTimestamp(),
        })
    );
    await plan.run();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

interface DossierOpsInput {
  dossier: R2Dossier | null;
  newDossierBase: Parameters<typeof newDossierDoc>[0] | null;
  patch: DossierEditable;
  actor: Actor;
  /** Rendez-vous servant de parent au R3 éventuel. */
  parentAppointmentId: string;
  linkAppointmentId: string;
  reschedule?: { date: string; time: string } | null;
}

async function addDossierSteps(plan: StepPlan, input: DossierOpsInput): Promise<void> {
  const { actor } = input;
  const base = input.dossier;
  const id = base?.id ?? input.newDossierBase!.id;
  const ownerUid = base?.ownerUid ?? input.newDossierBase!.ownerUid;
  const ownerName = base?.ownerName ?? input.newDossierBase!.ownerName;
  const team = base?.team ?? input.newDossierBase!.team;
  const clientName = base?.clientName ?? input.newDossierBase!.clientName;

  const patch = { ...input.patch, signatures: cleanSignatures(input.patch.signatures) };
  if (patch.remainingSignatures !== 'oui') patch.r3Fixed = '';
  if (patch.r3Fixed !== 'oui') patch.r3Date = '';

  // 1. Création du dossier s'il n'existe pas encore (valeurs initiales).
  if (!base) plan.add((b) => b.set(dossierRef(id), newDossierDoc(input.newDossierBase!)));

  const fields: Record<string, unknown> = {
    status: patch.status,
    signatures: patch.signatures,
    fmrSigned: patch.fmrSigned,
    remainingSignatures: patch.remainingSignatures,
    r3Fixed: patch.r3Fixed,
    r3Date: patch.r3Date,
    comment: patch.comment.slice(0, 1500),
  };

  // 2. R3 de signature (identifiant déterministe lié au dossier)
  let r3AppointmentId = base?.r3AppointmentId ?? '';
  if (patch.r3Fixed === 'oui' && patch.r3Date) {
    const r3Id = r3AppointmentId || `${id}_r3`;
    const existingR3 = await loadAppointmentIfExists(r3Id);
    if (existingR3) {
      const move = moveChildOp(existingR3, patch.r3Date, '', actor);
      if (move) plan.add(move);
    } else {
      plan.add((b) =>
        b.set(apptRef(r3Id), newAppointmentDoc({
          id: r3Id, ownerUid, ownerName, team, date: patch.r3Date, time: '', clientName,
          source: 'r3_from_r2', imported: false, kind: 'r3',
          parentAppointmentId: input.parentAppointmentId || base?.appointmentId || base?.r1AppointmentId || '',
          dossierId: id, actorUid: actor.uid,
        }))
      );
    }
    r3AppointmentId = r3Id;
  }
  fields.r3AppointmentId = r3AppointmentId;

  // 3. Report du R2 lui-même (ancienne date conservée, agenda mis à jour)
  const rescheduled = Boolean(base && input.reschedule?.date && input.reschedule.date !== base.r2Date);
  if (base && input.reschedule && rescheduled) {
    const { date, time } = input.reschedule;
    fields.r2Date = date;
    fields.r2Time = time;
    fields.refDate = date;
    fields.periodStart = getRdvPeriodStart(date);
    fields.dateHistory = pushHistory(base.dateHistory, {
      fromDate: base.r2Date, fromTime: base.r2Time, toDate: date, toTime: time,
      changedAt: nowIso(), byName: actor.name, origin: originOf(actor),
    });
    const linked = await loadAppointmentIfExists(base.appointmentId);
    if (linked && linked.status === 'a_venir') {
      if (linked.imported) {
        const newId = `${linked.id}_rep`;
        if (!(await loadAppointmentIfExists(newId))) {
          plan.add((b) =>
            b.set(apptRef(newId), newAppointmentDoc({
              id: newId, ownerUid, ownerName, team, date, time, clientName, source: 'report', imported: false,
              kind: linked.kind || 'r2', parentAppointmentId: linked.id, dossierId: id, actorUid: actor.uid,
            }))
          );
        }
        const reportAuditId = makeId('audit');
        const reportResult: AppointmentResult = {
          ...EMPTY_RESULT,
          held: 'non_fait',
          notHeldReason: 'report',
          reportDate: date,
          reportAppointmentId: newId,
          comment: 'Report saisi depuis le suivi des R2',
        };
        plan.add(
          (b) =>
            b.set(auditRef(reportAuditId), auditDoc({
              id: reportAuditId, entityType: 'appointment', entityId: linked.id, ownerUid, team, actor,
              action: 'report', summary: `R2 reporté du ${linked.date} au ${date}`,
              before: { status: linked.status, result: linked.result }, after: { status: 'non_fait', result: reportResult },
            })),
          (b) =>
            b.update(apptRef(linked.id), {
              status: 'non_fait', result: reportResult, lastAuditId: reportAuditId,
              updatedByUid: actor.uid, updatedAt: serverTimestamp(),
            })
        );
        fields.appointmentId = newId;
      } else {
        const move = moveChildOp(linked, date, time, actor);
        if (move) plan.add(move);
      }
    }
  }
  if (input.linkAppointmentId) fields.appointmentId = input.linkAppointmentId;

  // 4. Mise à jour du dossier avec son entrée d'historique (ensemble)
  const auditId = makeId('audit');
  const beforeSnapshot = base ? { ...pickDossierEditable(base), r2Date: base.r2Date } : null;
  fields.lastAuditId = auditId;
  fields.updatedByUid = actor.uid;
  fields.updatedAt = serverTimestamp();
  plan.add(
    (b) =>
      b.set(auditRef(auditId), auditDoc({
        id: auditId, entityType: 'dossier', entityId: id, ownerUid, team, actor,
        action: actor.role === 'admin' ? 'correction_admin' : base ? 'mise_a_jour_r2' : 'creation_r2',
        summary: `${clientName || 'Dossier R2'} : ${patch.status}${rescheduled ? ` · reporté au ${input.reschedule!.date}` : ''}`,
        before: beforeSnapshot,
        after: { ...patch, r2Date: fields.r2Date ?? base?.r2Date ?? input.newDossierBase?.r2Date ?? '' },
      })),
    (b) => b.update(dossierRef(id), fields)
  );
}

export interface SaveDossierInput {
  dossier: R2Dossier;
  patch: DossierEditable;
  actor: Actor;
  reschedule: { date: string; time: string } | null;
}

export async function saveDossier(input: SaveDossierInput): Promise<void> {
  const path = `r2_dossiers/${input.dossier.id}`;
  try {
    const plan = new StepPlan();
    await addDossierSteps(plan, {
      dossier: input.dossier,
      newDossierBase: null,
      patch: input.patch,
      actor: input.actor,
      parentAppointmentId: input.dossier.appointmentId || input.dossier.r1AppointmentId,
      linkAppointmentId: '',
      reschedule: input.reschedule,
    });
    await plan.run();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Historique & archivage (12 mois) — jamais de suppression automatique
// ============================================================================

export interface ArchiveCandidates {
  cutoff: string;
  appointments: Appointment[];
  dossiers: R2Dossier[];
  audits: AuditLog[];
  imports: RdvImportRecord[];
}

export async function fetchArchiveCandidates(cutoffIso: string): Promise<ArchiveCandidates> {
  try {
    const cutoffTs = Timestamp.fromDate(new Date(`${cutoffIso}T00:00:00`));
    const [a, d, l, i] = await Promise.all([
      getDocs(query(collection(db, 'appointments'), where('date', '<', cutoffIso), limit(10000))),
      getDocs(query(collection(db, 'r2_dossiers'), where('refDate', '<', cutoffIso), limit(10000))),
      getDocs(query(collection(db, 'audit_logs'), where('createdAt', '<', cutoffTs), limit(10000))),
      getDocs(query(collection(db, 'rdv_imports'), where('createdAt', '<', cutoffTs), limit(2000))),
    ]);
    return {
      cutoff: cutoffIso,
      appointments: a.docs.map((x) => toAppointment(x.data())),
      dossiers: d.docs.map((x) => toDossier(x.data())),
      audits: l.docs.map((x) => x.data() as AuditLog),
      imports: i.docs.map((x) => x.data() as RdvImportRecord),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'archive');
  }
}

export async function deleteArchiveCandidates(c: ArchiveCandidates): Promise<number> {
  const ops: Array<(b: WriteBatch) => void> = [
    ...c.appointments.map((x) => (b: WriteBatch) => b.delete(apptRef(x.id))),
    ...c.dossiers.map((x) => (b: WriteBatch) => b.delete(dossierRef(x.id))),
    ...c.audits.map((x) => (b: WriteBatch) => b.delete(auditRef(x.id))),
    ...c.imports.map((x) => (b: WriteBatch) => b.delete(doc(db, 'rdv_imports', x.id))),
  ];
  try {
    await commitInChunks(ops);
    return ops.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'archive');
  }
}

export async function fetchAppointment(id: string): Promise<Appointment | null> {
  const path = `appointments/${id}`;
  try {
    return await loadAppointment(id);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
