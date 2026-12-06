import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from 'recharts';
import {
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  DailyActivity,
  getTeamFilterLabel,
  getTeamLabel,
  KPI_DEFINITIONS,
  KpiKey,
  normalizeTeam,
  PeriodMode,
  TEAM_OPTIONS,
  TeamFilter,
  TeamId,
  TeamUser,
} from '../types/activity.ts';
import {
  formatEuro,
  formatMonthLabel,
  formatNumber,
  formatWeekRangeLabel,
  getDayHeaderInfo,
  getMonthDays,
  getTodayIso,
  getWeekDays,
  shiftMonth,
  shiftWeek,
} from '../lib/dateUtils.ts';
import { exportTeamExcelReport } from '../lib/excelExport.ts';
import { seedToursDemoTeam } from '../lib/activityService.ts';

interface AdminOverviewProps {
  agents: TeamUser[];
  activities: DailyActivity[];
  teamFilter: TeamFilter;
  onChangeTeamFilter: (filter: TeamFilter) => void;
  periodMode: PeriodMode;
  onChangePeriodMode: (mode: PeriodMode) => void;
  weekAnchor: string;
  onChangeWeekAnchor: (iso: string) => void;
  monthState: { year: number; monthIndex: number };
  onChangeMonthState: (next: { year: number; monthIndex: number }) => void;
  onInspectAgent: (uid: string) => void;
}

const CHART_COLORS = [
  '#0B162C',
  '#C9A24D',
  '#1E3A6D',
  '#8C6D23',
  '#335C9E',
  '#D9B96E',
  '#475569',
  '#A8822E',
  '#64748B',
  '#162A4D',
  '#B89643',
  '#3B4D6B',
  '#E2C785',
];

function emptyKpiTotals(): Record<KpiKey, number> {
  return {
    recommandations: 0,
    rdvPoses: 0,
    rdvVus: 0,
    r2Vendus: 0,
    r2Realises: 0,
    chiffreAffaires: 0,
  };
}

export function AdminOverview({
  agents,
  activities,
  teamFilter,
  onChangeTeamFilter,
  periodMode,
  onChangePeriodMode,
  weekAnchor,
  onChangeWeekAnchor,
  monthState,
  onChangeMonthState,
  onInspectAgent,
}: AdminOverviewProps) {
  const [barKpi, setBarKpi] = useState<KpiKey>('chiffreAffaires');
  const [trendKpi, setTrendKpi] = useState<KpiKey>('rdvPoses');
  const [seeding, setSeeding] = useState(false);

  const displayedDays = useMemo(() => {
    if (periodMode === 'week') {
      return getWeekDays(weekAnchor);
    }
    return getMonthDays(monthState.year, monthState.monthIndex);
  }, [periodMode, weekAnchor, monthState]);

  const startDate = displayedDays[0];
  const endDate = displayedDays[displayedDays.length - 1];

  const periodLabel = useMemo(() => {
    if (periodMode === 'week') {
      return formatWeekRangeLabel(displayedDays);
    }
    return formatMonthLabel(monthState.year, monthState.monthIndex);
  }, [periodMode, displayedDays, monthState]);

  const agentTeamByUid = useMemo(() => {
    const map = new Map<string, TeamId>();
    for (const u of agents) {
      map.set(u.uid, normalizeTeam(u.team));
    }
    return map;
  }, [agents]);

  const allActiveMandataires = useMemo(
    () =>
      agents
        .filter(
          (u) =>
            u.active &&
            (u.role === 'mandataire' ||
              activities.some((a) => a.ownerUid === u.uid))
        )
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr')),
    [agents, activities]
  );

  const mandataires = useMemo(() => {
    if (teamFilter === 'all') return allActiveMandataires;
    return allActiveMandataires.filter(
      (u) => normalizeTeam(u.team) === teamFilter
    );
  }, [allActiveMandataires, teamFilter]);

  const periodActivitiesAll = useMemo(
    () => activities.filter((a) => a.date >= startDate && a.date <= endDate),
    [activities, startDate, endDate]
  );

  const filteredActivities = useMemo(() => {
    if (teamFilter === 'all') return periodActivitiesAll;
    return periodActivitiesAll.filter((a) => {
      const t = agentTeamByUid.get(a.ownerUid) ?? normalizeTeam(a.team);
      return t === teamFilter;
    });
  }, [periodActivitiesAll, teamFilter, agentTeamByUid]);

  // Team Totals for all 6 KPIs (scoped to selected teamFilter)
  const teamTotals = useMemo(() => {
    const totals = emptyKpiTotals();
    for (const act of filteredActivities) {
      for (const kpi of KPI_DEFINITIONS) {
        totals[kpi.key] += act[kpi.key] || 0;
      }
    }
    return totals;
  }, [filteredActivities]);

  // Tours vs Rouen Comparison (used when teamFilter === 'all')
  const comparisonByTeam = useMemo(() => {
    const tours = emptyKpiTotals();
    const rouen = emptyKpiTotals();

    for (const act of periodActivitiesAll) {
      const t = agentTeamByUid.get(act.ownerUid) ?? normalizeTeam(act.team);
      const target = t === 'rouen' ? rouen : tours;
      for (const kpi of KPI_DEFINITIONS) {
        target[kpi.key] += act[kpi.key] || 0;
      }
    }

    const toursCount = allActiveMandataires.filter(
      (u) => normalizeTeam(u.team) === 'tours'
    ).length;
    const rouenCount = allActiveMandataires.filter(
      (u) => normalizeTeam(u.team) === 'rouen'
    ).length;

    const caChartData = [
      {
        team: 'Équipe Tours',
        chiffreAffaires: tours.chiffreAffaires,
        fill: '#0B162C',
      },
      {
        team: 'Équipe Rouen',
        chiffreAffaires: rouen.chiffreAffaires,
        fill: '#C9A24D',
      },
    ];

    const volumeChartData = [
      {
        indicateur: 'Recom.',
        Tours: tours.recommandations,
        Rouen: rouen.recommandations,
      },
      {
        indicateur: 'RDV posés',
        Tours: tours.rdvPoses,
        Rouen: rouen.rdvPoses,
      },
      {
        indicateur: 'RDV vus',
        Tours: tours.rdvVus,
        Rouen: rouen.rdvVus,
      },
      {
        indicateur: 'R2 vendus',
        Tours: tours.r2Vendus,
        Rouen: rouen.r2Vendus,
      },
      {
        indicateur: 'R2 réalisés',
        Tours: tours.r2Realises,
        Rouen: rouen.r2Realises,
      },
    ];

    return {
      tours,
      rouen,
      toursCount,
      rouenCount,
      caChartData,
      volumeChartData,
    };
  }, [periodActivitiesAll, agentTeamByUid, allActiveMandataires]);

  // Per-mandataire totals (alphabetical, NO rankings/scores)
  const agentStats = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string;
        name: string;
        shortName: string;
        team: TeamId;
        sector: string;
        recommandations: number;
        rdvPoses: number;
        rdvVus: number;
        r2Vendus: number;
        r2Realises: number;
        chiffreAffaires: number;
      }
    >();

    for (const agent of mandataires) {
      const parts = agent.fullName.trim().split(/\s+/);
      const shortName =
        parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : agent.fullName;
      map.set(agent.uid, {
        uid: agent.uid,
        name: agent.fullName,
        shortName,
        team: normalizeTeam(agent.team),
        sector: agent.sector,
        recommandations: 0,
        rdvPoses: 0,
        rdvVus: 0,
        r2Vendus: 0,
        r2Realises: 0,
        chiffreAffaires: 0,
      });
    }

    for (const act of filteredActivities) {
      const entry = map.get(act.ownerUid);
      if (entry) {
        entry.recommandations += act.recommandations || 0;
        entry.rdvPoses += act.rdvPoses || 0;
        entry.rdvVus += act.rdvVus || 0;
        entry.r2Vendus += act.r2Vendus || 0;
        entry.r2Realises += act.r2Realises || 0;
        entry.chiffreAffaires += act.chiffreAffaires || 0;
      }
    }

    return Array.from(map.values());
  }, [mandataires, filteredActivities]);

  const pieData = useMemo(() => {
    const withCa = agentStats.filter((a) => a.chiffreAffaires > 0);
    return withCa.map((a, idx) => ({
      name: a.name,
      shortName: a.shortName,
      teamLabel: getTeamLabel(a.team, true),
      value: a.chiffreAffaires,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));
  }, [agentStats]);

  const dailyTrendData = useMemo(() => {
    const byDate = new Map<string, Record<KpiKey, number>>();
    for (const d of displayedDays) {
      byDate.set(d, emptyKpiTotals());
    }
    for (const act of filteredActivities) {
      const bucket = byDate.get(act.date);
      if (bucket) {
        for (const kpi of KPI_DEFINITIONS) {
          bucket[kpi.key] += act[kpi.key] || 0;
        }
      }
    }
    return displayedDays.map((iso) => {
      const info = getDayHeaderInfo(iso);
      const bucket = byDate.get(iso)!;
      return {
        date: iso,
        label: periodMode === 'week' ? `${info.dayShort} ${info.dayNum}` : info.dayNum,
        ...bucket,
      };
    });
  }, [displayedDays, filteredActivities, periodMode]);

  const activeBarKpiDef = KPI_DEFINITIONS.find((k) => k.key === barKpi)!;
  const activeTrendKpiDef = KPI_DEFINITIONS.find((k) => k.key === trendKpi)!;

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      await seedToursDemoTeam(getTodayIso());
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Period & Action Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => onChangePeriodMode('week')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                periodMode === 'week'
                  ? 'bg-[#0B162C] text-white'
                  : 'text-slate-600 hover:text-[#0B162C]'
              }`}
            >
              Semaine
            </button>
            <button
              type="button"
              onClick={() => onChangePeriodMode('month')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                periodMode === 'month'
                  ? 'bg-[#0B162C] text-white'
                  : 'text-slate-600 hover:text-[#0B162C]'
              }`}
            >
              Mois
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                periodMode === 'week'
                  ? onChangeWeekAnchor(shiftWeek(weekAnchor, -1))
                  : onChangeMonthState(
                      shiftMonth(monthState.year, monthState.monthIndex, -1)
                    )
              }
              aria-label="Période précédente"
              className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 min-w-[200px] justify-center">
              <Calendar className="w-3.5 h-3.5 text-[#9A7524] shrink-0" />
              <span className="text-sm font-semibold text-[#0B162C] whitespace-nowrap">
                {periodLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                periodMode === 'week'
                  ? onChangeWeekAnchor(shiftWeek(weekAnchor, 1))
                  : onChangeMonthState(
                      shiftMonth(monthState.year, monthState.monthIndex, 1)
                    )
              }
              aria-label="Période suivante"
              className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                onChangeWeekAnchor(getTodayIso());
                onChangeMonthState({
                  year: now.getFullYear(),
                  monthIndex: now.getMonth(),
                });
              }}
              className="ml-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Aujourd'hui
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Users className="w-4 h-4 text-[#9A7524]" />
            <span>
              {mandataires.length} mandataire(s) actif(s) ·{' '}
              <strong className="text-[#0B162C]">
                {getTeamFilterLabel(teamFilter)}
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              exportTeamExcelReport({
                agents: mandataires,
                activities: filteredActivities,
                startDate,
                endDate,
                teamFilter,
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B162C] text-white text-xs font-medium hover:bg-[#162A4D] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#E5C97B]" />
            <span>Exporter ({getTeamFilterLabel(teamFilter)})</span>
          </button>
        </div>
      </div>

      {/* Empty Team Banner */}
      {allActiveMandataires.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-[#0B162C]">
              Vos équipes Tours et Rouen sont prêtes à être configurées
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              Ajoutez vos mandataires dans « Gestion de l'équipe » ou chargez l'équipe type de 12 mandataires à Tours pour explorer immédiatement les graphiques et tableaux.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedDemo}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C9A24D] text-[#0B162C] text-sm font-semibold hover:bg-[#B58E38] transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {seeding
                ? 'Initialisation...'
                : "Charger l'équipe type (12 mandataires Tours)"}
            </span>
          </button>
        </div>
      ) : mandataires.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-[#0B162C]">
              Aucun mandataire actif dans l'{getTeamFilterLabel(teamFilter)}
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              Validez une demande d'inscription pour {getTeamFilterLabel(teamFilter)} ou déplacez un mandataire depuis « Gestion de l'équipe ».
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChangeTeamFilter('all')}
            className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B162C] hover:bg-slate-50 cursor-pointer shrink-0 whitespace-nowrap"
          >
            Revenir à Tours + Rouen
          </button>
        </div>
      ) : null}

      {/* 6 Global KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {[
          KPI_DEFINITIONS[5],
          KPI_DEFINITIONS[0],
          KPI_DEFINITIONS[1],
          KPI_DEFINITIONS[2],
          KPI_DEFINITIONS[3],
          KPI_DEFINITIONS[4],
        ].map((kpi) => {
          const isCa = kpi.key === 'chiffreAffaires';
          const value = teamTotals[kpi.key];
          return (
            <div
              key={kpi.key}
              className={`rounded-xl border p-5 ${
                isCa
                  ? 'bg-[#0B162C] border-[#0B162C] text-white'
                  : 'bg-white border-slate-200 text-[#0B162C]'
              }`}
            >
              <p
                className={`text-xs font-medium ${
                  isCa ? 'text-[#E5C97B]' : 'text-slate-500'
                }`}
              >
                {kpi.label}
              </p>
              <p
                className={`mt-2 text-2xl font-semibold tabular-nums font-mono ${
                  isCa ? 'text-white' : 'text-[#0B162C]'
                }`}
              >
                {kpi.unit === 'currency'
                  ? formatEuro(value)
                  : formatNumber(value)}
              </p>
              <p
                className={`mt-1 text-[11px] ${
                  isCa ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                {getTeamFilterLabel(teamFilter)} · {periodLabel}
              </p>
            </div>
          );
        })}
      </div>

      {/* Tours vs Rouen Comparative Section (shown in Global View Tours + Rouen) */}
      {teamFilter === 'all' && (
        <section className="space-y-4">
          {/* Team Summary Comparison Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {TEAM_OPTIONS.map((t) => {
              const stats =
                t.id === 'tours'
                  ? comparisonByTeam.tours
                  : comparisonByTeam.rouen;
              const count =
                t.id === 'tours'
                  ? comparisonByTeam.toursCount
                  : comparisonByTeam.rouenCount;
              const isTours = t.id === 'tours';

              return (
                <div
                  key={t.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isTours
                            ? 'bg-[#0B162C] text-[#E5C97B]'
                            : 'bg-[#FAF6EC] text-[#9A7524] border border-[#E5C97B]'
                        }`}
                      >
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#0B162C]">
                          {t.label}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {count} mandataire(s) actif(s) · {periodLabel}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onChangeTeamFilter(t.id)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#0B162C] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Isoler {t.shortLabel}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100">
                    <div>
                      <p className="text-[11px] text-slate-500">CA (€)</p>
                      <p className="text-sm font-mono tabular-nums font-semibold text-[#0B162C] mt-0.5">
                        {formatEuro(stats.chiffreAffaires)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Recom.</p>
                      <p className="text-sm font-mono tabular-nums font-semibold text-[#0B162C] mt-0.5">
                        {formatNumber(stats.recommandations)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">RDV posés</p>
                      <p className="text-sm font-mono tabular-nums font-semibold text-[#0B162C] mt-0.5">
                        {formatNumber(stats.rdvPoses)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">RDV vus</p>
                      <p className="text-sm font-mono tabular-nums font-semibold text-[#0B162C] mt-0.5">
                        {formatNumber(stats.rdvVus)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">R2 vendus</p>
                      <p className="text-sm font-mono tabular-nums font-semibold text-[#0B162C] mt-0.5">
                        {formatNumber(stats.r2Vendus)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">R2 réalisés</p>
                      <p className="text-sm font-mono tabular-nums font-semibold text-[#0B162C] mt-0.5">
                        {formatNumber(stats.r2Realises)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tours vs Rouen Comparative Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="mb-4">
                <h3 className="text-base font-semibold text-[#0B162C]">
                  Chiffre d'affaires · Tours vs Rouen
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Comparaison directe du CA généré sur la période
                </p>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparisonByTeam.caChartData}
                    margin={{ top: 10, right: 16, left: 8, bottom: 8 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#E2E8F0"
                    />
                    <XAxis
                      dataKey="team"
                      tick={{ fill: '#0B162C', fontSize: 12, fontWeight: 500 }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#475569', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(value) => [
                        formatEuro(Number(value ?? 0)),
                        "Chiffre d'affaires",
                      ]}
                      contentStyle={{
                        backgroundColor: '#0B162C',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#FFFFFF',
                        fontSize: '12px',
                      }}
                      itemStyle={{ color: '#E5C97B' }}
                    />
                    <Bar
                      dataKey="chiffreAffaires"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={72}
                    >
                      {comparisonByTeam.caChartData.map((entry) => (
                        <Cell key={entry.team} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="mb-4">
                <h3 className="text-base font-semibold text-[#0B162C]">
                  Indicateurs commerciaux · Tours vs Rouen
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Recommandations, RDV posés, RDV réalisés, R2 vendus et R2 réalisés
                </p>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparisonByTeam.volumeChartData}
                    margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#E2E8F0"
                    />
                    <XAxis
                      dataKey="indicateur"
                      tick={{ fill: '#475569', fontSize: 11 }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#475569', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value, name) => [
                        formatNumber(Number(value ?? 0)),
                        `Équipe ${String(name)}`,
                      ]}
                      contentStyle={{
                        backgroundColor: '#0B162C',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#FFFFFF',
                        fontSize: '12px',
                      }}
                      itemStyle={{ color: '#E5C97B' }}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                    />
                    <Bar
                      dataKey="Tours"
                      name="Équipe Tours"
                      fill="#0B162C"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="Rouen"
                      name="Équipe Rouen"
                      fill="#C9A24D"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Charts Row: Pie Chart (CA Share) + Bar Chart (Mandataires Comparison) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Camembert CA */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-[#0B162C]">
              Répartition du chiffre d'affaires
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Part de chaque mandataire ({getTeamFilterLabel(teamFilter)})
            </p>
          </div>

          {pieData.length === 0 ? (
            <div className="flex-1 min-h-[260px] flex items-center justify-center text-sm text-slate-400">
              Aucun chiffre d'affaires enregistré sur cette période.
            </div>
          ) : (
            <div className="flex-1 flex flex-col">
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={96}
                      paddingAngle={2}
                    >
                      {pieData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.color ||
                            CHART_COLORS[idx % CHART_COLORS.length]
                          }
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) => [
                        formatEuro(Number(value ?? 0)),
                        "Chiffre d'affaires",
                      ]}
                      contentStyle={{
                        backgroundColor: '#0B162C',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#FFFFFF',
                        fontSize: '12px',
                      }}
                      itemStyle={{ color: '#E5C97B' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 max-h-44 overflow-y-auto">
                {pieData.map((item) => {
                  const pct =
                    teamTotals.chiffreAffaires > 0
                      ? (
                          (item.value / teamTotals.chiffreAffaires) *
                          100
                        ).toFixed(1)
                      : '0.0';
                  return (
                    <div
                      key={item.name}
                      className="flex items-center justify-between text-xs gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate text-slate-700 font-medium">
                          {item.shortName}
                          {teamFilter === 'all' ? ` · ${item.teamLabel}` : ''}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[#0B162C] shrink-0">
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Bar Chart Comparing Mandataires */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-semibold text-[#0B162C]">
                Comparaison par mandataire
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Volume réalisé par membre ({getTeamFilterLabel(teamFilter)})
              </p>
            </div>
            <select
              aria-label="Indicateur comparatif"
              value={barKpi}
              onChange={(e) => setBarKpi(e.target.value as KpiKey)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
            >
              {KPI_DEFINITIONS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>

          {agentStats.length === 0 ? (
            <div className="flex-1 min-h-[280px] flex items-center justify-center text-sm text-slate-400">
              Aucun mandataire à afficher.
            </div>
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={agentStats}
                  margin={{ top: 8, right: 12, left: 4, bottom: 32 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#E2E8F0"
                  />
                  <XAxis
                    dataKey="shortName"
                    tick={{ fill: '#475569', fontSize: 11 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                    interval={0}
                    angle={-28}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis
                    tick={{ fill: '#475569', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) =>
                      barKpi === 'chiffreAffaires'
                        ? `${Math.round(Number(v) / 1000)}k`
                        : String(v)
                    }
                  />
                  <Tooltip
                    formatter={(value) => [
                      activeBarKpiDef.unit === 'currency'
                        ? formatEuro(Number(value ?? 0))
                        : formatNumber(Number(value ?? 0)),
                      activeBarKpiDef.label,
                    ]}
                    labelFormatter={(label, payload) => {
                      const row = payload?.[0]?.payload as
                        | { name?: string; sector?: string; team?: TeamId }
                        | undefined;
                      return row
                        ? `${row.name} · ${getTeamLabel(row.team, true)} (${row.sector})`
                        : String(label);
                    }}
                    contentStyle={{
                      backgroundColor: '#0B162C',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#FFFFFF',
                      fontSize: '12px',
                    }}
                    itemStyle={{ color: '#E5C97B' }}
                  />
                  <Bar
                    dataKey={barKpi}
                    fill={barKpi === 'chiffreAffaires' ? '#C9A24D' : '#0B162C'}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={38}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Daily Activity Evolution & Individual Quick-Jump Table */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Daily Evolution Area Chart */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-semibold text-[#0B162C]">
                Évolution quotidienne de l'activité
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Dynamique collective jour par jour ({getTeamFilterLabel(teamFilter)} · {periodLabel})
              </p>
            </div>
            <select
              aria-label="Indicateur d'évolution"
              value={trendKpi}
              onChange={(e) => setTrendKpi(e.target.value as KpiKey)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
            >
              {KPI_DEFINITIONS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={dailyTrendData}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="navyGoldFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C9A24D" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#C9A24D" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#E2E8F0"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 11 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#475569', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) => [
                    activeTrendKpiDef.unit === 'currency'
                      ? formatEuro(Number(value ?? 0))
                      : formatNumber(Number(value ?? 0)),
                    activeTrendKpiDef.label,
                  ]}
                  contentStyle={{
                    backgroundColor: '#0B162C',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#FFFFFF',
                    fontSize: '12px',
                  }}
                  itemStyle={{ color: '#E5C97B' }}
                />
                <Area
                  type="monotone"
                  dataKey={trendKpi}
                  stroke="#0B162C"
                  strokeWidth={2}
                  fill="url(#navyGoldFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Alphabetical Summary Table of Mandataires (No Rankings / No Scores) */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-[#0B162C]">
              Synthèse individuelle
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cliquez sur un mandataire pour consulter sa grille complète
            </p>
          </div>
          <div className="overflow-y-auto max-h-[300px] divide-y divide-slate-100">
            {agentStats.map((agent) => (
              <button
                key={agent.uid}
                type="button"
                onClick={() => onInspectAgent(agent.uid)}
                className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#0B162C] truncate">
                    {agent.name}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    <span className="font-medium text-[#9A7524]">
                      {getTeamLabel(agent.team, true)}
                    </span>{' '}
                    · {agent.sector}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold font-mono tabular-nums text-[#0B162C]">
                    {formatEuro(agent.chiffreAffaires)}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500">
                    {agent.rdvVus} RDV vus · {agent.r2Vendus} R2
                  </p>
                </div>
              </button>
            ))}
            {agentStats.length === 0 && (
              <div className="p-6 text-center text-sm text-slate-400">
                Aucun mandataire enregistré pour cette équipe.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
