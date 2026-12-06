import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarDays, ChevronLeft, ChevronRight, Clock, FileText, List } from 'lucide-react';
import { normalizeTeam, TeamFilter, TeamUser } from '../../types/activity.ts';
import { Appointment, R2Dossier } from '../../types/rdv.ts';
import {
  addDays,
  computeObjective,
  getAppointmentsToComplete,
  getRdvPeriodDays,
  isPosed,
  shiftRdvPeriod,
  sortAppointments,
} from '../../lib/rdvLogic.ts';
import { Actor, subscribeOwnerAppointments, subscribeOwnerDossiers } from '../../lib/rdvService.ts';
import { formatFullDateFr, formatWeekRangeLabel, getDayHeaderInfo, getTodayIso } from '../../lib/dateUtils.ts';
import { AppointmentStatusBadge, KindBadge, ObjectiveCard, R2StatusBadge } from './RdvShared.tsx';
import { AppointmentSheet } from './AppointmentSheet.tsx';
import { R2DossierSheet } from './R2DossierSheet.tsx';

export function useOwnerRdvData(ownerUid: string | null) {
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [dossiers, setDossiers] = useState<R2Dossier[] | null>(null);
  useEffect(() => {
    setAppointments(null);
    setDossiers(null);
    if (!ownerUid) return;
    const u1 = subscribeOwnerAppointments(ownerUid, setAppointments);
    const u2 = subscribeOwnerDossiers(ownerUid, setDossiers);
    return () => {
      u1();
      u2();
    };
  }, [ownerUid]);
  return { appointments, dossiers };
}

export function AgendaView({
  profile,
  isAdmin,
  agents,
  teamFilter,
}: {
  profile: TeamUser;
  isAdmin: boolean;
  agents: TeamUser[];
  teamFilter: TeamFilter;
}) {
  const todayIso = getTodayIso();
  const selectableAgents = useMemo(
    () =>
      agents
        .filter((a) => a.role === 'mandataire' && (teamFilter === 'all' || normalizeTeam(a.team) === teamFilter))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [agents, teamFilter]
  );
  const [agentUid, setAgentUid] = useState<string>('');
  useEffect(() => {
    if (isAdmin && !selectableAgents.some((a) => a.uid === agentUid)) {
      setAgentUid(selectableAgents[0]?.uid ?? '');
    }
  }, [isAdmin, selectableAgents, agentUid]);

  const ownerUid = isAdmin ? agentUid || null : profile.uid;
  const { appointments, dossiers } = useOwnerRdvData(ownerUid);

  const [anchor, setAnchor] = useState(todayIso);
  const [view, setView] = useState<'week' | 'day'>('week');
  const [day, setDay] = useState(todayIso);
  const [openApptId, setOpenApptId] = useState<string | null>(null);
  const [openDossierId, setOpenDossierId] = useState<string | null>(null);

  const days = useMemo(() => getRdvPeriodDays(anchor), [anchor]);
  const actor: Actor = { uid: profile.uid, name: profile.fullName, role: isAdmin ? 'admin' : 'mandataire' };

  const periodAppts = useMemo(
    () => sortAppointments((appointments ?? []).filter((a) => a.date >= days[0] && a.date <= days[6])),
    [appointments, days]
  );
  const objective = useMemo(() => computeObjective(periodAppts.filter(isPosed).length), [periodAppts]);
  const toComplete = useMemo(() => getAppointmentsToComplete(appointments ?? [], todayIso), [appointments, todayIso]);
  // R2 importés sans rendez-vous dans l'agenda : affichés à leur date, sans compter comme posés.
  const floatingDossiers = useMemo(
    () => (dossiers ?? []).filter((d) => !d.appointmentId && d.r2Date && d.r2Date >= days[0] && d.r2Date <= days[6]),
    [dossiers, days]
  );

  const openAppt = appointments?.find((a) => a.id === openApptId) ?? null;
  const openDossier = dossiers?.find((d) => d.id === openDossierId) ?? null;
  const agentName = isAdmin ? selectableAgents.find((a) => a.uid === agentUid)?.fullName ?? '' : profile.fullName;

  const goToday = () => {
    setAnchor(todayIso);
    setDay(todayIso);
    setView('day');
  };

  const renderCard = (a: Appointment) => (
    <button
      key={a.id}
      type="button"
      onClick={() => setOpenApptId(a.id)}
      className={`w-full text-left rounded-lg border px-3 py-2.5 space-y-1.5 transition-colors cursor-pointer ${
        a.status === 'a_venir' && a.date <= todayIso
          ? 'border-[#C9A24D] bg-[#FAF6EC] hover:bg-[#F5ECD6]'
          : 'border-slate-200 bg-white hover:border-[#0B162C]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tabular-nums text-[#0B162C] flex items-center gap-1">
          <Clock className="w-3 h-3 text-slate-400" />
          {a.time || '—'}
        </span>
        <span className="flex items-center gap-1">
          <KindBadge kind={a.result.rdvType || a.kind} />
          <AppointmentStatusBadge status={a.status} />
        </span>
      </div>
      <p className="text-sm font-medium text-[#0B162C] truncate">{a.clientName || 'Client non renseigné'}</p>
      {isAdmin && <p className="text-xs text-slate-500 truncate">{a.ownerName}</p>}
    </button>
  );

  const renderFloating = (d: R2Dossier) => (
    <button
      key={d.id}
      type="button"
      onClick={() => setOpenDossierId(d.id)}
      className="w-full text-left rounded-lg border border-dashed border-[#C9A24D] bg-white px-3 py-2.5 space-y-1 hover:bg-[#FAF6EC] cursor-pointer"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#9A7524] flex items-center gap-1">
          <FileText className="w-3 h-3" /> R2 à travailler {d.r2Time && `· ${d.r2Time}`}
        </span>
        <R2StatusBadge status={d.status} />
      </div>
      <p className="text-sm font-medium text-[#0B162C] truncate">{d.clientName || 'Client non renseigné'}</p>
    </button>
  );

  const loading = appointments === null || dossiers === null;

  return (
    <div className="space-y-6">
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
          <label className="text-sm font-medium text-[#0B162C]" htmlFor="agenda-agent">
            Mandataire
          </label>
          <select
            id="agenda-agent"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm min-w-[220px]"
            value={agentUid}
            onChange={(e) => setAgentUid(e.target.value)}
          >
            {selectableAgents.length === 0 && <option value="">Aucun mandataire</option>}
            {selectableAgents.map((a) => (
              <option key={a.uid} value={a.uid}>
                {a.fullName} · {normalizeTeam(a.team) === 'rouen' ? 'Rouen' : 'Tours'}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500">L'administrateur consulte et corrige ; les rendez-vous proviennent des imports.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <ObjectiveCard
            progress={objective}
            caption={`${formatWeekRangeLabel(days)} · vendredi → jeudi${isAdmin && agentName ? ` · ${agentName}` : ''}`}
          />
        </div>
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-[#0B162C] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#C9A24D]" />
            Fiches à compléter
            <span className="text-xs font-mono tabular-nums text-slate-500">({toComplete.length})</span>
          </h3>
          {loading ? (
            <p className="text-sm text-slate-400 mt-3">Chargement…</p>
          ) : toComplete.length === 0 ? (
            <p className="text-sm text-slate-500 mt-3">Tous les rendez-vous passés ont un résultat. Bravo.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {toComplete.slice(0, 8).map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setOpenApptId(a.id)}
                    className="w-full flex items-center justify-between gap-3 py-2 text-left hover:bg-slate-50 rounded px-1 cursor-pointer"
                  >
                    <span className="text-sm text-[#0B162C] truncate">
                      <span className="tabular-nums text-slate-500 mr-2">
                        {formatFullDateFr(a.date)}
                        {a.time && ` · ${a.time}`}
                      </span>
                      {a.clientName || 'Client non renseigné'}
                    </span>
                    <span className="text-xs font-medium text-[#9A7524] shrink-0">Renseigner →</span>
                  </button>
                </li>
              ))}
              {toComplete.length > 8 && (
                <li className="text-xs text-slate-500 pt-2">+ {toComplete.length - 8} autres à compléter dans l'agenda.</li>
              )}
            </ul>
          )}
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Semaine précédente" onClick={() => { const a = shiftRdvPeriod(anchor, -1); setAnchor(a); setDay(a); }} className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <p className="text-sm font-semibold text-[#0B162C] min-w-[170px] text-center">{formatWeekRangeLabel(days)}</p>
            <button type="button" aria-label="Semaine suivante" onClick={() => { const a = shiftRdvPeriod(anchor, 1); setAnchor(a); setDay(a); }} className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <ChevronRight className="w-4 h-4" />
            </button>
            <button type="button" onClick={goToday} className="ml-1 px-3 py-2 rounded-lg text-xs font-semibold bg-[#0B162C] text-[#E5C97B] cursor-pointer">
              Aujourd'hui
            </button>
          </div>
          <div role="group" aria-label="Vue" className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(
              [
                { id: 'week', label: 'Semaine', icon: CalendarDays },
                { id: 'day', label: 'Jour', icon: List },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setView(opt.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  view === opt.id ? 'bg-[#0B162C] text-[#E5C97B]' : 'text-slate-600'
                }`}
              >
                <opt.icon className="w-3.5 h-3.5" /> {opt.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="p-6 text-sm text-slate-400">Chargement de l'agenda…</p>
        ) : view === 'week' ? (
          <div className="grid grid-cols-1 md:grid-cols-7 md:divide-x divide-slate-100">
            {days.map((d) => {
              const info = getDayHeaderInfo(d);
              const list = periodAppts.filter((a) => a.date === d);
              const floats = floatingDossiers.filter((x) => x.r2Date === d);
              return (
                <div key={d} className={`p-3 space-y-2 min-h-[120px] ${info.isToday ? 'bg-[#FAF6EC]/60' : ''}`}>
                  <button
                    type="button"
                    onClick={() => { setDay(d); setView('day'); }}
                    className="w-full flex items-baseline justify-between text-left cursor-pointer"
                  >
                    <span className={`text-xs font-semibold ${info.isToday ? 'text-[#9A7524]' : 'text-slate-500'}`}>
                      {info.dayShort} {info.dayNum} {info.monthShort}
                    </span>
                    <span className="text-xs tabular-nums text-slate-400">{list.length}</span>
                  </button>
                  {list.map(renderCard)}
                  {floats.map(renderFloating)}
                  {list.length === 0 && floats.length === 0 && <p className="text-xs text-slate-300">—</p>}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Jour précédent" onClick={() => { const n = addDays(day, -1); setDay(n); setAnchor(n); }} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <p className="text-sm font-semibold text-[#0B162C]">{formatFullDateFr(day)}{day === todayIso ? " · aujourd'hui" : ''}</p>
              <button type="button" aria-label="Jour suivant" onClick={() => { const n = addDays(day, 1); setDay(n); setAnchor(n); }} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            {(() => {
              const list = sortAppointments((appointments ?? []).filter((a) => a.date === day));
              const floats = (dossiers ?? []).filter((x) => !x.appointmentId && x.r2Date === day);
              if (list.length === 0 && floats.length === 0) {
                return <p className="text-sm text-slate-500">Aucun rendez-vous ce jour-là.</p>;
              }
              return (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {list.map(renderCard)}
                  {floats.map(renderFloating)}
                </div>
              );
            })()}
          </div>
        )}
      </section>

      {openAppt && (
        <AppointmentSheet
          key={openAppt.id}
          appointment={openAppt}
          actor={actor}
          isAdmin={isAdmin}
          onClose={() => setOpenApptId(null)}
          onOpenDossier={(id) => {
            setOpenApptId(null);
            setOpenDossierId(id);
          }}
        />
      )}
      {openDossier && (
        <R2DossierSheet
          key={openDossier.id}
          dossier={openDossier}
          actor={actor}
          isAdmin={isAdmin}
          onClose={() => setOpenDossierId(null)}
          onOpenAppointment={(id) => {
            setOpenDossierId(null);
            setOpenApptId(id);
          }}
        />
      )}
    </div>
  );
}
