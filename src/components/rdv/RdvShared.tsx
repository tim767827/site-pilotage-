import React, { useEffect, useState } from 'react';
import { History, X } from 'lucide-react';
import {
  APPOINTMENT_STATUS_LABELS,
  AppointmentStatus,
  AuditLog,
  DateChange,
  R2_STATUS_LABELS,
  R2Status,
} from '../../types/rdv.ts';
import { ObjectiveProgress } from '../../lib/rdvLogic.ts';
import { subscribeEntityAudit, tsMillis } from '../../lib/rdvService.ts';
import { formatFullDateFr } from '../../lib/dateUtils.ts';

/** Couleurs des graphiques : bleu nuit et or de la charte (validées daltonisme). */
export const CHART_NAVY = '#1E3A66';
export const CHART_GOLD = '#A8822F';

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-[#0B162C]/60" onClick={onClose} aria-hidden="true" />
      <div className="relative bg-white w-full sm:max-w-3xl max-h-[92vh] sm:rounded-xl rounded-t-xl shadow-2xl flex flex-col">
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-[#0B162C] truncate">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-md text-slate-500 hover:text-[#0B162C] hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 sm:px-6 py-5 space-y-6">{children}</div>
        {footer && <div className="px-5 sm:px-6 py-4 border-t border-slate-200 bg-slate-50 sm:rounded-b-xl">{footer}</div>}
      </div>
    </div>
  );
}

export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T | '';
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium text-[#0B162C]">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              aria-pressed={active}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                active
                  ? 'bg-[#0B162C] text-[#E5C97B] border-[#0B162C]'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-[#0B162C]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

const APPT_STATUS_STYLE: Record<AppointmentStatus, string> = {
  a_venir: 'bg-slate-100 text-slate-700 border-slate-200',
  fait: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  non_fait: 'bg-rose-50 text-rose-800 border-rose-200',
};

export function AppointmentStatusBadge({ status }: { status: AppointmentStatus }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${APPT_STATUS_STYLE[status]}`}>
      {APPOINTMENT_STATUS_LABELS[status]}
    </span>
  );
}

const R2_STATUS_STYLE: Record<R2Status, string> = {
  a_traiter: 'bg-slate-100 text-slate-700 border-slate-200',
  rdv_realise: 'bg-sky-50 text-sky-800 border-sky-200',
  vente_realisee: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  vente_partielle: 'bg-amber-50 text-amber-800 border-amber-200',
  non_vendu: 'bg-rose-50 text-rose-800 border-rose-200',
  a_reprogrammer: 'bg-violet-50 text-violet-800 border-violet-200',
};

export function R2StatusBadge({ status }: { status: R2Status }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${R2_STATUS_STYLE[status]}`}>
      {R2_STATUS_LABELS[status]}
    </span>
  );
}

export function KindBadge({ kind }: { kind: string }) {
  if (!kind) return null;
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[#FAF6EC] text-[#9A7524] border border-[#E2C785] uppercase">
      {kind}
    </span>
  );
}

export function ObjectiveCard({
  progress,
  title = 'Objectif hebdomadaire',
  caption,
}: {
  progress: ObjectiveProgress;
  title?: string;
  caption?: string;
}) {
  const reached = progress.target > 0 && progress.missing === 0;
  return (
    <div className="bg-[#0B162C] text-white rounded-xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-[#E5C97B]">{title}</p>
          {caption && <p className="text-xs text-slate-400 mt-0.5">{caption}</p>}
        </div>
        <p className="text-3xl font-semibold tabular-nums">
          {progress.percent}
          <span className="text-lg text-slate-300"> %</span>
        </p>
      </div>
      <div
        className="mt-4 h-2.5 rounded-full bg-white/10 overflow-hidden"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.barPercent}
        aria-label="Progression vers l'objectif"
      >
        <div className="h-full rounded-full bg-[#C9A24D]" style={{ width: `${progress.barPercent}%` }} />
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
        <div>
          <dt className="text-xs text-slate-400">RDV posés</dt>
          <dd className="text-xl font-semibold tabular-nums">{progress.posed}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">Objectif</dt>
          <dd className="text-xl font-semibold tabular-nums">{progress.target}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">{reached ? 'Objectif atteint' : 'Manquants'}</dt>
          <dd className={`text-xl font-semibold tabular-nums ${reached ? 'text-[#E5C97B]' : ''}`}>{progress.missing}</dd>
        </div>
      </dl>
    </div>
  );
}

export function StatTile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-2xl font-semibold text-[#0B162C] tabular-nums mt-1">{value}</p>
      {hint && <p className="text-xs text-slate-400 mt-0.5">{hint}</p>}
    </div>
  );
}

export function formatDateTimeFr(date: string, time: string): string {
  if (!date) return 'Date non renseignée';
  return `${formatFullDateFr(date)}${time ? ` · ${time}` : ''}`;
}

export function DateHistoryList({ history }: { history: DateChange[] }) {
  if (history.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-[#0B162C]">Historique des dates</h3>
      <ul className="space-y-1.5 text-xs text-slate-600">
        {[...history].reverse().map((h, i) => (
          <li key={`${h.changedAt}_${i}`} className="flex flex-wrap gap-x-2">
            <span className="line-through text-slate-400">{formatDateTimeFr(h.fromDate, h.fromTime)}</span>
            <span aria-hidden="true">→</span>
            <span className="font-medium text-[#0B162C]">{formatDateTimeFr(h.toDate, h.toTime)}</span>
            <span className="text-slate-400">
              ({h.origin === 'import' ? 'import' : h.origin === 'admin' ? 'administrateur' : 'mandataire'} · {h.byName} ·{' '}
              {new Date(h.changedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })})
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ACTION_LABELS: Record<string, string> = {
  saisie_resultat: 'Résultat saisi',
  modification_resultat: 'Résultat modifié',
  correction_admin: 'Correction administrateur',
  mise_a_jour_r2: 'Dossier R2 mis à jour',
  creation_r2: 'Dossier R2 créé',
  report: 'Report',
};

/** Journal des modifications d'une fiche (date, auteur, action). */
export function AuditTrail({ entityId, ownerUid, isAdmin }: { entityId: string; ownerUid: string; isAdmin: boolean }) {
  const [logs, setLogs] = useState<AuditLog[] | null>(null);
  useEffect(() => {
    const unsub = subscribeEntityAudit(entityId, isAdmin ? null : ownerUid, setLogs);
    return unsub;
  }, [entityId, ownerUid, isAdmin]);

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-[#0B162C] flex items-center gap-1.5">
        <History className="w-4 h-4 text-[#C9A24D]" /> Historique des modifications
      </h3>
      {logs === null ? (
        <p className="text-xs text-slate-400">Chargement…</p>
      ) : logs.length === 0 ? (
        <p className="text-xs text-slate-400">Aucune modification enregistrée.</p>
      ) : (
        <ul className="space-y-1.5 text-xs">
          {logs.map((log) => (
            <li key={log.id} className="flex flex-wrap gap-x-2 text-slate-600">
              <span className="tabular-nums text-slate-400">
                {new Date(tsMillis(log.createdAt)).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
              <span className={`font-medium ${log.actorRole === 'admin' ? 'text-[#9A7524]' : 'text-[#0B162C]'}`}>
                {ACTION_LABELS[log.action] ?? log.action}
              </span>
              <span>par {log.actorName}{log.actorRole === 'admin' ? ' (administrateur)' : ''}</span>
              {log.summary && <span className="text-slate-400">· {log.summary}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
      {message}
    </div>
  );
}

export function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed.error?.includes('permission')) {
      return "Enregistrement refusé : vous n'avez pas les droits sur cette fiche.";
    }
    return `Enregistrement impossible : ${parsed.error ?? raw}`;
  } catch {
    return `Enregistrement impossible : ${raw}`;
  }
}

export const inputClass =
  'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D] focus:border-[#C9A24D] disabled:bg-slate-50 disabled:text-slate-500';
