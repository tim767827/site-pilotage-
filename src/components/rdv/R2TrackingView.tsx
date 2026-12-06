import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { normalizeTeam, TeamFilter, TeamUser } from '../../types/activity.ts';
import { Appointment, PRODUCTS, R2_STATUS_LABELS, R2_STATUSES, R2Dossier, R2Status } from '../../types/rdv.ts';
import { addDays, getActualAmounts, getRdvPeriodStart, sumAmounts } from '../../lib/rdvLogic.ts';
import { Actor, fetchAppointment, subscribeDossiersInRange, subscribeOwnerDossiers } from '../../lib/rdvService.ts';
import { formatEuro, getTodayIso } from '../../lib/dateUtils.ts';
import { normalizeText } from '../../lib/excelImport.ts';
import { formatDateTimeFr, inputClass, R2StatusBadge } from './RdvShared.tsx';
import { R2DossierSheet } from './R2DossierSheet.tsx';
import { AppointmentSheet } from './AppointmentSheet.tsx';

type Tab = 'todo' | 'done' | 'all';
const TODO: R2Status[] = ['a_traiter', 'a_reprogrammer'];

export function R2TrackingView({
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
  const [dossiers, setDossiers] = useState<R2Dossier[] | null>(null);
  const [start, setStart] = useState(() => addDays(getRdvPeriodStart(todayIso), -28));
  const [end, setEnd] = useState(() => addDays(getRdvPeriodStart(todayIso), 34));
  const [tab, setTab] = useState<Tab>('todo');
  const [status, setStatus] = useState<'' | R2Status>('');
  const [agentUid, setAgentUid] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [openAppt, setOpenAppt] = useState<Appointment | null>(null);

  useEffect(() => {
    setDossiers(null);
    if (isAdmin) return subscribeDossiersInRange(start, end, setDossiers);
    return subscribeOwnerDossiers(profile.uid, setDossiers);
  }, [isAdmin, profile.uid, start, end]);

  const agentOptions = useMemo(
    () =>
      agents
        .filter((a) => a.role === 'mandataire' && (teamFilter === 'all' || normalizeTeam(a.team) === teamFilter))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [agents, teamFilter]
  );

  const filtered = useMemo(() => {
    const q = normalizeText(search);
    return (dossiers ?? [])
      .filter((d) => !isAdmin || teamFilter === 'all' || d.team === teamFilter)
      .filter((d) => !agentUid || d.ownerUid === agentUid)
      .filter((d) => (tab === 'todo' ? TODO.includes(d.status) : tab === 'done' ? !TODO.includes(d.status) : true))
      .filter((d) => !status || d.status === status)
      .filter((d) => !q || normalizeText(d.clientName).includes(q) || normalizeText(d.ownerName).includes(q))
      .sort((a, b) => (tab === 'done' ? b.refDate.localeCompare(a.refDate) : a.refDate.localeCompare(b.refDate)));
  }, [dossiers, isAdmin, teamFilter, agentUid, tab, status, search]);

  const counts = useMemo(() => {
    const scope = (dossiers ?? []).filter((d) => (!isAdmin || teamFilter === 'all' || d.team === teamFilter) && (!agentUid || d.ownerUid === agentUid));
    return {
      todo: scope.filter((d) => TODO.includes(d.status)).length,
      done: scope.filter((d) => !TODO.includes(d.status)).length,
      all: scope.length,
    };
  }, [dossiers, isAdmin, teamFilter, agentUid]);

  const actor: Actor = { uid: profile.uid, name: profile.fullName, role: isAdmin ? 'admin' : 'mandataire' };
  const open = dossiers?.find((d) => d.id === openId) ?? null;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Filtre" className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
          {(
            [
              { id: 'todo', label: 'À traiter' },
              { id: 'done', label: 'Traités' },
              { id: 'all', label: 'Tous' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${tab === t.id ? 'bg-[#0B162C] text-[#E5C97B]' : 'text-slate-600'}`}
            >
              {t.label} <span className="font-mono tabular-nums">({counts[t.id]})</span>
            </button>
          ))}
        </div>
        <label className="space-y-1">
          <span className="block text-xs text-slate-500">Statut</span>
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as R2Status | '')}>
            <option value="">Tous les statuts</option>
            {R2_STATUSES.map((s) => (
              <option key={s} value={s}>
                {R2_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        {isAdmin && (
          <>
            <label className="space-y-1">
              <span className="block text-xs text-slate-500">Mandataire</span>
              <select className={inputClass} value={agentUid} onChange={(e) => setAgentUid(e.target.value)}>
                <option value="">Tous</option>
                {agentOptions.map((a) => (
                  <option key={a.uid} value={a.uid}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-slate-500">Du</span>
              <input type="date" className={inputClass} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-slate-500">Au</span>
              <input type="date" className={inputClass} value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} />
            </label>
          </>
        )}
        <label className="space-y-1 flex-1 min-w-[180px]">
          <span className="block text-xs text-slate-500">Recherche</span>
          <span className="relative block">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input className={`${inputClass} pl-8`} placeholder="Client ou mandataire" value={search} onChange={(e) => setSearch(e.target.value)} />
          </span>
        </label>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {dossiers === null ? (
          <p className="p-6 text-sm text-slate-400">Chargement des R2…</p>
        ) : filtered.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">
            Aucun R2 pour ces filtres. Les R2 apparaissent après l'import du jeudi ou lorsqu'un R2 est fixé lors d'un R1.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Date du R2</th>
                  <th className="text-left font-medium px-4 py-2.5">Client</th>
                  {isAdmin && <th className="text-left font-medium px-4 py-2.5">Mandataire</th>}
                  <th className="text-left font-medium px-4 py-2.5">Produits</th>
                  <th className="text-right font-medium px-4 py-2.5">Prévisionnel</th>
                  <th className="text-right font-medium px-4 py-2.5">Réel signé</th>
                  <th className="text-left font-medium px-4 py-2.5">Statut</th>
                  <th className="text-left font-medium px-4 py-2.5">Signatures en attente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d) => {
                  const actual = getActualAmounts(d.signatures);
                  const hasForecast = PRODUCTS.some((p) => typeof d.forecast[p.key] === 'number');
                  const hasActual = Object.keys(actual).length > 0;
                  const pending = PRODUCTS.filter((p) => ['reporte', 'a_signer'].includes(d.signatures[p.key]?.status ?? ''));
                  const cancelled = PRODUCTS.filter((p) => d.signatures[p.key]?.status === 'annule');
                  return (
                    <tr key={d.id} onClick={() => setOpenId(d.id)} className="hover:bg-slate-50 cursor-pointer">
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatDateTimeFr(d.r2Date, d.r2Time)}</td>
                      <td className="px-4 py-3 font-medium text-[#0B162C]">
                        <button type="button" className="text-left underline-offset-2 hover:underline cursor-pointer" onClick={(e) => { e.stopPropagation(); setOpenId(d.id); }}>
                          {d.clientName || 'Client non renseigné'}
                        </button>
                      </td>
                      {isAdmin && <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{d.ownerName}</td>}
                      <td className="px-4 py-3 text-slate-600 max-w-[200px] truncate">
                        {d.productsText || PRODUCTS.filter((p) => typeof d.forecast[p.key] === 'number').map((p) => p.label).join(', ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{hasForecast ? formatEuro(sumAmounts(d.forecast)) : '—'}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{hasActual ? formatEuro(sumAmounts(actual)) : '—'}</td>
                      <td className="px-4 py-3"><R2StatusBadge status={d.status} /></td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {pending.length === 0 && cancelled.length === 0 ? '—' : (
                          <>
                            {pending.length > 0 && <span>{pending.map((p) => p.label).join(', ')} à signer</span>}
                            {cancelled.length > 0 && <span className="block text-rose-700">{cancelled.map((p) => p.label).join(', ')} annulé(s)</span>}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {open && (
        <R2DossierSheet
          key={open.id}
          dossier={open}
          actor={actor}
          isAdmin={isAdmin}
          onClose={() => setOpenId(null)}
          onOpenAppointment={(id) => {
            setOpenId(null);
            void fetchAppointment(id).then((a) => a && setOpenAppt(a));
          }}
        />
      )}
      {openAppt && (
        <AppointmentSheet
          key={openAppt.id}
          appointment={openAppt}
          actor={actor}
          isAdmin={isAdmin}
          onClose={() => setOpenAppt(null)}
          onOpenDossier={(id) => {
            setOpenAppt(null);
            setOpenId(id);
          }}
        />
      )}
    </div>
  );
}
