import React, { useMemo } from 'react';
import { ArrowRight, CalendarCheck } from 'lucide-react';
import { TeamUser } from '../../types/activity.ts';
import { computeObjective, getAppointmentsToComplete, getRdvPeriodDays, isPosed, sortAppointments } from '../../lib/rdvLogic.ts';
import { getTodayIso } from '../../lib/dateUtils.ts';
import { useOwnerRdvData } from './AgendaView.tsx';
import { AppointmentStatusBadge } from './RdvShared.tsx';

/** Accès rapide du mandataire : RDV du jour, fiches à compléter, objectif de la semaine. */
export function TodayRdvWidget({ profile, onOpenAgenda }: { profile: TeamUser; onOpenAgenda: () => void }) {
  const todayIso = getTodayIso();
  const { appointments } = useOwnerRdvData(profile.uid);
  const data = useMemo(() => {
    const list = appointments ?? [];
    const days = getRdvPeriodDays(todayIso);
    return {
      today: sortAppointments(list.filter((a) => a.date === todayIso)),
      toComplete: getAppointmentsToComplete(list, todayIso).length,
      objective: computeObjective(list.filter((a) => a.date >= days[0] && a.date <= days[6] && isPosed(a)).length),
    };
  }, [appointments, todayIso]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 grid gap-5 md:grid-cols-3">
      <div className="md:col-span-2 space-y-3">
        <h3 className="text-sm font-semibold text-[#0B162C] flex items-center gap-2">
          <CalendarCheck className="w-4 h-4 text-[#C9A24D]" /> Mes rendez-vous du jour
        </h3>
        {appointments === null ? (
          <p className="text-sm text-slate-400">Chargement…</p>
        ) : data.today.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun rendez-vous aujourd'hui.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.today.slice(0, 6).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="truncate">
                  <span className="tabular-nums text-slate-500 mr-2">{a.time || '—'}</span>
                  <span className="text-[#0B162C] font-medium">{a.clientName || 'Client non renseigné'}</span>
                </span>
                <AppointmentStatusBadge status={a.status} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-3 md:border-l md:border-slate-100 md:pl-5">
        <div>
          <p className="text-xs text-slate-500">Objectif de la semaine</p>
          <p className="text-2xl font-semibold text-[#0B162C] tabular-nums">
            {data.objective.posed} / {data.objective.target}
            <span className="text-sm text-slate-500 font-normal"> · {data.objective.percent} %</span>
          </p>
          <p className="text-xs text-slate-500">
            {data.objective.missing > 0 ? `Il manque ${data.objective.missing} rendez-vous` : 'Objectif atteint'}
          </p>
        </div>
        {data.toComplete > 0 && (
          <p className="text-sm font-medium text-[#9A7524]">{data.toComplete} fiche(s) de rendez-vous à compléter</p>
        )}
        <button
          type="button"
          onClick={onOpenAgenda}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B162C] text-[#E5C97B] text-sm font-semibold cursor-pointer"
        >
          Ouvrir mon agenda <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
