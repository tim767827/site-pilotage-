import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Search,
} from 'lucide-react';
import {
  DailyActivity,
  getTeamFilterLabel,
  getTeamLabel,
  KPI_DEFINITIONS,
  KpiKey,
  normalizeTeam,
  PeriodMode,
  TeamFilter,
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
import { upsertDailyCell } from '../lib/activityService.ts';
import { exportTeamExcelReport } from '../lib/excelExport.ts';

interface AdminMatrixTableProps {
  agents: TeamUser[];
  activities: DailyActivity[];
  teamFilter: TeamFilter;
  periodMode: PeriodMode;
  onChangePeriodMode: (mode: PeriodMode) => void;
  weekAnchor: string;
  onChangeWeekAnchor: (iso: string) => void;
  monthState: { year: number; monthIndex: number };
  onChangeMonthState: (next: { year: number; monthIndex: number }) => void;
  onInspectAgent: (uid: string) => void;
}

export function AdminMatrixTable({
  agents,
  activities,
  teamFilter,
  periodMode,
  onChangePeriodMode,
  weekAnchor,
  onChangeWeekAnchor,
  monthState,
  onChangeMonthState,
  onInspectAgent,
}: AdminMatrixTableProps) {
  const [selectedKpi, setSelectedKpi] = useState<KpiKey>('chiffreAffaires');
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState<string>('');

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

  const activeKpiDef = KPI_DEFINITIONS.find((k) => k.key === selectedKpi)!;

  const activityMap = useMemo(() => {
    const map = new Map<string, DailyActivity>();
    for (const act of activities) {
      map.set(`${act.ownerUid}_${act.date}`, act);
    }
    return map;
  }, [activities]);

  const teamScopedAgents = useMemo(
    () =>
      agents
        .filter(
          (u) =>
            u.active &&
            (u.role === 'mandataire' ||
              activities.some((a) => a.ownerUid === u.uid))
        )
        .filter(
          (u) => teamFilter === 'all' || normalizeTeam(u.team) === teamFilter
        )
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr')),
    [agents, activities, teamFilter]
  );

  const mandataires = useMemo(() => {
    return teamScopedAgents.filter((u) => {
      if (selectedAgentFilter !== 'ALL' && u.uid !== selectedAgentFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.sector.toLowerCase().includes(q) ||
          getTeamLabel(u.team, true).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [teamScopedAgents, selectedAgentFilter, searchQuery]);

  const columnTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const date of displayedDays) {
      let sum = 0;
      for (const agent of mandataires) {
        const rec = activityMap.get(`${agent.uid}_${date}`);
        sum += rec ? rec[selectedKpi] || 0 : 0;
      }
      totals[date] = sum;
    }
    return totals;
  }, [displayedDays, mandataires, activityMap, selectedKpi]);

  const grandTotal = useMemo(
    () => Object.values(columnTotals).reduce((acc, v) => acc + v, 0),
    [columnTotals]
  );

  const handleStartEdit = (uid: string, date: string, currentVal: number) => {
    setEditingKey(`${uid}_${date}`);
    setDraftValue(currentVal === 0 ? '' : String(currentVal));
  };

  const handleCommitEdit = async (uid: string, date: string) => {
    const key = `${uid}_${date}`;
    if (editingKey !== key) return;
    setEditingKey(null);
    const normalized = draftValue.replace(',', '.').replace(/\s+/g, '').trim();
    const parsed = normalized === '' ? 0 : Number(normalized);
    const safeNum = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    const existing = activityMap.get(`${uid}_${date}`);
    const agent = agents.find((a) => a.uid === uid);
    await upsertDailyCell(
      uid,
      date,
      selectedKpi,
      safeNum,
      existing,
      normalizeTeam(agent?.team)
    );
  };

  return (
    <div className="space-y-5">
      {/* Global Matrix Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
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
                <Calendar className="w-3.5 h-3.5 text-[#9A7524]" />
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

          <button
            type="button"
            onClick={() =>
              exportTeamExcelReport({
                agents: mandataires,
                activities: activities.filter(
                  (a) => a.date >= startDate && a.date <= endDate
                ),
                startDate,
                endDate,
                selectedAgentUid: selectedAgentFilter,
                teamFilter,
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B162C] text-white text-xs font-medium hover:bg-[#162A4D] transition-colors cursor-pointer self-start xl:self-auto whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#E5C97B]" />
            <span>Exporter ({getTeamFilterLabel(teamFilter)})</span>
          </button>
        </div>

        {/* Indicator + Mandataire + Search Filters */}
        <div className="pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
          {/* Indicator Segmented Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {KPI_DEFINITIONS.map((kpi) => {
              const active = selectedKpi === kpi.key;
              return (
                <button
                  key={kpi.key}
                  type="button"
                  onClick={() => setSelectedKpi(kpi.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                    active
                      ? 'bg-[#0B162C] text-[#E5C97B] border-[#0B162C]'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-[#0B162C] hover:bg-slate-50'
                  }`}
                >
                  {kpi.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher nom ou secteur..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D] w-48"
              />
            </div>
            <select
              aria-label="Filtrer par mandataire"
              value={selectedAgentFilter}
              onChange={(e) => setSelectedAgentFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
            >
              <option value="ALL">
                Tous ({getTeamFilterLabel(teamFilter)})
              </option>
              {teamScopedAgents.map((a) => (
                <option key={a.uid} value={a.uid}>
                  {a.fullName} · {getTeamLabel(a.team, true)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Grand Tableau Global: Mandataires (Rows) x Dates (Columns) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            Indicateur affiché :{' '}
            <strong className="text-[#0B162C]">{activeKpiDef.label}</strong> ·{' '}
            Cliquez sur une cellule pour ajuster ou sur un nom pour ouvrir la fiche complète
          </span>
          <span className="font-mono tabular-nums font-medium text-[#0B162C]">
            {mandataires.length} mandataire(s)
          </span>
        </div>

        <div className="overflow-x-auto excel-scroll">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-[#0B162C] text-white">
                <th
                  scope="col"
                  className="sticky left-0 z-20 bg-[#0B162C] px-4 py-3 text-xs font-semibold border-r border-white/15 min-w-[220px] w-[220px]"
                >
                  Mandataire · Secteur
                </th>
                {displayedDays.map((iso) => {
                  const info = getDayHeaderInfo(iso);
                  return (
                    <th
                      key={iso}
                      scope="col"
                      className={`px-2 py-2.5 text-center border-r border-white/10 min-w-[82px] ${
                        info.isToday
                          ? 'bg-[#1D355E] text-[#E5C97B]'
                          : info.isWeekend
                          ? 'bg-[#0F1E38] text-slate-300'
                          : ''
                      }`}
                    >
                      <div className="text-[11px] font-normal opacity-80 leading-tight">
                        {info.dayShort}
                      </div>
                      <div className="text-xs font-semibold font-mono tabular-nums mt-0.5">
                        {periodMode === 'week'
                          ? `${info.dayNum} ${info.monthShort}`
                          : info.dayNum}
                      </div>
                    </th>
                  );
                })}
                <th
                  scope="col"
                  className="sticky right-0 z-20 bg-[#162A4D] text-[#E5C97B] px-4 py-3 text-right text-xs font-semibold border-l border-white/15 min-w-[125px] w-[125px]"
                >
                  Total
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200">
              {mandataires.map((agent) => {
                let rowSum = 0;
                for (const iso of displayedDays) {
                  const rec = activityMap.get(`${agent.uid}_${iso}`);
                  rowSum += rec ? rec[selectedKpi] || 0 : 0;
                }

                return (
                  <tr
                    key={agent.uid}
                    className="group bg-white hover:bg-slate-50/70 transition-colors"
                  >
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 px-4 py-2.5 border-r border-slate-200"
                    >
                      <button
                        type="button"
                        onClick={() => onInspectAgent(agent.uid)}
                        className="w-full flex items-center justify-between gap-2 text-left group/btn cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0B162C] group-hover/btn:text-[#9A7524] truncate">
                            {agent.fullName}
                          </p>
                          <p className="text-[11px] text-slate-500 font-normal truncate">
                            <span className="font-medium text-[#9A7524]">
                              {getTeamLabel(agent.team, true)}
                            </span>{' '}
                            · {agent.sector}
                          </p>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-300 group-hover/btn:text-[#9A7524] shrink-0" />
                      </button>
                    </th>

                    {displayedDays.map((iso) => {
                      const info = getDayHeaderInfo(iso);
                      const rec = activityMap.get(`${agent.uid}_${iso}`);
                      const val = rec ? rec[selectedKpi] || 0 : 0;
                      const cellKey = `${agent.uid}_${iso}`;
                      const isEditing = editingKey === cellKey;

                      return (
                        <td
                          key={iso}
                          className={`p-0 border-r border-slate-200 h-11 ${
                            info.isToday
                              ? 'bg-[#C9A24D]/8'
                              : info.isWeekend
                              ? 'bg-slate-50/80'
                              : ''
                          }`}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={activeKpiDef.max}
                              step={activeKpiDef.step}
                              value={draftValue}
                              onChange={(e) => setDraftValue(e.target.value)}
                              onBlur={() => void handleCommitEdit(agent.uid, iso)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void handleCommitEdit(agent.uid, iso);
                                } else if (e.key === 'Escape') {
                                  setEditingKey(null);
                                }
                              }}
                              className="no-spinner w-full h-11 px-2 text-right font-mono tabular-nums text-sm font-medium text-[#0B162C] bg-white outline-none ring-2 ring-inset ring-[#C9A24D]"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStartEdit(agent.uid, iso, val)}
                              className={`w-full h-11 px-2 text-right font-mono tabular-nums text-sm cursor-cell hover:bg-[#F4ECD8]/35 transition-colors ${
                                val > 0
                                  ? 'font-medium text-[#0B162C]'
                                  : 'text-slate-300'
                              }`}
                            >
                              {val === 0 ? '–' : formatNumber(val)}
                            </button>
                          )}
                        </td>
                      );
                    })}

                    <td className="sticky right-0 z-10 bg-slate-50 px-4 py-2.5 text-right font-mono tabular-nums text-sm font-semibold text-[#0B162C] border-l border-slate-200 whitespace-nowrap">
                      {activeKpiDef.unit === 'currency'
                        ? formatEuro(rowSum)
                        : formatNumber(rowSum)}
                    </td>
                  </tr>
                );
              })}

              {mandataires.length === 0 && (
                <tr>
                  <td
                    colSpan={displayedDays.length + 2}
                    className="p-8 text-center text-sm text-slate-400"
                  >
                    Aucun mandataire ne correspond à vos filtres.
                  </td>
                </tr>
              )}
            </tbody>

            {mandataires.length > 0 && (
              <tfoot>
                <tr className="bg-[#0B162C] text-white font-semibold">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-[#0B162C] px-4 py-3 text-xs tracking-wide text-[#E5C97B] border-r border-white/15"
                  >
                    TOTAL ({getTeamFilterLabel(teamFilter).toUpperCase()})
                  </th>
                  {displayedDays.map((iso) => {
                    const colVal = columnTotals[iso] || 0;
                    return (
                      <td
                        key={iso}
                        className="px-2 py-3 text-right font-mono tabular-nums text-xs border-r border-white/10"
                      >
                        {colVal === 0 ? '–' : formatNumber(colVal)}
                      </td>
                    );
                  })}
                  <td className="sticky right-0 z-10 bg-[#162A4D] text-[#E5C97B] px-4 py-3 text-right font-mono tabular-nums text-sm border-l border-white/15 whitespace-nowrap">
                    {activeKpiDef.unit === 'currency'
                      ? formatEuro(grandTotal)
                      : formatNumber(grandTotal)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
