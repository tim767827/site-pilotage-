import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Megaphone,
  Table2,
  Target,
} from 'lucide-react';
import {
  Announcement,
  DailyActivity,
  getTeamLabel,
  Goal,
  KPI_DEFINITIONS,
  KpiKey,
  Mission,
  normalizeTeam,
  TeamUser,
} from '../types/activity.ts';
import {
  classifyMission,
  computeGoalProgress,
  formatEuro,
  formatFullDateFr,
  formatNumber,
  getTodayIso,
  getWeekDays,
} from '../lib/dateUtils.ts';
import { AgentMissionsView } from './AgentMissionsView.tsx';
import { TodayRdvWidget } from './rdv/TodayRdvWidget.tsx';

interface AgentDashboardProps {
  profile: TeamUser;
  activitiesByDate: Record<string, DailyActivity>;
  missions: Mission[];
  goals: Goal[];
  announcements: Announcement[];
  onOpenSpreadsheet: () => void;
  onOpenMissions: () => void;
  onOpenAnnouncements: () => void;
  onOpenAgenda: () => void;
}

export function AgentDashboard({
  profile,
  activitiesByDate,
  missions,
  goals,
  announcements,
  onOpenSpreadsheet,
  onOpenMissions,
  onOpenAnnouncements,
  onOpenAgenda,
}: AgentDashboardProps) {
  const todayIso = getTodayIso();
  const firstName = profile.fullName.trim().split(/\s+/)[0] || profile.fullName;
  const myTeam = normalizeTeam(profile.team);

  const visibleAnnouncements = useMemo(
    () =>
      announcements.filter(
        (ann) => !ann.targetTeam || ann.targetTeam === 'all' || ann.targetTeam === myTeam
      ),
    [announcements, myTeam]
  );

  const activitiesList = useMemo(
    () => Object.values(activitiesByDate),
    [activitiesByDate]
  );

  // Weekly & Monthly personal statistics
  const stats = useMemo(() => {
    const weekSet = new Set(getWeekDays(todayIso));
    const currentMonthKey = todayIso.slice(0, 7);

    const weekTotals: Record<KpiKey, number> = {
      recommandations: 0,
      rdvPoses: 0,
      rdvVus: 0,
      r2Vendus: 0,
      r2Realises: 0,
      chiffreAffaires: 0,
    };
    const monthTotals: Record<KpiKey, number> = {
      recommandations: 0,
      rdvPoses: 0,
      rdvVus: 0,
      r2Vendus: 0,
      r2Realises: 0,
      chiffreAffaires: 0,
    };

    for (const act of activitiesList) {
      if (weekSet.has(act.date)) {
        for (const k of KPI_DEFINITIONS) weekTotals[k.key] += act[k.key] || 0;
      }
      if (act.monthKey === currentMonthKey) {
        for (const k of KPI_DEFINITIONS) monthTotals[k.key] += act[k.key] || 0;
      }
    }
    return { weekTotals, monthTotals };
  }, [activitiesList, todayIso]);

  const missionCounts = useMemo(() => {
    let today = 0;
    let week = 0;
    let overdue = 0;
    for (const m of missions) {
      const c = classifyMission(m, todayIso);
      if (c.isOverdue) overdue++;
      if (c.isToday) today++;
      if (c.isThisWeek) week++;
    }
    return { today, week, overdue };
  }, [missions, todayIso]);

  const activeGoals = useMemo(
    () => goals.filter((g) => g.active),
    [goals]
  );

  const periodLabelFr = (p: Goal['periodType']) =>
    p === 'daily' ? 'Quotidien' : p === 'weekly' ? 'Hebdomadaire' : 'Mensuel';

  return (
    <div className="space-y-6">
      {/* Welcome Banner + Quick Spreadsheet Access */}
      <section className="bg-[#0B162C] text-white rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#E5C97B]">
            <span>{formatFullDateFr(todayIso)}</span>
            <span aria-hidden="true">·</span>
            <span>{getTeamLabel(myTeam)}</span>
            <span aria-hidden="true">·</span>
            <span>{profile.sector}</span>
          </div>
          <h2
            className="text-2xl sm:text-3xl font-semibold tracking-tight text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Bonjour {firstName}, prêt pour votre journée à {getTeamLabel(myTeam, true)}.
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Vous avez{' '}
            <strong className="text-white font-semibold">
              {missionCounts.today} mission(s) du jour
            </strong>
            ,{' '}
            <strong className="text-white font-semibold">
              {missionCounts.week} cette semaine
            </strong>
            {missionCounts.overdue > 0 && (
              <>
                {' '}
                et{' '}
                <strong className="text-amber-300 font-semibold">
                  {missionCounts.overdue} mission(s) en retard
                </strong>
              </>
            )}
            .
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSpreadsheet}
          className="inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-lg bg-[#C9A24D] text-[#0B162C] text-sm font-semibold hover:bg-[#D6B25E] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Table2 className="w-4 h-4" />
          <span>Saisir mes chiffres</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </section>

      {/* Agenda : rendez-vous du jour et fiches à compléter */}
      <TodayRdvWidget profile={profile} onOpenAgenda={onOpenAgenda} />

      {/* Main Personal Statistics Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="bg-[#0B162C] text-white border border-[#0B162C] rounded-xl p-4">
          <p className="text-xs font-medium text-[#E5C97B]">CA du mois</p>
          <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums">
            {formatEuro(stats.monthTotals.chiffreAffaires)}
          </p>
          <p className="mt-1 text-[11px] text-slate-300 font-mono tabular-nums">
            Semaine : {formatEuro(stats.weekTotals.chiffreAffaires)}
          </p>
        </div>

        {(
          [
            { key: 'recommandations', label: 'Recommandations' },
            { key: 'rdvPoses', label: 'RDV posés' },
            { key: 'rdvVus', label: 'RDV vus' },
            { key: 'r2Vendus', label: 'R2 vendus' },
            { key: 'r2Realises', label: 'R2 réalisés' },
          ] as const
        ).map((item) => (
          <div
            key={item.key}
            className="bg-white border border-slate-200 rounded-xl p-4"
          >
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#0B162C]">
              {formatNumber(stats.monthTotals[item.key])}
            </p>
            <p className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
              Semaine : {formatNumber(stats.weekTotals[item.key])}
            </p>
          </div>
        ))}
      </section>

      {/* Personal Goals with Automatic Progress Bars */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-2.5">
            <Target className="w-4 h-4 text-[#9A7524]" />
            <div>
              <h2 className="text-base font-semibold text-[#0B162C]">
                Mes objectifs personnels
              </h2>
              <p className="text-xs text-slate-500">
                Progression calculée automatiquement à partir de votre tableau de suivi
              </p>
            </div>
          </div>
        </div>

        {activeGoals.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-lg">
            Aucun objectif individuel n'est encore défini par l'administrateur.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {activeGoals.map((goal) => {
              const kpiDef = KPI_DEFINITIONS.find((k) => k.key === goal.kpiKey)!;
              const prog = computeGoalProgress(
                goal.kpiKey,
                goal.periodType,
                goal.targetValue,
                activitiesList,
                todayIso
              );
              const reached = prog.rawPercent >= 100;

              return (
                <div
                  key={goal.id}
                  className="border border-slate-200 rounded-lg p-4 bg-slate-50/50 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0B162C]">
                      {kpiDef.label}
                    </span>
                    <span className="text-[11px] font-medium text-[#9A7524]">
                      {periodLabelFr(goal.periodType)}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-mono tabular-nums font-semibold text-[#0B162C]">
                      {kpiDef.unit === 'currency'
                        ? `${formatEuro(prog.current)} / ${formatEuro(prog.target)}`
                        : `${formatNumber(prog.current)} / ${formatNumber(prog.target)}`}
                    </span>
                    <span
                      className={`text-xs font-mono tabular-nums font-semibold ${
                        reached ? 'text-emerald-700' : 'text-[#0B162C]'
                      }`}
                    >
                      {prog.rawPercent}%
                    </span>
                  </div>

                  <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        reached ? 'bg-emerald-600' : 'bg-[#C9A24D]'
                      }`}
                      style={{ width: `${prog.barPercent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Two-Column Lower Section: Missions + Team Announcements */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8">
          <AgentMissionsView
            missions={missions}
            compact
            initialFilter={missionCounts.overdue > 0 ? 'overdue' : 'today'}
            onViewAll={onOpenMissions}
          />
        </div>

        {/* Team News / Actualités */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#9A7524]" />
              <h2 className="text-base font-semibold text-[#0B162C]">
                Actualités de l'équipe
              </h2>
            </div>
            {visibleAnnouncements.length > 0 && (
              <button
                type="button"
                onClick={onOpenAnnouncements}
                className="text-xs font-medium text-[#9A7524] hover:text-[#0B162C] cursor-pointer whitespace-nowrap"
              >
                Tout voir
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {visibleAnnouncements.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Aucune actualité publiée pour le moment.
              </div>
            ) : (
              visibleAnnouncements.slice(0, 4).map((ann) => {
                const isImportant = ann.importance === 'important';
                return (
                  <div
                    key={ann.id}
                    className={`p-5 space-y-1.5 ${
                      isImportant ? 'bg-[#FAF6EC]/60' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isImportant ? 'text-[#9A7524]' : 'text-slate-500'
                        }`}
                      >
                        {isImportant && (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {isImportant ? 'Importante' : 'Information'}
                      </span>
                      <span className="text-slate-400">
                        {formatFullDateFr(ann.publishedDate)}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#0B162C]">
                      {ann.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3 whitespace-pre-line">
                      {ann.message}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
