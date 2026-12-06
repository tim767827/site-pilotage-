import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
} from 'lucide-react';
import {
  DailyActivity,
  getTeamLabel,
  KPI_DEFINITIONS,
  KpiKey,
  normalizeTeam,
  PeriodMode,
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

interface EditableSpreadsheetProps {
  targetAgent: TeamUser;
  allAgents?: TeamUser[];
  isAdmin: boolean;
  onSelectAgent?: (uid: string) => void;
  activitiesByDate: Record<string, DailyActivity>;
  loading: boolean;
}

interface CellCoord {
  rowIdx: number;
  colIdx: number;
}

export function EditableSpreadsheet({
  targetAgent,
  allAgents,
  isAdmin,
  onSelectAgent,
  activitiesByDate,
  loading,
}: EditableSpreadsheetProps) {
  const todayIso = getTodayIso();
  const [periodMode, setPeriodMode] = useState<PeriodMode>('week');
  const [weekAnchor, setWeekAnchor] = useState<string>(todayIso);
  const [monthState, setMonthState] = useState<{ year: number; monthIndex: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  });

  const [focusedCell, setFocusedCell] = useState<CellCoord | null>(null);
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);
  const [draftValue, setDraftValue] = useState<string>('');
  const [optimisticMap, setOptimisticMap] = useState<Record<string, number>>({});
  const [savingCount, setSavingCount] = useState<number>(0);
  const [lastSavedText, setLastSavedText] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const cellRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Clear optimistic overrides when targetAgent changes
  useEffect(() => {
    setOptimisticMap({});
    setEditingCell(null);
    setFocusedCell(null);
    setSaveError(null);
  }, [targetAgent.uid]);

  const displayedDays = useMemo(() => {
    if (periodMode === 'week') {
      return getWeekDays(weekAnchor);
    }
    return getMonthDays(monthState.year, monthState.monthIndex);
  }, [periodMode, weekAnchor, monthState]);

  const periodLabel = useMemo(() => {
    if (periodMode === 'week') {
      return formatWeekRangeLabel(displayedDays);
    }
    return formatMonthLabel(monthState.year, monthState.monthIndex);
  }, [periodMode, displayedDays, monthState]);

  const getCellValue = (date: string, kpiKey: KpiKey): number => {
    const optKey = `${targetAgent.uid}_${date}_${kpiKey}`;
    if (optKey in optimisticMap) {
      return optimisticMap[optKey];
    }
    const rec = activitiesByDate[date];
    return rec ? rec[kpiKey] || 0 : 0;
  };

  // Compute live indicator totals for the currently viewed week/month
  const indicatorTotals = useMemo(() => {
    const totals: Record<KpiKey, number> = {
      recommandations: 0,
      rdvPoses: 0,
      rdvVus: 0,
      r2Vendus: 0,
      r2Realises: 0,
      chiffreAffaires: 0,
    };
    for (const date of displayedDays) {
      for (const kpi of KPI_DEFINITIONS) {
        const optKey = `${targetAgent.uid}_${date}_${kpi.key}`;
        const val =
          optKey in optimisticMap
            ? optimisticMap[optKey]
            : activitiesByDate[date]?.[kpi.key] || 0;
        totals[kpi.key] += val;
      }
    }
    return totals;
  }, [displayedDays, activitiesByDate, optimisticMap, targetAgent.uid]);

  useEffect(() => {
    if (editingCell && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingCell]);

  const startEditing = (rowIdx: number, colIdx: number, initialChar?: string) => {
    const date = displayedDays[colIdx];
    const kpi = KPI_DEFINITIONS[rowIdx];
    if (!date || !kpi) return;

    const currentVal = getCellValue(date, kpi.key);
    setFocusedCell({ rowIdx, colIdx });
    setEditingCell({ rowIdx, colIdx });
    setDraftValue(
      initialChar !== undefined
        ? initialChar
        : currentVal === 0
        ? ''
        : String(currentVal)
    );
  };

  const commitEdit = async (moveNext?: CellCoord | null) => {
    if (!editingCell) return;
    const { rowIdx, colIdx } = editingCell;
    const date = displayedDays[colIdx];
    const kpi = KPI_DEFINITIONS[rowIdx];
    setEditingCell(null);

    if (date && kpi) {
      const normalized = draftValue.replace(',', '.').replace(/\s+/g, '').trim();
      const parsed = normalized === '' ? 0 : Number(normalized);
      const safeNum = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      const clamped =
        kpi.key === 'chiffreAffaires'
          ? Math.min(kpi.max, Math.round(safeNum * 100) / 100)
          : Math.min(kpi.max, Math.round(safeNum));

      const previousValue = getCellValue(date, kpi.key);
      if (clamped !== previousValue) {
        const optKey = `${targetAgent.uid}_${date}_${kpi.key}`;
        setOptimisticMap((prev) => ({ ...prev, [optKey]: clamped }));
        setSavingCount((c) => c + 1);
        setSaveError(null);
        try {
          await upsertDailyCell(
            targetAgent.uid,
            date,
            kpi.key,
            clamped,
            activitiesByDate[date],
            normalizeTeam(targetAgent.team)
          );
          const now = new Date();
          setLastSavedText(
            now.toLocaleTimeString('fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        } catch (err) {
          setOptimisticMap((prev) => {
            const copy = { ...prev };
            delete copy[optKey];
            return copy;
          });
          setSaveError(
            err instanceof Error
              ? "Impossible d'enregistrer la cellule."
              : 'Erreur de sauvegarde.'
          );
        } finally {
          setSavingCount((c) => Math.max(0, c - 1));
          setOptimisticMap((prev) => {
            const copy = { ...prev };
            delete copy[optKey];
            return copy;
          });
        }
      }
    }

    if (moveNext) {
      setFocusedCell(moveNext);
      const btnKey = `${moveNext.rowIdx}_${moveNext.colIdx}`;
      setTimeout(() => cellRefs.current[btnKey]?.focus(), 0);
    }
  };

  const cancelEdit = () => {
    if (!editingCell) return;
    const { rowIdx, colIdx } = editingCell;
    setEditingCell(null);
    setFocusedCell({ rowIdx, colIdx });
    const btnKey = `${rowIdx}_${colIdx}`;
    setTimeout(() => cellRefs.current[btnKey]?.focus(), 0);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!editingCell) return;
    const { rowIdx, colIdx } = editingCell;
    const maxRow = KPI_DEFINITIONS.length - 1;
    const maxCol = displayedDays.length - 1;

    if (e.key === 'Enter') {
      e.preventDefault();
      const nextCoord =
        rowIdx < maxRow
          ? { rowIdx: rowIdx + 1, colIdx }
          : colIdx < maxCol
          ? { rowIdx: 0, colIdx: colIdx + 1 }
          : null;
      void commitEdit(nextCoord);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const nextCol = e.shiftKey ? colIdx - 1 : colIdx + 1;
      const nextCoord =
        nextCol >= 0 && nextCol <= maxCol ? { rowIdx, colIdx: nextCol } : null;
      void commitEdit(nextCoord);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (rowIdx < maxRow) void commitEdit({ rowIdx: rowIdx + 1, colIdx });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (rowIdx > 0) void commitEdit({ rowIdx: rowIdx - 1, colIdx });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  };

  const handleCellButtonKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    const maxRow = KPI_DEFINITIONS.length - 1;
    const maxCol = displayedDays.length - 1;

    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEditing(rowIdx, colIdx);
      return;
    }
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      startEditing(rowIdx, colIdx, e.key);
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      startEditing(rowIdx, colIdx, '');
      return;
    }

    let next: CellCoord | null = null;
    if (e.key === 'ArrowRight' && colIdx < maxCol) next = { rowIdx, colIdx: colIdx + 1 };
    if (e.key === 'ArrowLeft' && colIdx > 0) next = { rowIdx, colIdx: colIdx - 1 };
    if (e.key === 'ArrowDown' && rowIdx < maxRow) next = { rowIdx: rowIdx + 1, colIdx };
    if (e.key === 'ArrowUp' && rowIdx > 0) next = { rowIdx: rowIdx - 1, colIdx };

    if (next) {
      e.preventDefault();
      setFocusedCell(next);
      cellRefs.current[`${next.rowIdx}_${next.colIdx}`]?.focus();
    }
  };

  const handlePrevPeriod = () => {
    if (periodMode === 'week') {
      setWeekAnchor((prev) => shiftWeek(prev, -1));
    } else {
      setMonthState((prev) => shiftMonth(prev.year, prev.monthIndex, -1));
    }
  };

  const handleNextPeriod = () => {
    if (periodMode === 'week') {
      setWeekAnchor((prev) => shiftWeek(prev, 1));
    } else {
      setMonthState((prev) => shiftMonth(prev.year, prev.monthIndex, 1));
    }
  };

  const handleToday = () => {
    const now = new Date();
    setWeekAnchor(todayIso);
    setMonthState({ year: now.getFullYear(), monthIndex: now.getMonth() });
  };

  const handleQuickExcelExport = () => {
    const startDate = displayedDays[0];
    const endDate = displayedDays[displayedDays.length - 1];
    const activitiesList = Object.values(activitiesByDate).filter(
      (a) => a.date >= startDate && a.date <= endDate
    );
    exportTeamExcelReport({
      agents: [targetAgent],
      activities: activitiesList,
      startDate,
      endDate,
      selectedAgentUid: targetAgent.uid,
    });
  };

  return (
    <div className="space-y-6">
      {/* Toolbar Header */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center gap-4">
          {/* Segmented Week / Month Toggle */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setPeriodMode('week')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                periodMode === 'week'
                  ? 'bg-[#0B162C] text-white'
                  : 'text-slate-600 hover:text-[#0B162C]'
              }`}
            >
              Vue Hebdomadaire
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('month')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                periodMode === 'month'
                  ? 'bg-[#0B162C] text-white'
                  : 'text-slate-600 hover:text-[#0B162C]'
              }`}
            >
              Vue Mensuelle
            </button>
          </div>

          {/* Date Stepper */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrevPeriod}
              aria-label="Période précédente"
              className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-[#0B162C] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 min-w-[205px] justify-center">
              <Calendar className="w-3.5 h-3.5 text-[#9A7524] shrink-0" />
              <span className="text-sm font-semibold text-[#0B162C] whitespace-nowrap">
                {periodLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={handleNextPeriod}
              aria-label="Période suivante"
              className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-[#0B162C] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="ml-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-[#0B162C] transition-colors cursor-pointer whitespace-nowrap"
            >
              Aujourd'hui
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 justify-between xl:justify-end">
          {/* Admin Agent Switcher */}
          {isAdmin && allAgents && allAgents.length > 0 && onSelectAgent && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="spreadsheet-agent-select"
                className="text-xs font-medium text-slate-500 whitespace-nowrap"
              >
                Mandataire :
              </label>
              <select
                id="spreadsheet-agent-select"
                value={targetAgent.uid}
                onChange={(e) => onSelectAgent(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
              >
                {allAgents.map((a) => (
                  <option key={a.uid} value={a.uid}>
                    {a.fullName} · {getTeamLabel(a.team, true)} · {a.sector}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Save status text (no decorative dots) */}
          <div className="text-xs text-slate-500 flex items-center gap-1.5 min-w-[160px] justify-end">
            {savingCount > 0 ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9A7524]" />
                <span>Enregistrement...</span>
              </>
            ) : saveError ? (
              <span className="text-red-700 font-medium">{saveError}</span>
            ) : lastSavedText ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                <span>Enregistré · {lastSavedText}</span>
              </>
            ) : (
              <span>Sauvegarde automatique active</span>
            )}
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={handleQuickExcelExport}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#0B162C] hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#9A7524]" />
              <span>Export Excel</span>
            </button>
          )}
        </div>
      </div>

      {/* Period KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {KPI_DEFINITIONS.map((kpi) => {
          const val = indicatorTotals[kpi.key];
          const isCa = kpi.key === 'chiffreAffaires';
          return (
            <div
              key={kpi.key}
              className={`rounded-xl border p-4 ${
                isCa
                  ? 'bg-[#0B162C] border-[#0B162C] text-white'
                  : 'bg-white border-slate-200 text-[#0B162C]'
              }`}
            >
              <p
                className={`text-xs font-medium truncate ${
                  isCa ? 'text-[#E5C97B]' : 'text-slate-500'
                }`}
              >
                {kpi.label}
              </p>
              <p
                className={`mt-1.5 text-xl font-semibold tabular-nums font-mono truncate ${
                  isCa ? 'text-white' : 'text-[#0B162C]'
                }`}
              >
                {kpi.unit === 'currency' ? formatEuro(val) : formatNumber(val)}
              </p>
            </div>
          );
        })}
      </div>

      {/* Interactive Excel-like Spreadsheet Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="font-semibold text-[#0B162C]">
              {targetAgent.fullName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-[#9A7524]">
              {getTeamLabel(targetAgent.team)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{targetAgent.sector}</span>
            <span aria-hidden="true">·</span>
            <span>
              Cliquez directement dans une cellule pour modifier (Entrée ou Tab pour naviguer)
            </span>
          </div>
          <span className="text-xs text-slate-500">
            {periodMode === 'week' ? '7 jours' : `${displayedDays.length} jours`}
          </span>
        </div>

        {loading ? (
          <div className="p-8 space-y-3">
            {KPI_DEFINITIONS.map((kpi) => (
              <div
                key={kpi.key}
                className="h-10 rounded-md bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto excel-scroll">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-[#0B162C] text-white">
                  <th
                    scope="col"
                    className="sticky left-0 z-20 bg-[#0B162C] px-4 py-3 text-xs font-semibold tracking-wide border-r border-white/15 min-w-[190px] w-[190px]"
                  >
                    Indicateur
                  </th>
                  {displayedDays.map((iso) => {
                    const info = getDayHeaderInfo(iso);
                    return (
                      <th
                        key={iso}
                        scope="col"
                        className={`px-2 py-2.5 text-center border-r border-white/10 min-w-[84px] ${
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
                    className="sticky right-0 z-20 bg-[#162A4D] text-[#E5C97B] px-4 py-3 text-right text-xs font-semibold border-l border-white/15 min-w-[120px] w-[120px]"
                  >
                    Total
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {KPI_DEFINITIONS.map((kpi, rowIdx) => {
                  const isCa = kpi.key === 'chiffreAffaires';
                  const rowTotal = indicatorTotals[kpi.key];

                  return (
                    <tr
                      key={kpi.key}
                      className={`group transition-colors ${
                        isCa ? 'bg-amber-50/35' : 'bg-white hover:bg-slate-50/70'
                      }`}
                    >
                      {/* Sticky Left Indicator Label */}
                      <th
                        scope="row"
                        className={`sticky left-0 z-10 px-4 py-2.5 text-sm font-medium border-r border-slate-200 whitespace-nowrap ${
                          isCa
                            ? 'bg-[#FAF6EC] text-[#0B162C] font-semibold'
                            : 'bg-white group-hover:bg-slate-50 text-[#0B162C]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span>{kpi.label}</span>
                          {kpi.unit === 'currency' && (
                            <span className="text-xs font-mono text-[#9A7524]">
                              €
                            </span>
                          )}
                        </div>
                      </th>

                      {/* Editable Date Cells */}
                      {displayedDays.map((iso, colIdx) => {
                        const info = getDayHeaderInfo(iso);
                        const isEditing =
                          editingCell?.rowIdx === rowIdx &&
                          editingCell?.colIdx === colIdx;
                        const isFocused =
                          focusedCell?.rowIdx === rowIdx &&
                          focusedCell?.colIdx === colIdx;
                        const val = getCellValue(iso, kpi.key);

                        return (
                          <td
                            key={iso}
                            className={`p-0 border-r border-slate-200 h-11 relative ${
                              info.isToday
                                ? 'bg-[#C9A24D]/8'
                                : info.isWeekend
                                ? 'bg-slate-50/80'
                                : ''
                            }`}
                          >
                            {isEditing ? (
                              <input
                                ref={inputRef}
                                type="number"
                                inputMode="decimal"
                                min={0}
                                max={kpi.max}
                                step={kpi.step}
                                value={draftValue}
                                onChange={(e) => setDraftValue(e.target.value)}
                                onBlur={() => void commitEdit(null)}
                                onKeyDown={handleInputKeyDown}
                                aria-label={`${kpi.label} le ${iso}`}
                                className="no-spinner w-full h-11 px-2 text-right font-mono tabular-nums text-sm font-medium text-[#0B162C] bg-white outline-none ring-2 ring-inset ring-[#C9A24D]"
                              />
                            ) : (
                              <button
                                ref={(el) => {
                                  cellRefs.current[`${rowIdx}_${colIdx}`] = el;
                                }}
                                type="button"
                                onClick={() => startEditing(rowIdx, colIdx)}
                                onKeyDown={(e) =>
                                  handleCellButtonKeyDown(e, rowIdx, colIdx)
                                }
                                aria-label={`${kpi.label} le ${iso} : ${val}`}
                                className={`w-full h-11 px-2.5 text-right font-mono tabular-nums text-sm transition-colors cursor-cell focus:outline-none ${
                                  isFocused
                                    ? 'ring-2 ring-inset ring-[#0B162C] bg-[#F4ECD8]/45'
                                    : 'hover:bg-[#F4ECD8]/35'
                                } ${
                                  val > 0
                                    ? 'font-medium text-[#0B162C]'
                                    : 'text-slate-300'
                                }`}
                              >
                                {val === 0
                                  ? '–'
                                  : kpi.unit === 'currency'
                                  ? formatNumber(val)
                                  : formatNumber(val)}
                              </button>
                            )}
                          </td>
                        );
                      })}

                      {/* Sticky Right Row Total */}
                      <td
                        className={`sticky right-0 z-10 px-4 py-2.5 text-right font-mono tabular-nums text-sm font-semibold border-l border-slate-200 whitespace-nowrap ${
                          isCa
                            ? 'bg-[#0B162C] text-[#E5C97B]'
                            : 'bg-slate-50 text-[#0B162C]'
                        }`}
                      >
                        {kpi.unit === 'currency'
                          ? formatEuro(rowTotal)
                          : formatNumber(rowTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
