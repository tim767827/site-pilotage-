import React, { useState } from 'react';
import { Archive, Download, Trash2 } from 'lucide-react';
import { RETENTION_MONTHS } from '../../types/rdv.ts';
import { ArchiveCandidates, deleteArchiveCandidates, fetchArchiveCandidates } from '../../lib/rdvService.ts';
import { exportRdvWorkbook } from '../../lib/rdvExport.ts';
import { formatFullDateFr, formatIsoDate, getTodayIso } from '../../lib/dateUtils.ts';
import { describeError, ErrorNote, inputClass } from './RdvShared.tsx';

function defaultCutoff(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - RETENTION_MONTHS);
  return formatIsoDate(d);
}

/**
 * Archivage manuel : rien n'est jamais supprimé automatiquement.
 * Étapes obligatoires : recherche → export Excel → saisie de confirmation → suppression.
 */
export function ArchivePanel() {
  const [cutoff, setCutoff] = useState(defaultCutoff());
  const [candidates, setCandidates] = useState<ArchiveCandidates | null>(null);
  const [exported, setExported] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const maxCutoff = defaultCutoff();
  const total = candidates
    ? candidates.appointments.length + candidates.dossiers.length + candidates.audits.length + candidates.imports.length
    : 0;

  const search = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    setExported(false);
    setConfirmText('');
    try {
      setCandidates(await fetchArchiveCandidates(cutoff));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const doExport = () => {
    if (!candidates) return;
    exportRdvWorkbook({
      appointments: candidates.appointments,
      dossiers: candidates.dossiers,
      audits: candidates.audits,
      imports: candidates.imports,
      filename: `archive_rdv_avant_${candidates.cutoff}_export_${getTodayIso()}.xlsx`,
    });
    setExported(true);
  };

  const doDelete = async () => {
    if (!candidates || !exported || confirmText !== 'SUPPRIMER') return;
    setBusy(true);
    setError('');
    try {
      const n = await deleteArchiveCandidates(candidates);
      setMessage(`${n} élément(s) supprimé(s) après export.`);
      setCandidates(null);
      setExported(false);
      setConfirmText('');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div>
        <h3 className="text-base font-semibold text-[#0B162C] flex items-center gap-2">
          <Archive className="w-4 h-4 text-[#C9A24D]" /> Historique et archivage ({RETENTION_MONTHS} mois)
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Les données sont conservées {RETENTION_MONTHS} mois. Aucune suppression automatique : exportez puis confirmez manuellement.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-xs text-slate-500">Données antérieures au</span>
          <input type="date" className={inputClass} value={cutoff} max={maxCutoff} onChange={(e) => e.target.value && setCutoff(e.target.value <= maxCutoff ? e.target.value : maxCutoff)} />
        </label>
        <button type="button" disabled={busy} onClick={() => void search()} className="px-4 py-2 rounded-lg text-sm font-semibold border border-[#0B162C] text-[#0B162C] hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
          Rechercher
        </button>
      </div>

      {candidates && (
        <div className="space-y-3">
          <p className="text-sm text-[#0B162C]">
            Avant le {formatFullDateFr(candidates.cutoff)} : {candidates.appointments.length} rendez-vous, {candidates.dossiers.length} dossiers R2,{' '}
            {candidates.audits.length} entrées de journal, {candidates.imports.length} imports.
          </p>
          {total > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={doExport} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-[#0B162C] text-[#E5C97B] cursor-pointer">
                <Download className="w-4 h-4" /> 1. Exporter en Excel
              </button>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-slate-600">2. Tapez SUPPRIMER :</span>
                <input className={`${inputClass} w-36`} value={confirmText} disabled={!exported} onChange={(e) => setConfirmText(e.target.value)} />
              </label>
              <button
                type="button"
                disabled={!exported || confirmText !== 'SUPPRIMER' || busy}
                onClick={() => void doDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-rose-700 text-white disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" /> 3. Supprimer
              </button>
            </div>
          )}
          {!exported && total > 0 && <p className="text-xs text-slate-500">La suppression n'est possible qu'après l'export.</p>}
        </div>
      )}
      <ErrorNote message={error} />
      {message && <p className="text-sm text-emerald-800">{message}</p>}
    </section>
  );
}
