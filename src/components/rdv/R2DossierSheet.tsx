import React, { useState } from 'react';
import { CalendarClock, Pencil } from 'lucide-react';
import { getTeamLabel } from '../../types/activity.ts';
import { PRODUCTS, R2Dossier, YesNo } from '../../types/rdv.ts';
import { Actor, DossierEditable, pickDossierEditable, saveDossier } from '../../lib/rdvService.ts';
import { formatEuro } from '../../lib/dateUtils.ts';
import { DossierEditor, initialSignedDuring, validateDossierEditable } from './DossierEditor.tsx';
import {
  AuditTrail,
  DateHistoryList,
  describeError,
  ErrorNote,
  formatDateTimeFr,
  inputClass,
  Modal,
  R2StatusBadge,
} from './RdvShared.tsx';

const SOURCE_LABELS: Record<R2Dossier['source'], string> = {
  import: 'Importé (R2 à travailler)',
  r1: 'Fixé lors d\'un R1',
  agenda: 'Créé depuis l\'agenda',
};

export function R2DossierSheet({
  dossier,
  actor,
  isAdmin,
  onClose,
  onOpenAppointment,
}: {
  dossier: R2Dossier;
  actor: Actor;
  isAdmin: boolean;
  onClose: () => void;
  onOpenAppointment?: (appointmentId: string) => void;
}) {
  const [value, setValue] = useState<DossierEditable>(() => pickDossierEditable(dossier));
  const [signedDuring, setSignedDuring] = useState<YesNo>(() => initialSignedDuring(pickDossierEditable(dossier)));
  const [editing, setEditing] = useState(!isAdmin);
  const [reschedule, setReschedule] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const disabled = !editing || saving;

  const handleSave = async () => {
    const errors: string[] = [];
    const pendingOnly = value.status === 'a_traiter' || value.status === 'a_reprogrammer';
    if (!pendingOnly) errors.push(...validateDossierEditable(value, signedDuring));
    if (reschedule && !/^\d{4}-\d{2}-\d{2}$/.test(newDate)) errors.push('Indiquez la nouvelle date du R2.');
    if (errors.length) {
      setError(errors.join(' '));
      return;
    }
    setError('');
    setSaving(true);
    try {
      await saveDossier({
        dossier,
        patch: value,
        actor,
        reschedule: reschedule ? { date: newDate, time: newTime } : null,
      });
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  };

  const hasForecast = PRODUCTS.some((p) => typeof dossier.forecast[p.key] === 'number');

  return (
    <Modal
      title={`R2 · ${dossier.clientName || 'Client non renseigné'}`}
      subtitle={`${formatDateTimeFr(dossier.r2Date, dossier.r2Time)} · ${dossier.ownerName} · ${getTeamLabel(dossier.team, true)}`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-200 cursor-pointer">
            Fermer
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#0B162C] text-[#E5C97B] hover:bg-[#162A4D] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Enregistrement…' : isAdmin ? 'Enregistrer la correction' : 'Enregistrer'}
            </button>
          )}
        </div>
      }
    >
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <R2StatusBadge status={dossier.status} />
          <span className="text-slate-500">{SOURCE_LABELS[dossier.source]}</span>
          {dossier.appointmentId && onOpenAppointment && (
            <button type="button" className="underline text-[#0B162C] cursor-pointer" onClick={() => onOpenAppointment(dossier.appointmentId)}>
              Voir le rendez-vous dans l'agenda
            </button>
          )}
        </div>
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Client</dt>
            <dd className="font-medium text-[#0B162C]">{dossier.clientName || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Mandataire responsable</dt>
            <dd className="font-medium text-[#0B162C]">{dossier.ownerName}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Date du R2</dt>
            <dd className="font-medium text-[#0B162C]">{formatDateTimeFr(dossier.r2Date, dossier.r2Time)}</dd>
          </div>
          {dossier.productsText && (
            <div>
              <dt className="text-xs text-slate-500">Produits concernés</dt>
              <dd className="text-[#0B162C]">{dossier.productsText}</dd>
            </div>
          )}
        </dl>
        {dossier.arguments && (
          <div className="bg-[#FAF6EC] border border-[#E2C785] rounded-lg px-4 py-3">
            <p className="text-xs font-medium text-[#9A7524] mb-1">Points à argumenter</p>
            <p className="text-sm text-[#0B162C] whitespace-pre-line">{dossier.arguments}</p>
          </div>
        )}
        {hasForecast && (
          <p className="text-xs text-slate-500">
            Prévisionnel :{' '}
            {PRODUCTS.filter((p) => typeof dossier.forecast[p.key] === 'number')
              .map((p) => `${p.label} ${formatEuro(dossier.forecast[p.key] as number)}`)
              .join(' · ')}
          </p>
        )}
      </section>

      {isAdmin && !editing && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAF6EC] border border-[#E2C785] rounded-lg px-4 py-3">
          <p className="text-sm text-[#0B162C]">Consultation. Toute correction sera tracée avec votre nom.</p>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-[#0B162C] text-[#E5C97B] cursor-pointer"
          >
            <Pencil className="w-4 h-4" /> Corriger
          </button>
        </div>
      )}

      {editing && (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setReschedule((v) => !v)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0B162C] underline cursor-pointer"
          >
            <CalendarClock className="w-4 h-4 text-[#C9A24D]" />
            {reschedule ? 'Annuler le report' : 'Reporter le R2 à une nouvelle date'}
          </button>
          {reschedule && (
            <div className="flex flex-wrap gap-3 pl-4 border-l-2 border-[#E2C785]">
              <label className="block space-y-1">
                <span className="text-sm font-medium text-[#0B162C]">Nouvelle date</span>
                <input type="date" className={inputClass} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-[#0B162C]">Heure (facultatif)</span>
                <input type="time" className={inputClass} value={newTime} onChange={(e) => setNewTime(e.target.value)} />
              </label>
              <p className="w-full text-xs text-slate-500">
                L'ancienne date est conservée dans l'historique et l'agenda est mis à jour.
              </p>
            </div>
          )}
        </section>
      )}

      <DossierEditor
        forecast={dossier.forecast}
        value={value}
        onChange={setValue}
        signedDuring={signedDuring}
        onSignedDuringChange={setSignedDuring}
        disabled={disabled}
      />

      <ErrorNote message={error} />
      <DateHistoryList history={dossier.dateHistory} />
      <AuditTrail entityId={dossier.id} ownerUid={dossier.ownerUid} isAdmin={isAdmin} />
    </Modal>
  );
}
