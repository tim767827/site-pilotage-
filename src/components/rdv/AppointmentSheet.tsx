import React, { useEffect, useMemo, useState } from 'react';
import { FolderOpen, Pencil } from 'lucide-react';
import {
  Appointment,
  AppointmentResult,
  EMPTY_RESULT,
  NOT_HELD_REASON_LABELS,
  NotHeldReason,
  R2Dossier,
  YesNo,
} from '../../types/rdv.ts';
import { deriveAppointmentStatus, validateAppointmentResult } from '../../lib/rdvLogic.ts';
import {
  Actor,
  DossierEditable,
  pickDossierEditable,
  saveAppointmentResult,
  subscribeOwnerDossiers,
} from '../../lib/rdvService.ts';
import { normalizePersonName } from '../../lib/excelImport.ts';
import { getTeamLabel } from '../../types/activity.ts';
import {
  AppointmentStatusBadge,
  AuditTrail,
  ChoiceGroup,
  DateHistoryList,
  describeError,
  ErrorNote,
  formatDateTimeFr,
  inputClass,
  KindBadge,
  Modal,
} from './RdvShared.tsx';
import { DossierEditor, initialSignedDuring, validateDossierEditable } from './DossierEditor.tsx';

const OPEN_DOSSIER_STATUSES = ['a_traiter', 'a_reprogrammer', 'rdv_realise'];

/** Dossier R2 à utiliser pour un R2/R3 : celui lié, sinon un dossier ouvert du même client. */
export function findDossierForAppointment(appt: Appointment, dossiers: R2Dossier[]): R2Dossier | null {
  if (appt.dossierId) {
    const linked = dossiers.find((d) => d.id === appt.dossierId);
    if (linked) return linked;
  }
  const client = normalizePersonName(appt.clientName);
  if (!client) return null;
  const candidates = dossiers
    .filter((d) => normalizePersonName(d.clientName) === client && (OPEN_DOSSIER_STATUSES.includes(d.status) || d.appointmentId === appt.id))
    .sort((a, b) => Math.abs(Date.parse(a.refDate) - Date.parse(appt.date)) - Math.abs(Date.parse(b.refDate) - Date.parse(appt.date)));
  return candidates[0] ?? null;
}

export function AppointmentSheet({
  appointment,
  actor,
  isAdmin,
  onClose,
  onOpenDossier,
}: {
  appointment: Appointment;
  actor: Actor;
  isAdmin: boolean;
  onClose: () => void;
  onOpenDossier?: (dossierId: string) => void;
}) {
  const [dossiers, setDossiers] = useState<R2Dossier[] | null>(null);
  const [result, setResult] = useState<AppointmentResult>({ ...EMPTY_RESULT, ...appointment.result });
  const [editing, setEditing] = useState(!isAdmin);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [dossierValue, setDossierValue] = useState<DossierEditable | null>(null);
  const [signedDuring, setSignedDuring] = useState<YesNo>('');

  useEffect(() => subscribeOwnerDossiers(appointment.ownerUid, setDossiers), [appointment.ownerUid]);

  const dossier = useMemo(
    () => (dossiers ? findDossierForAppointment(appointment, dossiers) : null),
    [appointment, dossiers]
  );

  // Initialise l'éditeur du dossier une fois les dossiers chargés.
  useEffect(() => {
    if (dossiers === null || dossierValue !== null) return;
    const init = pickDossierEditable(dossier);
    // Un R2 qui vient d'avoir lieu n'est plus « à traiter ».
    if (init.status === 'a_traiter' || init.status === 'a_reprogrammer') init.status = 'rdv_realise';
    setDossierValue(init);
    setSignedDuring(dossier ? initialSignedDuring(init) : '');
  }, [dossiers, dossier, dossierValue]);

  const set = (patch: Partial<AppointmentResult>) => setResult((r) => ({ ...r, ...patch }));
  const needsDossier = result.held === 'fait' && (result.rdvType === 'r2' || result.rdvType === 'r3');
  const disabled = !editing || saving;

  const handleSave = async () => {
    const errors = validateAppointmentResult(result);
    if (needsDossier && dossierValue) errors.push(...validateDossierEditable(dossierValue, signedDuring));
    if (errors.length > 0) {
      setError(errors.join(' '));
      return;
    }
    setError('');
    setSaving(true);
    try {
      await saveAppointmentResult({
        appointment,
        result,
        actor,
        dossier,
        dossierPatch: needsDossier ? dossierValue : null,
      });
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  };

  const status = deriveAppointmentStatus(result);
  const typeOptions: Array<{ value: 'r1' | 'r2' | 'r3'; label: string }> = [
    { value: 'r1', label: 'R1 · premier rendez-vous' },
    { value: 'r2', label: 'R2 · deuxième rendez-vous' },
  ];
  if (appointment.kind === 'r3' || result.rdvType === 'r3' || appointment.source === 'r3_from_r2') {
    typeOptions.push({ value: 'r3', label: 'R3 · signature' });
  }

  return (
    <Modal
      title={appointment.clientName || 'Rendez-vous (client non renseigné)'}
      subtitle={`${formatDateTimeFr(appointment.date, appointment.time)} · ${appointment.ownerName} · ${getTeamLabel(appointment.team, true)}`}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            Statut après enregistrement : <AppointmentStatusBadge status={status} />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-200 cursor-pointer">
              Fermer
            </button>
            {editing && (
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving || dossiers === null}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#0B162C] text-[#E5C97B] hover:bg-[#162A4D] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Enregistrement…' : isAdmin ? 'Enregistrer la correction' : 'Enregistrer le résultat'}
              </button>
            )}
          </div>
        </div>
      }
    >
      <section className="flex flex-wrap items-center gap-2 text-xs">
        <AppointmentStatusBadge status={appointment.status} />
        <KindBadge kind={appointment.kind} />
        <span className="text-slate-500">
          {appointment.imported ? 'Importé depuis la console' : appointment.source === 'r2_from_r1' ? 'R2 fixé lors d\'un R1' : appointment.source === 'r3_from_r2' ? 'R3 de signature' : 'Rendez-vous reporté'}
        </span>
        {dossier && onOpenDossier && (
          <button
            type="button"
            onClick={() => onOpenDossier(dossier.id)}
            className="inline-flex items-center gap-1 text-[#0B162C] underline cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" /> Fiche R2
          </button>
        )}
      </section>

      {isAdmin && !editing && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAF6EC] border border-[#E2C785] rounded-lg px-4 py-3">
          <p className="text-sm text-[#0B162C]">
            Consultation. Toute correction sera tracée dans l'historique avec votre nom.
          </p>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-[#0B162C] text-[#E5C97B] cursor-pointer"
          >
            <Pencil className="w-4 h-4" /> Corriger
          </button>
        </div>
      )}

      <ChoiceGroup
        label="Le rendez-vous a-t-il eu lieu ?"
        value={result.held}
        options={[
          { value: 'fait', label: 'Rendez-vous fait' },
          { value: 'non_fait', label: 'Rendez-vous non fait' },
        ]}
        onChange={(v) => set({ held: v })}
        disabled={disabled}
      />

      {result.held === 'non_fait' && (
        <div className="pl-4 border-l-2 border-[#E2C785] space-y-4">
          <ChoiceGroup
            label="Motif"
            value={result.notHeldReason}
            options={(Object.keys(NOT_HELD_REASON_LABELS) as NotHeldReason[]).map((k) => ({ value: k, label: NOT_HELD_REASON_LABELS[k] }))}
            onChange={(v) => set({ notHeldReason: v })}
            disabled={disabled}
          />
          {result.notHeldReason === 'report' && (
            <label className="block space-y-1 max-w-xs">
              <span className="text-sm font-medium text-[#0B162C]">Nouvelle date</span>
              <input type="date" className={inputClass} value={result.reportDate} disabled={disabled} onChange={(e) => set({ reportDate: e.target.value })} />
              <span className="text-xs text-slate-500">Un nouveau rendez-vous sera ajouté à l'agenda ; celui-ci reste dans l'historique.</span>
            </label>
          )}
          {(result.notHeldReason === 'autre' || result.notHeldReason === 'annulation') && (
            <label className="block space-y-1">
              <span className="text-sm font-medium text-[#0B162C]">
                {result.notHeldReason === 'autre' ? 'Précisez le motif' : 'Précision (facultatif)'}
              </span>
              <input className={inputClass} maxLength={500} value={result.notHeldComment} disabled={disabled} onChange={(e) => set({ notHeldComment: e.target.value })} />
            </label>
          )}
        </div>
      )}

      {result.held === 'fait' && (
        <div className="pl-4 border-l-2 border-[#E2C785] space-y-5">
          <ChoiceGroup label="Quel était le type de rendez-vous ?" value={result.rdvType} options={typeOptions} onChange={(v) => set({ rdvType: v })} disabled={disabled} />

          {result.rdvType === 'r1' && (
            <>
              <ChoiceGroup
                label="Un R2 a-t-il été fixé ?"
                value={result.r2Fixed}
                options={[
                  { value: 'oui', label: 'Oui' },
                  { value: 'non', label: 'Non' },
                ]}
                onChange={(v) => set({ r2Fixed: v })}
                disabled={disabled}
              />
              {result.r2Fixed === 'oui' && (
                <div className="flex flex-wrap gap-3">
                  <label className="block space-y-1">
                    <span className="text-sm font-medium text-[#0B162C]">Date du R2</span>
                    <input type="date" className={inputClass} value={result.r2Date} disabled={disabled} onChange={(e) => set({ r2Date: e.target.value })} />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-sm font-medium text-[#0B162C]">Heure (facultatif)</span>
                    <input type="time" className={inputClass} value={result.r2Time} disabled={disabled} onChange={(e) => set({ r2Time: e.target.value })} />
                  </label>
                  <p className="w-full text-xs text-slate-500">
                    Le R2 sera ajouté à votre agenda et relié à ce R1 et au dossier du client.
                  </p>
                </div>
              )}
            </>
          )}

          {needsDossier && dossierValue && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                {dossier
                  ? `Dossier R2 associé${dossier.source === 'import' ? ' (importé, avec prévisionnel)' : ''}.`
                  : 'Aucun dossier R2 trouvé pour ce client : il sera créé.'}
              </p>
              <DossierEditor
                forecast={dossier?.forecast ?? {}}
                value={dossierValue}
                onChange={setDossierValue}
                signedDuring={signedDuring}
                onSignedDuringChange={setSignedDuring}
                disabled={disabled}
              />
            </div>
          )}
        </div>
      )}

      {result.held !== '' && (
        <label className="block space-y-1">
          <span className="text-sm font-medium text-[#0B162C]">Commentaire du rendez-vous (facultatif)</span>
          <textarea className={inputClass} rows={2} maxLength={1500} value={result.comment} disabled={disabled} onChange={(e) => set({ comment: e.target.value })} />
        </label>
      )}

      <ErrorNote message={error} />
      <DateHistoryList history={appointment.dateHistory} />
      <AuditTrail entityId={appointment.id} ownerUid={appointment.ownerUid} isAdmin={isAdmin} />
    </Modal>
  );
}
