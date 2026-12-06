// Tests des règles Firestore (rendez-vous, R2, journal, imports).
// Lancer : firebase emulators:start --only firestore  puis  node tests/firestore-rules.emulator.mjs
// (dépendances de test : @firebase/rules-unit-testing, firebase ; port via FIRESTORE_EMULATOR_PORT).
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, updateDoc, collection, query, where, writeBatch, serverTimestamp, deleteDoc } from 'firebase/firestore';
import fs from 'fs';

const env = await initializeTestEnvironment({
  projectId: 'demo-rdv',
  firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_PORT || 8080) },
});

const ADMIN = 'admin1', MARIE = 'marie', PAUL = 'paul';
const EMPTY = { held: '', notHeldReason: '', notHeldComment: '', reportDate: '', reportAppointmentId: '', rdvType: '', r2Fixed: '', r2Date: '', r2Time: '', r2AppointmentId: '', dossierId: '', comment: '' };
const appt = (id, owner, extra = {}) => ({ id, ownerUid: owner, ownerName: owner, team: 'rouen', date: '2026-12-11', time: '10:00', clientName: 'Durand Luc', periodStart: '2026-12-11', monthKey: '2026-12', source: 'import', imported: true, kind: '', externalId: '', importId: 'imp1', parentAppointmentId: '', dossierId: '', status: 'a_venir', result: { ...EMPTY }, dateHistory: [], lastAuditId: '', updatedByUid: ADMIN, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
const dossier = (id, owner, extra = {}) => ({ id, ownerUid: owner, ownerName: owner, team: 'rouen', clientName: 'Petit Anne', r2Date: '2026-12-15', r2Time: '', refDate: '2026-12-15', periodStart: '2026-12-11', source: 'import', importId: 'imp2', externalId: '', arguments: 'Retraite', productsText: 'CU', forecast: { cu: 10000 }, status: 'a_traiter', signatures: {}, fmrSigned: '', remainingSignatures: '', r3Fixed: '', r3Date: '', r3AppointmentId: '', appointmentId: '', r1AppointmentId: '', comment: '', dateHistory: [], lastAuditId: '', updatedByUid: ADMIN, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
const audit = (id, entityId, owner, actor, role, entityType = 'appointment') => ({ id, entityType, entityId, ownerUid: owner, team: 'rouen', actorUid: actor, actorName: actor, actorRole: role, action: 'saisie_resultat', summary: 's', before: '{}', after: '{}', createdAt: serverTimestamp() });

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', ADMIN), { uid: ADMIN, email: 'a@x.fr', createdAt: new Date() });
  for (const u of [MARIE, PAUL]) await setDoc(doc(db, 'users', u), { uid: u, email: `${u}@x.fr`, fullName: u, role: 'mandataire', approvalStatus: 'approved', team: 'rouen', sector: '', active: true, isManaged: false, createdAt: new Date(), updatedAt: new Date() });
  await setDoc(doc(db, 'appointments', 'a_marie'), { ...appt('a_marie', MARIE), createdAt: new Date(), updatedAt: new Date() });
  await setDoc(doc(db, 'appointments', 'a_paul'), { ...appt('a_paul', PAUL), createdAt: new Date(), updatedAt: new Date() });
  await setDoc(doc(db, 'users', 'pending'), { uid: 'pending', email: 'p@x.fr', fullName: 'p', role: 'mandataire', approvalStatus: 'pending', team: 'rouen', sector: '', active: false, isManaged: false, createdAt: new Date(), updatedAt: new Date() });
  await setDoc(doc(db, 'users', 'legacy'), { uid: 'legacy', email: 'l@x.fr', fullName: 'l', role: 'mandataire', sector: '', active: true, isManaged: false, createdAt: new Date(), updatedAt: new Date() });
  await setDoc(doc(db, 'missions', 'm1'), { id: 'm1', title: 't', description: '', assignedToUid: MARIE, assignedToName: 'marie', team: 'rouen', createdByUid: ADMIN, status: 'todo', createdDate: '2026-12-01', dueDate: '', completionComment: '', completedAt: '', createdAt: new Date(), updatedAt: new Date() });
  await setDoc(doc(db, 'r2_dossiers', 'd_marie'), { ...dossier('d_marie', MARIE), createdAt: new Date(), updatedAt: new Date() });
});

const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@x.fr`, email_verified: true }).firestore();
const admin = as(ADMIN), marie = as(MARIE);
let pass = 0, fail = 0;
async function check(name, p) { try { await p; console.log('  ok  ', name); pass++; } catch (e) { console.log('  FAIL', name, '-', e.message.split('\n')[0]); fail++; } }

console.log('Lecture');
await check('mandataire lit son RDV', assertSucceeds(getDoc(doc(marie, 'appointments', 'a_marie'))));
await check('mandataire ne lit pas le RDV d\'un autre', assertFails(getDoc(doc(marie, 'appointments', 'a_paul'))));
await check('mandataire liste ses RDV filtrés', assertSucceeds(getDocs(query(collection(marie, 'appointments'), where('ownerUid', '==', MARIE)))));
await check('mandataire ne liste pas tous les RDV', assertFails(getDocs(collection(marie, 'appointments'))));
await check('mandataire ne lit pas les dossiers des autres (liste)', assertFails(getDocs(query(collection(marie, 'r2_dossiers'), where('ownerUid', '==', PAUL)))));
await check('admin lit tout (plage de dates)', assertSucceeds(getDocs(query(collection(admin, 'appointments'), where('date', '>=', '2026-12-01'), where('date', '<=', '2026-12-31')))));

console.log('Création');
await check('mandataire ne crée pas de RDV posé (import)', assertFails(setDoc(doc(marie, 'appointments', 'x1'), appt('x1', MARIE, { updatedByUid: MARIE }))));
await check('mandataire ne crée pas de RDV libre sans parent', assertFails(setDoc(doc(marie, 'appointments', 'x2'), appt('x2', MARIE, { source: 'report', imported: false, importId: '', updatedByUid: MARIE }))));
await check('mandataire ne crée pas un R2 rattaché au RDV d\'un autre', assertFails(setDoc(doc(marie, 'appointments', 'x3'), appt('x3', MARIE, { source: 'r2_from_r1', imported: false, importId: '', parentAppointmentId: 'a_paul', updatedByUid: MARIE }))));
await check('mandataire ne crée pas de dossier avec prévisionnel', assertFails(setDoc(doc(marie, 'r2_dossiers', 'dx'), dossier('dx', MARIE, { source: 'r1', importId: '', updatedByUid: MARIE }))));
await check('mandataire ne crée pas d\'import', assertFails(setDoc(doc(marie, 'rdv_imports', 'i1'), { id: 'i1' })));
await check('mandataire ne lit pas les paramètres d\'import', assertFails(getDoc(doc(marie, 'import_settings', 'rouen'))));

console.log('Saisie de résultat (R1 -> R2 fixé)');
{
  const b = writeBatch(marie);
  b.set(doc(marie, 'audit_logs', 'au1'), audit('au1', 'a_marie', MARIE, MARIE, 'mandataire'));
  b.set(doc(marie, 'appointments', 'c_r2'), appt('c_r2', MARIE, { source: 'r2_from_r1', imported: false, importId: '', kind: 'r2', date: '2026-12-18', periodStart: '2026-12-18', parentAppointmentId: 'a_marie', dossierId: 'd_new', updatedByUid: MARIE }));
  b.set(doc(marie, 'r2_dossiers', 'd_new'), dossier('d_new', MARIE, { source: 'r1', importId: '', arguments: '', productsText: '', forecast: {}, appointmentId: 'c_r2', r1AppointmentId: 'a_marie', updatedByUid: MARIE }));
  b.update(doc(marie, 'appointments', 'a_marie'), { status: 'fait', result: { ...EMPTY, held: 'fait', rdvType: 'r1', r2Fixed: 'oui', r2Date: '2026-12-18', r2AppointmentId: 'c_r2' }, lastAuditId: 'au1', updatedByUid: MARIE, updatedAt: serverTimestamp() });
  await check('lot complet accepté', assertSucceeds(b.commit()));
}
await check('résultat modifié SANS historique refusé', assertFails(updateDoc(doc(marie, 'appointments', 'a_marie'), { result: { ...EMPTY, held: 'non_fait', notHeldReason: 'absent' }, status: 'non_fait', updatedByUid: MARIE, updatedAt: serverTimestamp() })));
await check('statut incohérent avec le résultat refusé', assertFails((async () => { const b = writeBatch(marie); b.set(doc(marie, 'audit_logs', 'au2'), audit('au2', 'a_marie', MARIE, MARIE, 'mandataire')); b.update(doc(marie, 'appointments', 'a_marie'), { status: 'a_venir', lastAuditId: 'au2', updatedByUid: MARIE, updatedAt: serverTimestamp() }); await b.commit(); })()));
await check('mandataire ne change pas la date d\'un RDV de la console', assertFails(updateDoc(doc(marie, 'appointments', 'a_marie'), { date: '2026-12-12', monthKey: '2026-12', dateHistory: [{ x: 1 }], updatedByUid: MARIE, updatedAt: serverTimestamp() })));
await check('mandataire déplace son R2 créé (avec historique)', assertSucceeds(updateDoc(doc(marie, 'appointments', 'c_r2'), { date: '2026-12-19', periodStart: '2026-12-18', dateHistory: [{ fromDate: '2026-12-18' }], updatedByUid: MARIE, updatedAt: serverTimestamp() })));
await check('déplacement sans historique refusé', assertFails(updateDoc(doc(marie, 'appointments', 'c_r2'), { date: '2026-12-20', updatedByUid: MARIE, updatedAt: serverTimestamp() })));
await check('mandataire ne modifie pas le RDV d\'un autre', assertFails((async () => { const b = writeBatch(marie); b.set(doc(marie, 'audit_logs', 'au3'), audit('au3', 'a_paul', MARIE, MARIE, 'mandataire')); b.update(doc(marie, 'appointments', 'a_paul'), { status: 'fait', result: { ...EMPTY, held: 'fait', rdvType: 'r1', r2Fixed: 'non' }, lastAuditId: 'au3', updatedByUid: MARIE, updatedAt: serverTimestamp() }); await b.commit(); })()));
await check('auteur du journal falsifié refusé', assertFails(setDoc(doc(marie, 'audit_logs', 'au4'), audit('au4', 'a_marie', MARIE, ADMIN, 'admin'))));
await check('journal non modifiable', assertFails(updateDoc(doc(marie, 'audit_logs', 'au1'), { summary: 'x' })));
await check('journal non supprimable par le mandataire', assertFails(deleteDoc(doc(marie, 'audit_logs', 'au1'))));

console.log('Dossier R2');
await check('mandataire ne modifie pas le prévisionnel', assertFails(updateDoc(doc(marie, 'r2_dossiers', 'd_marie'), { forecast: { cu: 1 }, updatedByUid: MARIE, updatedAt: serverTimestamp() })));
await check('mandataire ne modifie pas les points à argumenter', assertFails(updateDoc(doc(marie, 'r2_dossiers', 'd_marie'), { arguments: 'x', updatedByUid: MARIE, updatedAt: serverTimestamp() })));
{
  const b = writeBatch(marie);
  b.set(doc(marie, 'audit_logs', 'au5'), audit('au5', 'd_marie', MARIE, MARIE, 'mandataire', 'dossier'));
  b.set(doc(marie, 'appointments', 'r3'), appt('r3', MARIE, { source: 'r3_from_r2', imported: false, importId: '', kind: 'r3', date: '2026-12-22', periodStart: '2026-12-18', dossierId: 'd_marie', updatedByUid: MARIE }));
  b.update(doc(marie, 'r2_dossiers', 'd_marie'), { status: 'vente_partielle', signatures: { cu: { status: 'signe', amount: 8000, plannedDate: '', signedDate: '2026-12-15' }, per: { status: 'reporte', amount: null, plannedDate: '2026-12-22', signedDate: '' } }, fmrSigned: 'oui', remainingSignatures: 'oui', r3Fixed: 'oui', r3Date: '2026-12-22', r3AppointmentId: 'r3', lastAuditId: 'au5', updatedByUid: MARIE, updatedAt: serverTimestamp() });
  await check('signatures + R3 rattaché au dossier (sans RDV parent) accepté', assertSucceeds(b.commit()));
}
await check('signatures sans historique refusées', assertFails(updateDoc(doc(marie, 'r2_dossiers', 'd_marie'), { status: 'vente_realisee', updatedByUid: MARIE, updatedAt: serverTimestamp() })));
await check('montant signé négatif refusé', assertFails((async () => { const b = writeBatch(marie); b.set(doc(marie, 'audit_logs', 'au6'), audit('au6', 'd_marie', MARIE, MARIE, 'mandataire', 'dossier')); b.update(doc(marie, 'r2_dossiers', 'd_marie'), { signatures: { cu: { status: 'signe', amount: -5, plannedDate: '', signedDate: '' } }, lastAuditId: 'au6', updatedByUid: MARIE, updatedAt: serverTimestamp() }); await b.commit(); })()));

console.log('Administrateur');
await check('correction admin avec historique', assertSucceeds((async () => { const b = writeBatch(admin); b.set(doc(admin, 'audit_logs', 'au7'), audit('au7', 'a_marie', MARIE, ADMIN, 'admin')); b.update(doc(admin, 'appointments', 'a_marie'), { status: 'non_fait', result: { ...EMPTY, held: 'non_fait', notHeldReason: 'absent' }, lastAuditId: 'au7', updatedByUid: ADMIN, updatedAt: serverTimestamp() }); await b.commit(); })()));
await check('correction admin sans historique refusée', assertFails(updateDoc(doc(admin, 'appointments', 'a_marie'), { status: 'a_venir', result: { ...EMPTY }, updatedByUid: ADMIN, updatedAt: serverTimestamp() })));
await check('import de 400 RDV en un lot (limite d\'accès des règles)', assertSucceeds((async () => { const b = writeBatch(admin); for (let i = 0; i < 400; i++) b.set(doc(admin, 'appointments', `imp_${i}`), appt(`imp_${i}`, i % 2 ? MARIE : PAUL)); await b.commit(); })()));
await check('historique d\'import créé', assertSucceeds(setDoc(doc(admin, 'rdv_imports', 'imp1'), { id: 'imp1', kind: 'agenda', team: 'rouen', fileName: 'f.xlsx', sheetName: 'S', periodStart: '2026-12-11', periodEnd: '2026-12-17', importedByUid: ADMIN, importedByName: 'Admin', rowsTotal: 3, created: 2, updated: 1, unchanged: 0, skipped: 0, status: 'success', warnings: [], createdAt: serverTimestamp() })));
await check('paramètres d\'import enregistrés', assertSucceeds(setDoc(doc(admin, 'import_settings', 'rouen'), { id: 'rouen', team: 'rouen', aliases: { 'lefevre marie': MARIE }, agendaMapping: { headers: ['A'], mapping: { date: 'A' } }, r2Mapping: null, updatedAt: serverTimestamp() })));
await check('mise à jour import : date changée avec historique', assertSucceeds(updateDoc(doc(admin, 'appointments', 'imp_0'), { date: '2026-12-12', dateHistory: [{ fromDate: '2026-12-11' }], updatedByUid: ADMIN, updatedAt: serverTimestamp() })));

console.log('Existant inchangé');
await check('mandataire lit son profil', assertSucceeds(getDoc(doc(marie, 'users', MARIE))));
await check('mandataire ne s\'auto-promeut pas', assertFails(updateDoc(doc(marie, 'users', MARIE), { role: 'admin', updatedAt: serverTimestamp() })));

const kpi = (owner) => ({ ownerUid: owner, team: 'rouen', date: '2026-12-06', monthKey: '2026-12', recommandations: 1, rdvPoses: 2, rdvVus: 1, r2Vendus: 0, r2Realises: 0, chiffreAffaires: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
await check('saisie quotidienne : mandataire validé crée sa ligne', assertSucceeds(setDoc(doc(marie, 'daily_activities', 'marie_2026-12-06'), kpi(MARIE))));
await check('saisie quotidienne : compte en attente refusé', assertFails(setDoc(doc(as('pending'), 'daily_activities', 'pending_2026-12-06'), kpi('pending'))));
await check('saisie quotidienne : ancien compte sans statut accepté', assertSucceeds(setDoc(doc(as('legacy'), 'daily_activities', 'legacy_2026-12-06'), { ...kpi('legacy'), team: 'tours' })));
await check('missions : mandataire met à jour son statut', assertSucceeds(updateDoc(doc(marie, 'missions', 'm1'), { status: 'done', completionComment: 'ok', completedAt: '2026-12-06', updatedAt: serverTimestamp() })));
await check('actualités : compte en attente ne lit pas', assertFails(getDocs(collection(as('pending'), 'announcements'))));
await check('actualités : mandataire validé lit', assertSucceeds(getDocs(collection(marie, 'announcements'))));
await check('compte en attente ne lit pas l\'agenda', assertFails(getDocs(query(collection(as('pending'), 'appointments'), where('ownerUid', '==', 'pending')))));

console.log(`\n${pass} réussis, ${fail} échoués`);
await env.cleanup();
process.exit(fail ? 1 : 0);
