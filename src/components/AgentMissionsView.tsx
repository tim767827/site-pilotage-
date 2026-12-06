import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  MessageSquare,
} from 'lucide-react';
import { Mission, MissionStatus } from '../types/activity.ts';
import {
  classifyMission,
  formatFullDateFr,
  getTodayIso,
} from '../lib/dateUtils.ts';
import { agentUpdateMissionStatus } from '../lib/activityService.ts';

interface AgentMissionsViewProps {
  missions: Mission[];
  compact?: boolean;
  initialFilter?: 'today' | 'week' | 'overdue' | 'all' | 'done';
  onViewAll?: () => void;
}

export function AgentMissionsView({
  missions,
  compact = false,
  initialFilter = 'all',
  onViewAll,
}: AgentMissionsViewProps) {
  const todayIso = getTodayIso();
  const [filter, setFilter] = useState<'today' | 'week' | 'overdue' | 'all' | 'done'>(
    initialFilter
  );
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [expandedCommentId, setExpandedCommentId] = useState<string | null>(null);

  const categorized = useMemo(() => {
    const overdue: Mission[] = [];
    const today: Mission[] = [];
    const week: Mission[] = [];
    const done: Mission[] = [];

    for (const m of missions) {
      const cls = classifyMission(m, todayIso);
      if (cls.isDone) done.push(m);
      if (cls.isOverdue) overdue.push(m);
      if (cls.isToday) today.push(m);
      if (cls.isThisWeek) week.push(m);
    }
    return { overdue, today, week, done, all: missions };
  }, [missions, todayIso]);

  const visibleMissions = useMemo(() => {
    const list = categorized[filter];
    return compact ? list.slice(0, 6) : list;
  }, [categorized, filter, compact]);

  const handleStatusChange = async (
    mission: Mission,
    nextStatus: MissionStatus
  ) => {
    setSavingId(mission.id);
    const comment =
      commentDrafts[mission.id] !== undefined
        ? commentDrafts[mission.id]
        : mission.completionComment || '';
    try {
      await agentUpdateMissionStatus(mission.id, nextStatus, comment);
      if (nextStatus === 'done') {
        setExpandedCommentId(null);
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveComment = async (mission: Mission) => {
    setSavingId(mission.id);
    const comment =
      commentDrafts[mission.id] !== undefined
        ? commentDrafts[mission.id]
        : mission.completionComment || '';
    try {
      await agentUpdateMissionStatus(mission.id, mission.status, comment);
      setExpandedCommentId(null);
    } finally {
      setSavingId(null);
    }
  };

  const statusLabel = (status: MissionStatus) => {
    if (status === 'done') return 'Terminée';
    if (status === 'in_progress') return 'En cours';
    return 'À faire';
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#0B162C]">
            {compact ? 'Mes missions' : 'Suivi complet de mes missions'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {categorized.overdue.length > 0
              ? `${categorized.overdue.length} en retard · ${categorized.today.length} aujourd'hui · ${categorized.week.length} cette semaine`
              : `${categorized.today.length} aujourd'hui · ${categorized.week.length} cette semaine · ${categorized.done.length} terminée(s)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'today', label: `Aujourd'hui (${categorized.today.length})` },
              { id: 'week', label: `Semaine (${categorized.week.length})` },
              { id: 'overdue', label: `En retard (${categorized.overdue.length})` },
              { id: 'all', label: `Toutes (${categorized.all.length})` },
              { id: 'done', label: `Terminées (${categorized.done.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                filter === tab.id
                  ? 'bg-[#0B162C] text-[#E5C97B] border-[#0B162C]'
                  : 'bg-white text-slate-600 border-slate-200 hover:text-[#0B162C]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y divide-slate-100">
        {visibleMissions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Aucune mission dans cette catégorie.
          </div>
        ) : (
          visibleMissions.map((mission) => {
            const cls = classifyMission(mission, todayIso);
            const isSaving = savingId === mission.id;
            const currentComment =
              commentDrafts[mission.id] !== undefined
                ? commentDrafts[mission.id]
                : mission.completionComment || '';
            const showCommentBox =
              expandedCommentId === mission.id ||
              (mission.status === 'done' && mission.completionComment !== '');

            return (
              <div
                key={mission.id}
                className={`p-5 transition-colors ${
                  cls.isOverdue ? 'bg-red-50/35' : 'hover:bg-slate-50/60'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          cls.isOverdue
                            ? 'text-red-700'
                            : mission.status === 'done'
                            ? 'text-emerald-700'
                            : mission.status === 'in_progress'
                            ? 'text-[#9A7524]'
                            : 'text-[#0B162C]'
                        }`}
                      >
                        {cls.isOverdue ? 'En retard' : statusLabel(mission.status)}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-500">
                        Créée le {formatFullDateFr(mission.createdDate)}
                      </span>
                      {mission.dueDate && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 ${
                              cls.isOverdue
                                ? 'text-red-700 font-medium'
                                : 'text-slate-500'
                            }`}
                          >
                            {cls.isOverdue ? (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            ) : (
                              <CalendarClock className="w-3.5 h-3.5" />
                            )}
                            Échéance {formatFullDateFr(mission.dueDate)}
                          </span>
                        </>
                      )}
                      {mission.status === 'done' && mission.completedAt && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-emerald-700">
                            Réalisée le {formatFullDateFr(mission.completedAt)}
                          </span>
                        </>
                      )}
                    </div>

                    <h3
                      className={`text-sm font-semibold ${
                        mission.status === 'done'
                          ? 'text-slate-500 line-through'
                          : 'text-[#0B162C]'
                      }`}
                    >
                      {mission.title}
                    </h3>

                    {mission.description && (
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                        {mission.description}
                      </p>
                    )}
                  </div>

                  {/* Interactive Status & Comment Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleStatusChange(mission, 'todo')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          mission.status === 'todo'
                            ? 'bg-white text-[#0B162C] shadow-xs'
                            : 'text-slate-500 hover:text-[#0B162C]'
                        }`}
                      >
                        <Circle className="w-3 h-3" />
                        <span>À faire</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          void handleStatusChange(mission, 'in_progress')
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          mission.status === 'in_progress'
                            ? 'bg-[#0B162C] text-[#E5C97B]'
                            : 'text-slate-500 hover:text-[#0B162C]'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        <span>En cours</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleStatusChange(mission, 'done')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          mission.status === 'done'
                            ? 'bg-emerald-700 text-white'
                            : 'text-slate-500 hover:text-emerald-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Terminée</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCommentId(
                          expandedCommentId === mission.id ? null : mission.id
                        )
                      }
                      title="Ajouter ou modifier un commentaire"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:text-[#0B162C] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Commentaire</span>
                    </button>
                  </div>
                </div>

                {showCommentBox && (
                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={800}
                      value={currentComment}
                      onChange={(e) =>
                        setCommentDrafts((prev) => ({
                          ...prev,
                          [mission.id]: e.target.value,
                        }))
                      }
                      placeholder="Commentaire facultatif de réalisation..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                    />
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveComment(mission)}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0B162C] text-white text-xs font-medium hover:bg-[#162A4D] cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      {isSaving ? 'Enregistrement...' : 'Enregistrer'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {compact && onViewAll && missions.length > 6 && (
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 text-right">
          <button
            type="button"
            onClick={onViewAll}
            className="text-xs font-semibold text-[#0B162C] hover:text-[#9A7524] cursor-pointer"
          >
            Voir toutes mes missions ({missions.length}) →
          </button>
        </div>
      )}
    </div>
  );
}
