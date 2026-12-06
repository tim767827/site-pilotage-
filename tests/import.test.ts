import { describe, expect, test } from 'bun:test';
import * as XLSX from 'xlsx';
import {
  autoDetectMapping,
  checkMapping,
  detectHeaderRow,
  detectStructureChange,
  extractTable,
  matchAgent,
  parseAmountCell,
  parseDateCell,
  parseRows,
  parseTimeCell,
  planAgendaImport,
  planR2Import,
  readWorkbook,
  summarizePlan,
} from '../src/lib/excelImport.ts';
import { EMPTY_RESULT, type Appointment, type R2Dossier } from '../src/types/rdv.ts';
import type { TeamUser } from '../src/types/activity.ts';

// Fichiers SYNTHÉTIQUES : ils servent à éprouver le moteur, pas à décrire le format réel de la console.
function makeWorkbook(rows: unknown[][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Export');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

const users: TeamUser[] = [
  { uid: 'u_marie', email: 'm@x.fr', fullName: 'Marie Lefèvre', role: 'mandataire', team: 'rouen', sector: '', active: true, isManaged: false },
  { uid: 'u_paul', email: 'p@x.fr', fullName: 'Paul Martin', role: 'mandataire', team: 'rouen', sector: '', active: true, isManaged: false },
  { uid: 'u_tours', email: 't@x.fr', fullName: 'Julie Bernard', role: 'mandataire', team: 'tours', sector: '', active: true, isManaged: false },
];

function appt(p: Partial<Appointment>): Appointment {
  return {
    id: 'a1', ownerUid: 'u_marie', ownerName: 'Marie Lefèvre', team: 'rouen', date: '2026-12-11', time: '',
    clientName: '', periodStart: '2026-12-11', monthKey: '2026-12', source: 'import', imported: true, kind: '',
    externalId: '', importId: 'imp', parentAppointmentId: '', dossierId: '', status: 'a_venir',
    result: { ...EMPTY_RESULT }, dateHistory: [], lastAuditId: '', updatedByUid: '', ...p,
  };
}

describe('lecture des cellules', () => {
  test('dates', () => {
    expect(parseDateCell('11/12/2026').date).toBe('2026-12-11');
    expect(parseDateCell('11/12/26 14h30')).toEqual({ date: '2026-12-11', time: '14:30' });
    expect(parseDateCell('2026-12-11T09:05:00')).toEqual({ date: '2026-12-11', time: '09:05' });
    expect(parseDateCell('vendredi 11 décembre 2026 à 14h')).toEqual({ date: '2026-12-11', time: '14:00' });
    expect(parseDateCell(46367).date).toBe('2026-12-11'); // numéro de série Excel
    expect(parseDateCell(46367.5)).toEqual({ date: '2026-12-11', time: '12:00' });
    expect(parseDateCell('31/02/2026').date).toBeNull();
    expect(parseDateCell('n/a').date).toBeNull();
  });
  test('heures', () => {
    expect(parseTimeCell(0.375)).toBe('09:00');
    expect(parseTimeCell('14h30')).toBe('14:30');
    expect(parseTimeCell('8:05')).toBe('08:05');
    expect(parseTimeCell('25:00')).toBe('');
  });
  test('montants', () => {
    expect(parseAmountCell('10 000 €')).toBe(10000);
    expect(parseAmountCell('1.250,50')).toBe(1250.5);
    expect(parseAmountCell('1,250.50')).toBe(1250.5);
    expect(parseAmountCell(5000)).toBe(5000);
    expect(parseAmountCell('')).toBeNull();
    expect(Number.isNaN(parseAmountCell('beaucoup') as number)).toBe(true);
  });
});

describe('import agenda', () => {
  const rows = [
    ['Export console — semaine'],
    [],
    ['Conseiller', 'Date RDV', 'Heure', 'Nom client', 'Prénom', 'Date de prise de RDV'],
    ['LEFEVRE Marie', '11/12/2026', '10:00', 'DURAND', 'Luc', '01/12/2026'],
    ['Paul Martin', 46368, 0.5833333333, 'Petit', 'Anne', '02/12/2026'],
    ['Inconnu Total', '12/12/2026', '', 'X', '', ''],
    ['Marie Lefevre', 'pas une date', '', 'Y', '', ''],
    ['LEFEVRE Marie', '11/12/2026', '10:00', 'DURAND', 'Luc', '01/12/2026'],
  ];
  const sheets = readWorkbook(makeWorkbook(rows));
  const headerIdx = detectHeaderRow(sheets[0].rows, 'agenda');
  const table = extractTable(sheets[0].rows, headerIdx, sheets[0].firstRowNumber);
  const mapping = autoDetectMapping(table.headers, 'agenda');

  test('en-tête et colonnes détectés sans confondre la date de prise de RDV', () => {
    expect(headerIdx).toBe(2);
    expect(mapping.mandataire).toBe('Conseiller');
    expect(mapping.date).toBe('Date RDV');
    expect(mapping.time).toBe('Heure');
    expect(mapping.client).toBe('Nom client');
    expect(mapping.clientFirstName).toBe('Prénom');
    expect(checkMapping(mapping, table.headers, 'agenda').ok).toBe(true);
  });

  test('lignes, mandataires et doublons', () => {
    const parsed = parseRows(table, mapping, 'agenda', 'rouen');
    expect(parsed[0]).toMatchObject({ agentName: 'LEFEVRE Marie', date: '2026-12-11', time: '10:00', clientName: 'DURAND Luc', rowNumber: 4 });
    expect(parsed[1]).toMatchObject({ date: '2026-12-12', time: '14:00', clientName: 'Petit Anne' });
    expect(parsed[3].errors[0]).toContain('Date illisible');

    const withOwners = parsed.map((row) => ({ row, ownerUid: matchAgent(row.agentName, users, {}, 'rouen').uid }));
    expect(withOwners.map((r) => r.ownerUid)).toEqual(['u_marie', 'u_paul', null, 'u_marie', 'u_marie']);

    const existing = [
      appt({ id: 'e1', clientName: 'Durand Luc', date: '2026-12-11', time: '10:00' }),
      appt({ id: 'e2', ownerUid: 'u_paul', clientName: 'PETIT Anne', date: '2026-12-09', time: '14:00' }),
    ];
    const plan = planAgendaImport(withOwners, existing);
    expect(plan.map((p) => p.action)).toEqual(['unchanged', 'doubt', 'error', 'error', 'skip']);
    expect(plan[1].existingId).toBe('e2');
    expect(plan[1].changes[0]).toContain('2026-12-09 → 2026-12-12');
    expect(summarizePlan(plan)).toMatchObject({ unchanged: 1, doubt: 1, error: 2, skip: 1 });
  });

  test('un résultat déjà saisi n\'est jamais mis à jour sans confirmation si la date change', () => {
    const existing = [appt({ id: 'e1', externalId: 'R-1', clientName: 'Durand Luc', date: '2026-12-10', status: 'fait' })];
    const row = { ...parseRows(table, mapping, 'agenda', 'rouen')[0], externalId: 'R-1' };
    const plan = planAgendaImport([{ row, ownerUid: 'u_marie' }], existing);
    expect(plan[0].action).toBe('doubt');
  });

  test('changement de structure détecté', () => {
    const missing = detectStructureChange(
      { headers: [], mapping: { mandataire: 'Conseiller', date: 'Date du rendez-vous' } },
      table.headers
    );
    expect(missing).toEqual(['Date du rendez-vous']);
  });
});

describe('association des mandataires', () => {
  test('alias, autre centre, ambiguïté', () => {
    expect(matchAgent('M. LEFEVRE', users, { 'lefevre m': 'u_marie' }, 'rouen')).toMatchObject({ uid: 'u_marie', how: 'alias' });
    const other = matchAgent('Julie Bernard', users, {}, 'rouen');
    expect(other.uid).toBeNull();
    expect(other.otherTeam).toBe(true);
    expect(matchAgent('Lefèvre', users, {}, 'rouen').suggestions).toContain('u_marie');
  });
});

describe('import R2', () => {
  const rows = [
    ['Mandataire', 'Client', 'Date R2', 'Points à argumenter', 'Produits', 'CU', 'PER', 'Assurance vie', 'Montant ADE', 'Prévoyance'],
    ['Paul Martin', 'Petit Anne', '15/12/2026', 'Retraite, fiscalité', 'CU, PER', '10 000 €', '5000', '', 'abc', ''],
    ['Paul Martin', '', '', '', '', '', '', '', '', ''],
  ];
  const sheets = readWorkbook(makeWorkbook(rows));
  const table = extractTable(sheets[0].rows, detectHeaderRow(sheets[0].rows, 'r2'));
  const mapping = autoDetectMapping(table.headers, 'r2');

  test('colonnes produits', () => {
    expect(mapping).toMatchObject({
      mandataire: 'Mandataire', client: 'Client', date: 'Date R2', arguments: 'Points à argumenter',
      products: 'Produits', fc_cu: 'CU', fc_per: 'PER', fc_av: 'Assurance vie', fc_ade: 'Montant ADE', fc_prev: 'Prévoyance',
    });
  });

  test('montants prévisionnels, données manquantes non inventées', () => {
    const parsed = parseRows(table, mapping, 'r2', 'rouen');
    expect(parsed[0].forecast).toEqual({ cu: 10000, per: 5000 });
    expect(parsed[0].warnings.join()).toContain('ADE illisible');
    expect(parsed[1].errors.join()).toContain('impossible à identifier');

    const dossier: R2Dossier = {
      id: 'd1', ownerUid: 'u_paul', ownerName: 'Paul Martin', team: 'rouen', clientName: 'PETIT Anne', r2Date: '2026-12-15',
      r2Time: '', refDate: '2026-12-15', periodStart: '2026-12-11', source: 'r1', importId: '', externalId: '', arguments: '',
      productsText: '', forecast: {}, status: 'a_traiter', signatures: { cu: { status: 'signe', amount: 8000, plannedDate: '', signedDate: '' } },
      fmrSigned: '', remainingSignatures: '', r3Fixed: '', r3Date: '', r3AppointmentId: '', appointmentId: '', r1AppointmentId: '',
      comment: '', dateHistory: [], lastAuditId: '', updatedByUid: '',
    };
    const plan = planR2Import(parsed.map((row) => ({ row, ownerUid: 'u_paul' })), [dossier], [appt({ id: 'ag', ownerUid: 'u_paul', clientName: 'Petit Anne', date: '2026-12-15' })]);
    expect(plan[0]).toMatchObject({ action: 'update', existingId: 'd1', linkAppointmentId: 'ag' });
    expect(plan[0].changes).toContain('prévisionnel CU');
    expect(plan[1].action).toBe('error');
  });
});
