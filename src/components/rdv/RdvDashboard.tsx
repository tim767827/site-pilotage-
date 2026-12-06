import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { normalizeTeam, TeamFilter, TeamUser } from '../../types/activity.ts';
import { Appointment, PRODUCTS, R2Dossier, RDV_WEEKLY_TARGET, SIGNATURE_STATUS_LABELS } from '../../types/rdv.ts';
import {
  addDays,
  computeObjective,
  computeRdvStats,
  countRdvPeriods,
  enumerateDays,
  getRdvPeriodDays,
  inRange,
  isPosed,
  RdvStats,
  shiftRdvPeriod,
  sortAppointments,
} from '../../lib/rdvLogic.ts';
import { Actor, subscribeAppointmentsInRange, subscribeDossiersInRange } from '../../lib/rdvService.ts';
import { exportRdvWorkbook } from '../../lib/rdvExport.ts';
import { formatEuro, formatFullDateFr, formatWeekRangeLabel, getDayHeaderInfo, getTodayIso } from '../../lib/dateUtils.ts';
import { AppointmentStatusBadge, CHART_GOLD, CHART_NAVY, inputClass, KindBadge, ObjectiveCard, R2StatusBadge, StatTile } from './RdvShared.tsx';
import { AppointmentSheet } from './AppointmentSheet.tsx';
import { R2DossierSheet } from './R2DossierSheet.tsx';
import { ArchivePanel } from './ArchivePanel.tsx';

type Mode = 'day' | 'week' | 'custom';

const tooltipStyle = {
  contentStyle: { backgroundColor: '#0B162C', border: 'none', borderRadius: '8px', color: '#FFFFFF', fontSize: '12px' },
  itemStyle: { color: '#E5C97B' },
  labelStyle: { color: '#FFFFFF', fontWeight: 600 },
};

export function RdvDashboard({
  profile,
  agents,
  teamFilter,
  onChangeTeamFilter,
}: {
  profile: TeamUser;
  agents: TeamUser[];
  teamFilter: TeamFilter;
  onChangeTeamFilter: (t: TeamFilter) => void;
}) {
  const todayIso = getTodayIso();
  const [mode, setMode] = useState<Mode>('week');
  const [anchor, setAnchor] = useState(todayIso);
  const [customStart, setCustomStart] = useState(() => addDays(todayIso, -27));
  const [customEnd, setCustomEnd] = useState(todayIso);
  const [agentUid, setAgentUid] = useState('');
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [dossiers, setDossiers] = useState<R2Dossier[] | null>(null);
  const [openApptId, setOpenApptId] = useState<string | null>(null);
  const [openDossierId, setOpenDossierId] = useState<string | null>(null);
  const [listTab, setListTab] = useState<'rdv' | 'r2' | 'sig'>('rdv');

  const range = useMemo(() => {
    if (mode === 'day') return { start: anchor, end: anchor };
    if (mode === 'week') {
      const days = getRdvPeriodDays(anchor);
      return { start: days[0], end: days[6] };
    }
    return customStart <= customEnd ? { start: customStart, end: customEnd } : { start: customEnd, end: customStart };
  }, [mode, anchor, customStart, customEnd]);

  // En vue jour, l'objectif affiché reste celui de la semaine (vendredi → jeudi).
  const objectiveRange = useMemo(() => {
    if (mode !== 'day') return range;
    const days = getRdvPeriodDays(anchor);
    return { start: days[0], end: days[6] };
  }, [mode, range, anchor]);
  const fetchStart = range.start < objectiveRange.start ? range.start : objectiveRange.start;
  const fetchEnd = range.end > objectiveRange.end ? range.end : objectiveRange.end;

  useEffect(() => {
    setAppointments(null);
    setDossiers(null);
    const u1 = subscribeAppointmentsInRange(fetchStart, fetchEnd, setAppointments);
    const u2 = subscribeDossiersInRange(fetchStart, fetchEnd, setDossiers);
    return () => {
      u1();
      u2();
    };
  }, [fetchStart, fetchEnd]);

  const scopeAgents = useMemo(
    () =>
      agents
        .filter((a) => a.role === 'mandataire' && (teamFilter === 'all' || normalizeTeam(a.team) === teamFilter))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [agents, teamFilter]
  );
  useEffect(() => {
    if (agentUid && !scopeAgents.some((a) => a.uid === agentUid)) setAgentUid('');
  }, [scopeAgents, agentUid]);

  const inScope = <T extends { team: string; ownerUid: string }>(x: T) =>
    (teamFilter === 'all' || x.team === teamFilter) && (!agentUid || x.ownerUid === agentUid);
  const appts = useMemo(() => (appointments ?? []).filter(inScope), [appointments, teamFilter, agentUid]);
  const doss = useMemo(() => (dossiers ?? []).filter(inScope), [dossiers, teamFilter, agentUid]);

  // Mandataires comptés dans l'objectif : actifs du périmètre + ceux ayant des RDV.
  const objectiveAgents = useMemo(() => {
    if (agentUid) return [agentUid];
    const set = new Set(scopeAgents.filter((a) => a.active).map((a) => a.uid));
    for (const a of appts) if (isPosed(a)) set.add(a.ownerUid);
    return Array.from(set);
  }, [agentUid, scopeAgents, appts]);

  const stats = useMemo(() => computeRdvStats(appts, doss, { ...range, agentCount: objectiveAgents.length }), [appts, doss, range, objectiveAgents]);
  const objStats = useMemo(
    () => computeRdvStats(appts, [], { ...objectiveRange, agentCount: objectiveAgents.length }),
    [appts, objectiveRange, objectiveAgents]
  );

  const perAgent = useMemo(() => {
    const names = new Map(agents.map((a) => [a.uid, a.fullName]));
    const uids = new Set(objectiveAgents);
    for (const a of appts) if (inRange(a.date, range.start, range.end)) uids.add(a.ownerUid);
    for (const d of doss) if (inRange(d.refDate, range.start, range.end)) uids.add(d.ownerUid);
    return Array.from(uids)
      .map((uid) => {
        const s = computeRdvStats(
          appts.filter((a) => a.ownerUid === uid),
          doss.filter((d) => d.ownerUid === uid),
          { ...objectiveRange, agentCount: 1 }
        );
        const p = computeRdvStats(appts.filter((a) => a.ownerUid === uid), doss.filter((d) => d.ownerUid === uid), { ...range, agentCount: 1 });
        return { uid, name: names.get(uid) ?? appts.find((a) => a.ownerUid === uid)?.ownerName ?? 'Mandataire', obj: s, period: p };
      })
      .sort((a, b) => b.period.posed - a.period.posed || a.name.localeCompare(b.name));
  }, [agents, objectiveAgents, appts, doss, range, objectiveRange]);

  const perDay = useMemo(
    () =>
      enumerateDays(range.start, range.end).map((d) => {
        const s = computeRdvStats(appts, doss, { start: d, end: d, agentCount: 0 });
        const info = getDayHeaderInfo(d);
        return { date: d, label: `${info.dayShort} ${info.dayNum}`, ...s };
      }),
    [appts, doss, range]
  );

  const productChart = PRODUCTS.map((p) => ({
    produit: p.label,
    'Prévisionnel': stats.forecastByProduct[p.key],
    'Réel signé': stats.signedByProduct[p.key],
  }));
  const periods = Math.max(1, countRdvPeriods(objectiveRange.start, objectiveRange.end));
  const agentTarget = RDV_WEEKLY_TARGET * periods;

  const rangeAppts = useMemo(() => sortAppointments(appts.filter((a) => inRange(a.date, range.start, range.end))), [appts, range]);
  const rangeDoss = useMemo(() => doss.filter((d) => inRange(d.refDate, range.start, range.end)).sort((a, b) => a.refDate.localeCompare(b.refDate)), [doss, range]);
  const pendingSigs = useMemo(
    () =>
      rangeDoss.flatMap((d) =>
        PRODUCTS.filter((p) => ['reporte', 'annule', 'a_signer'].includes(d.signatures[p.key]?.status ?? '')).map((p) => ({
          d,
          product: p.label,
          sig: d.signatures[p.key]!,
          forecast: d.forecast[p.key],
        }))
      ),
    [rangeDoss]
  );

  const actor: Actor = { uid: profile.uid, name: profile.fullName, role: 'admin' };
  const openAppt = appointments?.find((a) => a.id === openApptId) ?? null;
  const openDossier = dossiers?.find((d) => d.id === openDossierId) ?? null;
  const loading = appointments === null || dossiers === null;

  const shift = (delta: number) => setAnchor((a) => (mode === 'day' ? addDays(a, delta) : shiftRdvPeriod(a, delta)));
  const rangeLabel = mode === 'day' ? formatFullDateFr(range.start) : formatWeekRangeLabel([range.start, range.end]);

  const handleExport = () =>
    exportRdvWorkbook({
      appointments: rangeAppts,
      dossiers: rangeDoss,
      filename: `suivi_rdv_${teamFilter}_${range.start}_${range.end}.xlsx`,
    });

  return (
    <div className="space-y-6">
      {/* Filtres */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-xs text-slate-500">Centre</span>
          <select className={inputClass} value={teamFilter} onChange={(e) => onChangeTeamFilter(e.target.value as TeamFilter)}>
            <option value="all">Rouen + Tours</option>
            <option value="rouen">Rouen</option>
            <option value="tours">Tours</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-slate-500">Mandataire</span>
          <select className={inputClass} value={agentUid} onChange={(e) => setAgentUid(e.target.value)}>
            <option value="">Tous</option>
            {scopeAgents.map((a) => (
              <option key={a.uid} value={a.uid}>
                {a.fullName}
              </option>
            ))}
          </select>
        </label>
        <div role="group" aria-label="Période" className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
          {(
            [
              { id: 'day', label: 'Jour' },
              { id: 'week', label: 'Semaine' },
              { id: 'custom', label: 'Période' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${mode === m.id ? 'bg-[#0B162C] text-[#E5C97B]' : 'text-slate-600'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {mode !== 'custom' ? (
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Précédent" onClick={() => shift(-1)} className="p-2 rounded-lg border border-slate-200 cursor-pointer">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-semibold text-[#0B162C] min-w-[150px] text-center">{rangeLabel}</span>
            <button type="button" aria-label="Suivant" onClick={() => shift(1)} className="p-2 rounded-lg border border-slate-200 cursor-pointer">
              <ChevronRight className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setAnchor(todayIso)} className="px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 cursor-pointer">
              {mode === 'day' ? "Aujourd'hui" : 'Cette semaine'}
            </button>
          </div>
        ) : (
          <>
            <label className="space-y-1">
              <span className="block text-xs text-slate-500">Du</span>
              <input type="date" className={inputClass} value={customStart} onChange={(e) => e.target.value && setCustomStart(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-slate-500">Au</span>
              <input type="date" className={inputClass} value={customEnd} onChange={(e) => e.target.value && setCustomEnd(e.target.value)} />
            </label>
          </>
        )}
        <button type="button" onClick={handleExport} disabled={loading} className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border border-[#0B162C] text-[#0B162C] hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
          <Download className="w-4 h-4" /> Exporter
        </button>
      </section>

      {loading ? (
        <p className="text-sm text-slate-400">Chargement…</p>
      ) : (
        <>
          {/* Suivi des rendez-vous */}
          <section className="grid gap-4 lg:grid-cols-3">
            <ObjectiveCard
              progress={computeObjective(objStats.posed, objStats.target)}
              title={`Objectif cumulé · ${objectiveAgents.length} mandataire${objectiveAgents.length > 1 ? 's' : ''}`}
              caption={`${RDV_WEEKLY_TARGET} RDV / mandataire / semaine · ${formatWeekRangeLabel([objectiveRange.start, objectiveRange.end])}`}
            />
            <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-3">
              <StatTile label="RDV posés" value={stats.posed} hint={mode === 'day' ? 'ce jour' : 'sur la période'} />
              <StatTile label="RDV réalisés" value={stats.done} />
              <StatTile label="RDV non réalisés" value={stats.notDone} />
              <StatTile label="RDV à venir / sans résultat" value={stats.upcoming} />
              <StatTile label="R1 réalisés" value={stats.r1Done} />
              <StatTile label="R2 fixés (en R1)" value={stats.r2Fixed} />
            </div>
          </section>

          {/* Suivi commercial */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatTile label="R2 réalisés" value={stats.r2Done} />
            <StatTile label="R3 fixés" value={stats.r3Fixed} />
            <StatTile label="Signatures réalisées" value={stats.signaturesCount} hint="produits signés" />
            <StatTile label="Montant signé" value={formatEuro(stats.signedTotal)} hint={`prévisionnel ${formatEuro(stats.forecastTotal)}`} />
          </section>

          {/* Graphiques */}
          <section className="grid gap-6 xl:grid-cols-2">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-[#0B162C]">RDV posés par mandataire</h3>
              <p className="text-xs text-slate-500 mt-0.5">Ligne pointillée : objectif de {agentTarget} pour la période d'objectif.</p>
              <div className="mt-3" style={{ height: Math.max(180, perAgent.length * 34 + 40) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perAgent.map((p) => ({ name: p.name, posés: p.obj.posed }))} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 4 }} barCategoryGap={6}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} domain={[0, (max: number) => Math.max(max, agentTarget)]} />
                    <YAxis type="category" dataKey="name" width={120} tick={{ fill: '#0B162C', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipStyle} cursor={{ fill: '#F1F5F9' }} formatter={(v) => [`${v} / ${agentTarget}`, 'RDV posés']} />
                    <ReferenceLine x={agentTarget} stroke={CHART_GOLD} strokeDasharray="4 4" strokeWidth={2} />
                    <Bar dataKey="posés" fill={CHART_NAVY} radius={[0, 4, 4, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-[#0B162C]">Activité par jour</h3>
              <p className="text-xs text-slate-500 mt-0.5">RDV posés et RDV réalisés.</p>
              <div className="h-[260px] mt-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perDay} margin={{ top: 8, right: 8, left: -12, bottom: 4 }} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 11 }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipStyle} cursor={{ fill: '#F1F5F9' }} />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                    <Bar dataKey="posed" name="RDV posés" fill={CHART_NAVY} radius={[4, 4, 0, 0]} maxBarSize={24} />
                    <Bar dataKey="done" name="RDV réalisés" fill={CHART_GOLD} radius={[4, 4, 0, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 xl:col-span-2 grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0B162C]">Prévisionnel et réel signé par produit</h3>
                <div className="h-[240px] mt-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={productChart} margin={{ top: 8, right: 8, left: 4, bottom: 4 }} barGap={2}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                      <XAxis dataKey="produit" tick={{ fill: '#0B162C', fontSize: 11 }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                      <YAxis tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
                      <Tooltip {...tooltipStyle} cursor={{ fill: '#F1F5F9' }} formatter={(v, n) => [formatEuro(Number(v)), String(n)]} />
                      <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                      <Bar dataKey="Prévisionnel" fill={CHART_NAVY} radius={[4, 4, 0, 0]} maxBarSize={28} />
                      <Bar dataKey="Réel signé" fill={CHART_GOLD} radius={[4, 4, 0, 0]} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <ProductTable stats={stats} />
            </div>
          </section>

          {/* Tableau par mandataire */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <h3 className="text-sm font-semibold text-[#0B162C] px-5 py-4 border-b border-slate-200">Résultats par mandataire</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    {['Mandataire', 'Posés (sem.)', 'Objectif', 'Manquants', 'Progression', 'Réalisés', 'Non réalisés', 'À venir', 'R1', 'R2 fixés', 'R2 réalisés', 'R3 fixés', 'Signatures', 'Montant signé'].map((h, i) => (
                      <th key={h} className={`font-medium px-3 py-2 whitespace-nowrap ${i === 0 ? 'text-left' : 'text-right'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {perAgent.map((p) => (
                    <tr key={p.uid} className="hover:bg-slate-50 cursor-pointer" onClick={() => setAgentUid(p.uid === agentUid ? '' : p.uid)}>
                      <td className="px-3 py-2 font-medium text-[#0B162C] whitespace-nowrap">{p.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.obj.posed}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.obj.target}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${p.obj.missing > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{p.obj.missing}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.obj.percent} %</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.done}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.notDone}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.upcoming}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.r1Done}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.r2Fixed}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.r2Done}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.r3Fixed}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.period.signaturesCount}</td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{formatEuro(p.period.signedTotal)}</td>
                    </tr>
                  ))}
                  {perAgent.length === 0 && (
                    <tr>
                      <td colSpan={14} className="px-3 py-4 text-sm text-slate-500">Aucun mandataire dans ce périmètre.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="px-5 py-2 text-xs text-slate-400">« Posés », objectif et manquants portent sur la semaine d'objectif ; les autres colonnes sur la période filtrée. Cliquez une ligne pour filtrer.</p>
          </section>

          {/* Tableau par jour */}
          {perDay.length > 1 && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <h3 className="text-sm font-semibold text-[#0B162C] px-5 py-4 border-b border-slate-200">Résultats par jour</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      {['Jour', 'Posés', 'Réalisés', 'Non réalisés', 'À venir', 'R1', 'R2 fixés', 'R2 réalisés', 'Signatures', 'Montant signé'].map((h, i) => (
                        <th key={h} className={`font-medium px-3 py-2 whitespace-nowrap ${i === 0 ? 'text-left' : 'text-right'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {perDay.map((d) => (
                      <tr key={d.date} className="hover:bg-slate-50 cursor-pointer" onClick={() => { setMode('day'); setAnchor(d.date); }}>
                        <td className="px-3 py-2 whitespace-nowrap">{formatFullDateFr(d.date)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.posed}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.done}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.notDone}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.upcoming}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.r1Done}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.r2Fixed}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.r2Done}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.signaturesCount}</td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{formatEuro(d.signedTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Détail : RDV, R2, signatures */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-[#0B162C]">Détail de la période</h3>
              <div role="group" className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
                {(
                  [
                    { id: 'rdv', label: `Rendez-vous (${rangeAppts.length})` },
                    { id: 'r2', label: `Dossiers R2 (${rangeDoss.length})` },
                    { id: 'sig', label: `Signatures reportées / annulées (${pendingSigs.length})` },
                  ] as const
                ).map((t) => (
                  <button key={t.id} type="button" onClick={() => setListTab(t.id)} className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${listTab === t.id ? 'bg-[#0B162C] text-[#E5C97B]' : 'text-slate-600'}`}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto max-h-[480px]">
              {listTab === 'rdv' && (
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {rangeAppts.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setOpenApptId(a.id)}>
                        <td className="px-4 py-2 whitespace-nowrap tabular-nums">{formatFullDateFr(a.date)} {a.time}</td>
                        <td className="px-4 py-2 font-medium text-[#0B162C]">{a.clientName || 'Client non renseigné'}</td>
                        <td className="px-4 py-2 text-slate-600 whitespace-nowrap">{a.ownerName}</td>
                        <td className="px-4 py-2"><KindBadge kind={a.result.rdvType || a.kind} /></td>
                        <td className="px-4 py-2"><AppointmentStatusBadge status={a.status} /></td>
                        <td className="px-4 py-2 text-xs text-slate-500">{a.imported ? 'Posé (console)' : 'Créé dans l\'application'}</td>
                      </tr>
                    ))}
                    {rangeAppts.length === 0 && <tr><td className="px-4 py-4 text-slate-500">Aucun rendez-vous.</td></tr>}
                  </tbody>
                </table>
              )}
              {listTab === 'r2' && (
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {rangeDoss.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setOpenDossierId(d.id)}>
                        <td className="px-4 py-2 whitespace-nowrap tabular-nums">{d.r2Date ? formatFullDateFr(d.r2Date) : '—'}</td>
                        <td className="px-4 py-2 font-medium text-[#0B162C]">{d.clientName || 'Client non renseigné'}</td>
                        <td className="px-4 py-2 text-slate-600 whitespace-nowrap">{d.ownerName}</td>
                        <td className="px-4 py-2"><R2StatusBadge status={d.status} /></td>
                      </tr>
                    ))}
                    {rangeDoss.length === 0 && <tr><td className="px-4 py-4 text-slate-500">Aucun dossier R2.</td></tr>}
                  </tbody>
                </table>
              )}
              {listTab === 'sig' && (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="text-left font-medium px-4 py-2">Client</th>
                      <th className="text-left font-medium px-4 py-2">Mandataire</th>
                      <th className="text-left font-medium px-4 py-2">Produit</th>
                      <th className="text-left font-medium px-4 py-2">Statut</th>
                      <th className="text-left font-medium px-4 py-2">Date prévue</th>
                      <th className="text-right font-medium px-4 py-2">Prévisionnel conservé</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendingSigs.map((x, i) => (
                      <tr key={`${x.d.id}_${i}`} className="hover:bg-slate-50 cursor-pointer" onClick={() => setOpenDossierId(x.d.id)}>
                        <td className="px-4 py-2 font-medium text-[#0B162C]">{x.d.clientName || '—'}</td>
                        <td className="px-4 py-2 text-slate-600">{x.d.ownerName}</td>
                        <td className="px-4 py-2">{x.product}</td>
                        <td className={`px-4 py-2 ${x.sig.status === 'annule' ? 'text-rose-700' : 'text-amber-800'}`}>
                          {x.sig.status ? SIGNATURE_STATUS_LABELS[x.sig.status as keyof typeof SIGNATURE_STATUS_LABELS] : ''}
                        </td>
                        <td className="px-4 py-2 tabular-nums">{x.sig.plannedDate ? formatFullDateFr(x.sig.plannedDate) : '—'}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{typeof x.forecast === 'number' ? formatEuro(x.forecast) : '—'}</td>
                      </tr>
                    ))}
                    {pendingSigs.length === 0 && <tr><td colSpan={6} className="px-4 py-4 text-slate-500">Aucune signature reportée ou annulée.</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      )}

      <ArchivePanel />

      {openAppt && (
        <AppointmentSheet
          key={openAppt.id}
          appointment={openAppt}
          actor={actor}
          isAdmin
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
          isAdmin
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

function ProductTable({ stats }: { stats: RdvStats }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-[#0B162C]">Comparaison par produit</h3>
      <p className="text-xs text-slate-500 mt-0.5">
        La différence compare le réel au prévisionnel des seuls dossiers où les deux montants existent.
      </p>
      <div className="overflow-x-auto border border-slate-200 rounded-lg mt-3">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-3 py-2">Produit</th>
              <th className="text-right font-medium px-3 py-2">Prévisionnel</th>
              <th className="text-right font-medium px-3 py-2">Réel signé</th>
              <th className="text-right font-medium px-3 py-2">Différence</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {PRODUCTS.map((p) => {
              const signed = stats.signedByProduct[p.key];
              const diff = stats.comparablePairs[p.key] > 0
                ? stats.comparableSignedByProduct[p.key] - stats.comparableForecastByProduct[p.key]
                : null;
              return (
                <tr key={p.key}>
                  <td className="px-3 py-2 font-medium text-[#0B162C]">{p.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{stats.forecastByProduct[p.key] ? formatEuro(stats.forecastByProduct[p.key]) : '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{signed ? formatEuro(signed) : '—'}</td>
                  <td className={`px-3 py-2 text-right tabular-nums font-medium ${diff === null ? 'text-slate-400' : diff < 0 ? 'text-rose-700' : diff > 0 ? 'text-emerald-700' : ''}`}>
                    {diff === null ? '—' : `${diff > 0 ? '+' : ''}${formatEuro(diff)}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
