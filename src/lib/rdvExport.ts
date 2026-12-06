import * as XLSX from 'xlsx';
import {
  APPOINTMENT_STATUS_LABELS,
  Appointment,
  AuditLog,
  NOT_HELD_REASON_LABELS,
  PRODUCTS,
  R2_STATUS_LABELS,
  R2Dossier,
  RdvImportRecord,
  SIGNATURE_STATUS_LABELS,
} from '../types/rdv.ts';
import { getActualAmounts } from './rdvLogic.ts';
import { tsMillis } from './rdvService.ts';

const teamLabel = (t: string) => (t === 'rouen' ? 'Rouen' : 'Tours');
const fmtTs = (v: unknown) => new Date(tsMillis(v)).toLocaleString('fr-FR');

function appointmentRows(list: Appointment[]) {
  return [...list]
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
    .map((a) => ({
      Centre: teamLabel(a.team),
      Mandataire: a.ownerName,
      Date: a.date,
      Heure: a.time,
      Client: a.clientName,
      'Semaine (vendredi)': a.periodStart,
      Origine: a.imported ? 'Console (posé)' : a.source === 'r2_from_r1' ? 'R2 fixé en R1' : a.source === 'r3_from_r2' ? 'R3 de signature' : 'Report',
      Statut: APPOINTMENT_STATUS_LABELS[a.status],
      Type: a.result.rdvType.toUpperCase(),
      Motif: a.result.notHeldReason ? NOT_HELD_REASON_LABELS[a.result.notHeldReason] : '',
      'Précision motif': a.result.notHeldComment,
      'Nouvelle date (report)': a.result.reportDate,
      'R2 fixé': a.result.r2Fixed,
      'Date R2': a.result.r2Date,
      Commentaire: a.result.comment,
      'Dates précédentes': a.dateHistory.map((h) => `${h.fromDate} ${h.fromTime}`.trim()).join(' | '),
      Identifiant: a.id,
    }));
}

function dossierRows(list: R2Dossier[]) {
  return [...list]
    .sort((a, b) => a.refDate.localeCompare(b.refDate))
    .map((d) => {
      const actual = getActualAmounts(d.signatures);
      const row: Record<string, string | number> = {
        Centre: teamLabel(d.team),
        Mandataire: d.ownerName,
        Client: d.clientName,
        'Date R2': d.r2Date,
        Heure: d.r2Time,
        Statut: R2_STATUS_LABELS[d.status],
        'Points à argumenter': d.arguments,
        'Produits concernés': d.productsText,
      };
      for (const p of PRODUCTS) {
        const f = d.forecast[p.key];
        const a = actual[p.key];
        row[`${p.label} prévisionnel`] = typeof f === 'number' ? f : '';
        row[`${p.label} signé`] = typeof a === 'number' ? a : '';
        row[`${p.label} différence`] = typeof f === 'number' && typeof a === 'number' ? a - f : '';
        const s = d.signatures[p.key];
        row[`${p.label} signature`] = s?.status ? SIGNATURE_STATUS_LABELS[s.status as keyof typeof SIGNATURE_STATUS_LABELS] + (s.plannedDate ? ` (${s.plannedDate})` : '') : '';
      }
      row['FMR signée'] = d.fmrSigned;
      row['Signatures restantes'] = d.remainingSignatures;
      row['R3 fixé'] = d.r3Fixed;
      row['Date R3'] = d.r3Date;
      row.Commentaire = d.comment;
      row['Dates précédentes'] = d.dateHistory.map((h) => h.fromDate).join(' | ');
      row.Identifiant = d.id;
      return row;
    });
}

export function exportRdvWorkbook(params: {
  appointments: Appointment[];
  dossiers: R2Dossier[];
  audits?: AuditLog[];
  imports?: RdvImportRecord[];
  filename: string;
}) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(appointmentRows(params.appointments)), 'Rendez-vous');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dossierRows(params.dossiers)), 'Dossiers R2');
  if (params.audits) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        params.audits.map((l) => ({
          Date: fmtTs(l.createdAt),
          Fiche: l.entityType === 'appointment' ? 'Rendez-vous' : 'Dossier R2',
          'Id fiche': l.entityId,
          Centre: teamLabel(l.team),
          Auteur: l.actorName,
          Rôle: l.actorRole === 'admin' ? 'Administrateur' : 'Mandataire',
          Action: l.action,
          Résumé: l.summary,
          Avant: l.before,
          Après: l.after,
        }))
      ),
      'Journal'
    );
  }
  if (params.imports) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        params.imports.map((i) => ({
          Date: fmtTs(i.createdAt),
          Type: i.kind === 'agenda' ? 'Agenda' : 'R2',
          Centre: teamLabel(i.team),
          Fichier: i.fileName,
          Période: `${i.periodStart} → ${i.periodEnd}`,
          Créés: i.created,
          'Mis à jour': i.updated,
          Inchangés: i.unchanged,
          Ignorés: i.skipped,
          Par: i.importedByName,
          Remarques: i.warnings.join(' | '),
        }))
      ),
      'Imports'
    );
  }
  XLSX.writeFile(wb, params.filename);
}
