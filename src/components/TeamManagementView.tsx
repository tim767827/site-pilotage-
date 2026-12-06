import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ClipboardList,
  Edit3,
  ExternalLink,
  Plus,
  Target,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import {
  DailyActivity,
  getTeamFilterLabel,
  getTeamLabel,
  Goal,
  GoalPeriodType,
  KPI_DEFINITIONS,
  KpiKey,
  Mission,
  MissionStatus,
  normalizeTeam,
  TeamFilter,
  TeamId,
  TeamUser,
  UserRole,
} from '../types/activity.ts';
import {
  classifyMission,
  computeGoalProgress,
  formatEuro,
  formatFullDateFr,
  formatNumber,
  getTodayIso,
} from '../lib/dateUtils.ts';
import {
  adminApproveUser,
  adminChangeUserTeam,
  adminCreateGoal,
  adminCreateManagedMandataire,
  adminCreateMissionsForAgents,
  adminDeleteGoal,
  adminDeleteMission,
  adminDeleteTeamMember,
  adminRejectUser,
  adminUpdateGoal,
  adminUpdateMission,
  adminUpdateTeamMember,
} from '../lib/activityService.ts';

interface TeamManagementViewProps {
  currentAdminUid: string;
  teamFilter: TeamFilter;
  users: TeamUser[];
  missions: Mission[];
  goals: Goal[];
  trackingActivities: DailyActivity[];
  onInspectAgent: (uid: string) => void;
}

const MISSION_TEMPLATES = [
  'Poser 5 rendez-vous',
  'Rappeler un client',
  'Préparer un dossier',
  'Contacter un prospect',
  'Effectuer un suivi client',
  'Organiser un rendez-vous',
];

export function TeamManagementView({
  currentAdminUid,
  teamFilter,
  users,
  missions,
  goals,
  trackingActivities,
  onInspectAgent,
}: TeamManagementViewProps) {
  const todayIso = getTodayIso();
  const [subTab, setSubTab] = useState<'overview' | 'missions' | 'goals' | 'accounts'>(
    'overview'
  );
  const [dailyDate, setDailyDate] = useState<string>(todayIso);

  // Pending approvals chosen team per UID
  const [pendingTeamMap, setPendingTeamMap] = useState<Record<string, TeamId>>({});
  const [movingUid, setMovingUid] = useState<string | null>(null);

  // Mission creation state
  const [mTitle, setMTitle] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mDueDate, setMDueDate] = useState('');
  const [mSelectedUids, setMSelectedUids] = useState<string[]>([]);
  const [mCreating, setMCreating] = useState(false);
  const [mFilterAgent, setMFilterAgent] = useState<string>('ALL');
  const [mFilterStatus, setMFilterStatus] = useState<
    'ALL' | 'overdue' | MissionStatus
  >('ALL');
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [editMissionTitle, setEditMissionTitle] = useState('');
  const [editMissionDesc, setEditMissionDesc] = useState('');
  const [editMissionDue, setEditMissionDue] = useState('');
  const [editMissionStatus, setEditMissionStatus] = useState<MissionStatus>('todo');

  // Goal creation & edit state
  const [gOwnerUid, setGOwnerUid] = useState<string>('');
  const [gKpiKey, setGKpiKey] = useState<KpiKey>('rdvPoses');
  const [gPeriodType, setGPeriodType] = useState<GoalPeriodType>('weekly');
  const [gTargetValue, setGTargetValue] = useState<string>('5');
  const [gCreating, setGCreating] = useState(false);
  const [gFilterAgent, setGFilterAgent] = useState<string>('ALL');
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [editGoalTarget, setEditGoalTarget] = useState<string>('');
  const [editGoalPeriod, setEditGoalPeriod] = useState<GoalPeriodType>('weekly');

  // Account creation state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTeam, setNewTeam] = useState<TeamId>(
    teamFilter === 'rouen' ? 'rouen' : 'tours'
  );
  const [newSector, setNewSector] = useState(
    teamFilter === 'rouen' ? 'Rouen Centre' : 'Tours Centre'
  );
  const [newRole, setNewRole] = useState<UserRole>('mandataire');
  const [creatingAccount, setCreatingAccount] = useState(false);

  const userTeamByUid = useMemo(() => {
    const map = new Map<string, TeamId>();
    for (const u of users) {
      map.set(u.uid, normalizeTeam(u.team));
    }
    return map;
  }, [users]);

  const pendingUsers = useMemo(
    () => users.filter((u) => u.approvalStatus === 'pending'),
    [users]
  );

  const scopedUsers = useMemo(() => {
    if (teamFilter === 'all') return users;
    return users.filter(
      (u) => u.role === 'admin' || normalizeTeam(u.team) === teamFilter
    );
  }, [users, teamFilter]);

  const approvedMandataires = useMemo(
    () =>
      scopedUsers
        .filter(
          (u) =>
            u.role === 'mandataire' &&
            (u.approvalStatus ?? 'approved') === 'approved'
        )
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr')),
    [scopedUsers]
  );

  const activeMandataires = useMemo(
    () => approvedMandataires.filter((u) => u.active),
    [approvedMandataires]
  );

  const scopedMissions = useMemo(() => {
    if (teamFilter === 'all') return missions;
    return missions.filter((m) => {
      const t = userTeamByUid.get(m.assignedToUid) ?? normalizeTeam(m.team);
      return t === teamFilter;
    });
  }, [missions, teamFilter, userTeamByUid]);

  const scopedGoals = useMemo(() => {
    if (teamFilter === 'all') return goals;
    return goals.filter((g) => {
      const t = userTeamByUid.get(g.ownerUid) ?? normalizeTeam(g.team);
      return t === teamFilter;
    });
  }, [goals, teamFilter, userTeamByUid]);

  const activitiesByAgent = useMemo(() => {
    const map = new Map<string, DailyActivity[]>();
    for (const act of trackingActivities) {
      const arr = map.get(act.ownerUid) || [];
      arr.push(act);
      map.set(act.ownerUid, arr);
    }
    return map;
  }, [trackingActivities]);

  const dailyActivityMap = useMemo(() => {
    const map = new Map<string, DailyActivity>();
    for (const act of trackingActivities) {
      if (act.date === dailyDate) {
        map.set(act.ownerUid, act);
      }
    }
    return map;
  }, [trackingActivities, dailyDate]);

  const missionSummaryByAgent = useMemo(() => {
    const map = new Map<
      string,
      { todo: number; inProgress: number; done: number; overdue: number }
    >();
    for (const m of scopedMissions) {
      const entry = map.get(m.assignedToUid) || {
        todo: 0,
        inProgress: 0,
        done: 0,
        overdue: 0,
      };
      const cls = classifyMission(m, todayIso);
      if (cls.isOverdue) entry.overdue++;
      if (m.status === 'done') entry.done++;
      else if (m.status === 'in_progress') entry.inProgress++;
      else entry.todo++;
      map.set(m.assignedToUid, entry);
    }
    return map;
  }, [scopedMissions, todayIso]);

  const filteredMissions = useMemo(() => {
    return scopedMissions.filter((m) => {
      if (mFilterAgent !== 'ALL' && m.assignedToUid !== mFilterAgent) return false;
      const cls = classifyMission(m, todayIso);
      if (mFilterStatus === 'overdue') return cls.isOverdue;
      if (mFilterStatus !== 'ALL' && m.status !== mFilterStatus) return false;
      return true;
    });
  }, [scopedMissions, mFilterAgent, mFilterStatus, todayIso]);

  const filteredGoals = useMemo(() => {
    return scopedGoals.filter((g) => {
      if (gFilterAgent !== 'ALL' && g.ownerUid !== gFilterAgent) return false;
      return true;
    });
  }, [scopedGoals, gFilterAgent]);

  const toggleMissionAgent = (uid: string) => {
    setMSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleCreateMissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim() || mSelectedUids.length === 0) return;
    setMCreating(true);
    try {
      const targets = activeMandataires
        .filter((u) => mSelectedUids.includes(u.uid))
        .map((u) => ({
          uid: u.uid,
          fullName: u.fullName,
          team: normalizeTeam(u.team),
        }));
      await adminCreateMissionsForAgents({
        title: mTitle,
        description: mDesc,
        dueDate: mDueDate,
        targetAgents: targets,
        adminUid: currentAdminUid,
      });
      setMTitle('');
      setMDesc('');
      setMDueDate('');
      setMSelectedUids([]);
    } finally {
      setMCreating(false);
    }
  };

  const handleStartEditMission = (m: Mission) => {
    setEditingMissionId(m.id);
    setEditMissionTitle(m.title);
    setEditMissionDesc(m.description);
    setEditMissionDue(m.dueDate);
    setEditMissionStatus(m.status);
  };

  const handleSaveMissionEdit = async (m: Mission) => {
    if (!editMissionTitle.trim()) return;
    await adminUpdateMission(m, {
      title: editMissionTitle.trim(),
      description: editMissionDesc.trim(),
      dueDate: editMissionDue,
      status: editMissionStatus,
    });
    setEditingMissionId(null);
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetOwnerUid = gOwnerUid || activeMandataires[0]?.uid;
    const owner = activeMandataires.find((u) => u.uid === targetOwnerUid);
    const numTarget = Number(gTargetValue);
    if (!owner || !Number.isFinite(numTarget) || numTarget <= 0) return;

    setGCreating(true);
    try {
      await adminCreateGoal({
        ownerUid: owner.uid,
        ownerName: owner.fullName,
        team: normalizeTeam(owner.team),
        kpiKey: gKpiKey,
        periodType: gPeriodType,
        targetValue: numTarget,
        adminUid: currentAdminUid,
      });
      setGTargetValue('5');
    } finally {
      setGCreating(false);
    }
  };

  const handleSaveGoalEdit = async (goalId: string) => {
    const num = Number(editGoalTarget);
    if (!Number.isFinite(num) || num <= 0) return;
    await adminUpdateGoal(goalId, {
      targetValue: num,
      periodType: editGoalPeriod,
    });
    setEditingGoalId(null);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) return;
    setCreatingAccount(true);
    try {
      await adminCreateManagedMandataire({
        fullName: newName,
        email: newEmail,
        team: newTeam,
        sector: newSector || (newTeam === 'rouen' ? 'Rouen Centre' : 'Tours Centre'),
        role: newRole,
      });
      setNewName('');
      setNewEmail('');
    } finally {
      setCreatingAccount(false);
    }
  };

  const handleMoveUserTeam = async (uid: string, targetTeam: TeamId) => {
    setMovingUid(uid);
    try {
      await adminChangeUserTeam(uid, targetTeam);
    } finally {
      setMovingUid(null);
    }
  };

  const periodFr = (p: GoalPeriodType) =>
    p === 'daily' ? 'Quotidien' : p === 'weekly' ? 'Hebdomadaire' : 'Mensuel';

  return (
    <div className="space-y-6">
      {/* Pending Registration Approvals Banner */}
      {pendingUsers.length > 0 && (
        <section className="bg-[#FAF6EC] border border-[#C9A24D] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <UserPlus className="w-5 h-5 text-[#9A7524]" />
              <div>
                <h2 className="text-sm font-semibold text-[#0B162C]">
                  Demandes d'inscription en attente ({pendingUsers.length})
                </h2>
                <p className="text-xs text-slate-600">
                  Choisissez l'équipe de rattachement (Tours ou Rouen) lors de la validation de chaque nouveau mandataire.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {pendingUsers.map((u) => {
              const selectedTeam = pendingTeamMap[u.uid] ?? normalizeTeam(u.team);
              return (
                <div
                  key={u.uid}
                  className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0B162C] truncate">
                      {u.fullName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{u.email}</p>
                    <p className="text-xs text-[#9A7524] mt-0.5">{u.sector}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Équipe pour ${u.fullName}`}
                      value={selectedTeam}
                      onChange={(e) =>
                        setPendingTeamMap((prev) => ({
                          ...prev,
                          [u.uid]: e.target.value as TeamId,
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#0B162C]"
                    >
                      <option value="tours">Équipe Tours</option>
                      <option value="rouen">Équipe Rouen</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void adminApproveUser(u.uid, selectedTeam)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B162C] text-white text-xs font-medium hover:bg-[#162A4D] cursor-pointer whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5 text-[#E5C97B]" />
                      <span>Accepter</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void adminRejectUser(u.uid)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50 cursor-pointer whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Refuser</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Sub-navigation Segmented Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 inline-flex flex-wrap gap-1">
        {(
          [
            { id: 'overview', label: 'Vue quotidienne & Suivi équipe', icon: Users },
            { id: 'missions', label: `Missions (${scopedMissions.length})`, icon: ClipboardList },
            { id: 'goals', label: `Objectifs (${scopedGoals.length})`, icon: Target },
            { id: 'accounts', label: `Comptes (${scopedUsers.length})`, icon: UserCheck },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0B162C] text-[#E5C97B]'
                  : 'text-slate-600 hover:text-[#0B162C] hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: DAILY QUICK VIEW + AGENT OVERVIEW */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          {/* Quick Daily Team Activity View */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0B162C]">
                  Vue quotidienne rapide de l'équipe
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chiffres saisis par chaque mandataire pour la journée du {formatFullDateFr(dailyDate)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#9A7524]" />
                <input
                  type="date"
                  aria-label="Date de la vue quotidienne"
                  value={dailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0B162C] text-white text-xs">
                    <th className="px-4 py-3 font-semibold">Mandataire</th>
                    <th className="px-3 py-3 text-right font-semibold">Recom.</th>
                    <th className="px-3 py-3 text-right font-semibold">RDV posés</th>
                    <th className="px-3 py-3 text-right font-semibold">RDV vus</th>
                    <th className="px-3 py-3 text-right font-semibold">R2 vendus</th>
                    <th className="px-3 py-3 text-right font-semibold">R2 réalisés</th>
                    <th className="px-4 py-3 text-right font-semibold text-[#E5C97B]">
                      CA (€)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {activeMandataires.map((agent) => {
                    const act = dailyActivityMap.get(agent.uid);
                    return (
                      <tr key={agent.uid} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => onInspectAgent(agent.uid)}
                            className="text-left hover:text-[#9A7524] cursor-pointer"
                          >
                            <p className="font-medium text-[#0B162C]">
                              {agent.fullName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              <span className="font-medium text-[#9A7524]">
                                {getTeamLabel(agent.team, true)}
                              </span>{' '}
                              · {agent.sector}
                            </p>
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-xs">
                          {act ? formatNumber(act.recommandations) : '–'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-xs">
                          {act ? formatNumber(act.rdvPoses) : '–'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-xs">
                          {act ? formatNumber(act.rdvVus) : '–'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-xs">
                          {act ? formatNumber(act.r2Vendus) : '–'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-xs">
                          {act ? formatNumber(act.r2Realises) : '–'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold text-[#0B162C]">
                          {act && act.chiffreAffaires > 0
                            ? formatEuro(act.chiffreAffaires)
                            : '–'}
                        </td>
                      </tr>
                    );
                  })}
                  {activeMandataires.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-sm text-slate-400">
                        Aucun mandataire actif pour le moment.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Missions & Goals Progress per Mandataire */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="mb-5">
              <h2 className="text-base font-semibold text-[#0B162C]">
                Avancement des missions et objectifs par mandataire
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Suivi consolidé des missions en cours, en retard et de la progression vers les objectifs
              </p>
            </div>

            {activeMandataires.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">
                Aucun mandataire actif enregistré.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {activeMandataires.map((agent) => {
                  const mSum = missionSummaryByAgent.get(agent.uid) || {
                    todo: 0,
                    inProgress: 0,
                    done: 0,
                    overdue: 0,
                  };
                  const agentGoals = goals.filter(
                    (g) => g.ownerUid === agent.uid && g.active
                  );
                  const agentActs = activitiesByAgent.get(agent.uid) || [];

                  return (
                    <div
                      key={agent.uid}
                      className="border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-[#0B162C] truncate">
                              {agent.fullName}
                            </h3>
                            <p className="text-xs text-slate-500 truncate">
                              <span className="font-medium text-[#9A7524]">
                                {getTeamLabel(agent.team, true)}
                              </span>{' '}
                              · {agent.sector}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onInspectAgent(agent.uid)}
                            title="Ouvrir le tableau de saisie"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-[#0B162C] hover:bg-slate-50 cursor-pointer shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Mission Counters */}
                        <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-4 gap-2 text-center">
                          <div>
                            <p className="text-sm font-mono tabular-nums font-semibold text-[#0B162C]">
                              {mSum.todo + mSum.inProgress}
                            </p>
                            <p className="text-[11px] text-slate-500">Actives</p>
                          </div>
                          <div>
                            <p className="text-sm font-mono tabular-nums font-semibold text-emerald-700">
                              {mSum.done}
                            </p>
                            <p className="text-[11px] text-slate-500">Faites</p>
                          </div>
                          <div>
                            <p
                              className={`text-sm font-mono tabular-nums font-semibold ${
                                mSum.overdue > 0 ? 'text-red-700' : 'text-slate-400'
                              }`}
                            >
                              {mSum.overdue}
                            </p>
                            <p className="text-[11px] text-slate-500">Retard</p>
                          </div>
                          <div>
                            <p className="text-sm font-mono tabular-nums font-semibold text-[#9A7524]">
                              {agentGoals.length}
                            </p>
                            <p className="text-[11px] text-slate-500">Objectifs</p>
                          </div>
                        </div>

                        {/* Agent Goals Mini Progress Bars */}
                        {agentGoals.length > 0 && (
                          <div className="mt-4 space-y-2.5">
                            {agentGoals.slice(0, 3).map((goal) => {
                              const kpiDef = KPI_DEFINITIONS.find(
                                (k) => k.key === goal.kpiKey
                              )!;
                              const prog = computeGoalProgress(
                                goal.kpiKey,
                                goal.periodType,
                                goal.targetValue,
                                agentActs,
                                todayIso
                              );
                              return (
                                <div key={goal.id} className="space-y-1">
                                  <div className="flex justify-between text-[11px]">
                                    <span className="text-slate-600 truncate">
                                      {kpiDef.shortLabel} · {periodFr(goal.periodType)}
                                    </span>
                                    <span className="font-mono tabular-nums font-semibold text-[#0B162C]">
                                      {prog.rawPercent}%
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        prog.rawPercent >= 100
                                          ? 'bg-emerald-600'
                                          : 'bg-[#C9A24D]'
                                      }`}
                                      style={{ width: `${prog.barPercent}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: MISSIONS MANAGEMENT */}
      {subTab === 'missions' && (
        <div className="space-y-6">
          {/* Create Mission Form (Single or Multiple Mandataires) */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-[#0B162C] mb-1">
              Créer et assigner une mission
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              Assignez une mission personnalisée à un ou plusieurs mandataires simultanément.
            </p>

            {/* Quick Suggestion Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 mb-4">
              <span className="text-xs text-slate-500 mr-1">Modèles :</span>
              {MISSION_TEMPLATES.map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => setMTitle(tpl)}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-[#FAF6EC] text-xs text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  {tpl}
                </button>
              ))}
            </div>

            <form onSubmit={handleCreateMissions} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label
                    htmlFor="mission-title"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Titre de la mission
                  </label>
                  <input
                    id="mission-title"
                    type="text"
                    required
                    maxLength={140}
                    value={mTitle}
                    onChange={(e) => setMTitle(e.target.value)}
                    placeholder="Ex. Poser 5 rendez-vous sur le secteur Prébendes"
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mission-due"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Date limite (facultative)
                  </label>
                  <input
                    id="mission-due"
                    type="date"
                    value={mDueDate}
                    onChange={(e) => setMDueDate(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="mission-desc"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Description et consignes
                </label>
                <textarea
                  id="mission-desc"
                  rows={2}
                  maxLength={1500}
                  value={mDesc}
                  onChange={(e) => setMDesc(e.target.value)}
                  placeholder="Précisez les attentes, le client concerné ou le contexte..."
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-medium text-slate-700">
                    Mandataires destinataires ({mSelectedUids.length} sélectionné(s))
                  </span>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {teamFilter === 'all' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setMSelectedUids(
                              activeMandataires
                                .filter((a) => normalizeTeam(a.team) === 'tours')
                                .map((a) => a.uid)
                            )
                          }
                          className="text-[#0B162C] hover:text-[#9A7524] font-medium cursor-pointer"
                        >
                          Tout Tours
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setMSelectedUids(
                              activeMandataires
                                .filter((a) => normalizeTeam(a.team) === 'rouen')
                                .map((a) => a.uid)
                            )
                          }
                          className="text-[#0B162C] hover:text-[#9A7524] font-medium cursor-pointer"
                        >
                          Tout Rouen
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setMSelectedUids(activeMandataires.map((a) => a.uid))
                      }
                      className="text-[#9A7524] hover:text-[#0B162C] font-medium cursor-pointer"
                    >
                      Tout sélectionner
                    </button>
                    <button
                      type="button"
                      onClick={() => setMSelectedUids([])}
                      className="text-slate-500 hover:text-[#0B162C] cursor-pointer"
                    >
                      Effacer
                    </button>
                  </div>
                </div>

                {activeMandataires.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Aucun mandataire actif disponible pour {getTeamFilterLabel(teamFilter)}.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {activeMandataires.map((agent) => {
                      const checked = mSelectedUids.includes(agent.uid);
                      return (
                        <label
                          key={agent.uid}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'bg-[#0B162C] text-white border-[#0B162C]'
                              : 'bg-slate-50 text-[#0B162C] border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMissionAgent(agent.uid)}
                            className="accent-[#C9A24D]"
                          />
                          <span className="truncate font-medium">
                            {agent.fullName}
                          </span>
                          <span
                            className={`ml-auto text-[10px] shrink-0 ${
                              checked ? 'text-[#E5C97B]' : 'text-slate-400'
                            }`}
                          >
                            {getTeamLabel(agent.team, true)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={mCreating || !mTitle.trim() || mSelectedUids.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 text-[#E5C97B]" />
                  <span>
                    {mCreating ? 'Création...' : 'Assigner la mission'}
                  </span>
                </button>
              </div>
            </form>
          </section>

          {/* Missions List & Filters */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <h3 className="text-base font-semibold text-[#0B162C]">
                Suivi des missions ({filteredMissions.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Filtrer par mandataire"
                  value={mFilterAgent}
                  onChange={(e) => setMFilterAgent(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0B162C]"
                >
                  <option value="ALL">Tous les mandataires</option>
                  {activeMandataires.map((a) => (
                    <option key={a.uid} value={a.uid}>
                      {a.fullName}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtrer par statut"
                  value={mFilterStatus}
                  onChange={(e) =>
                    setMFilterStatus(
                      e.target.value as 'ALL' | 'overdue' | MissionStatus
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0B162C]"
                >
                  <option value="ALL">Tous les statuts</option>
                  <option value="todo">À faire</option>
                  <option value="in_progress">En cours</option>
                  <option value="done">Terminées</option>
                  <option value="overdue">En retard</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {filteredMissions.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  Aucune mission ne correspond à ces critères.
                </div>
              ) : (
                filteredMissions.map((m) => {
                  const cls = classifyMission(m, todayIso);
                  const isEditing = editingMissionId === m.id;
                  return (
                    <div
                      key={m.id}
                      className={`p-5 ${cls.isOverdue ? 'bg-red-50/35' : ''}`}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <input
                              type="text"
                              value={editMissionTitle}
                              onChange={(e) => setEditMissionTitle(e.target.value)}
                              className="md:col-span-2 px-3 py-1.5 rounded-lg border border-slate-200 text-sm"
                            />
                            <input
                              type="date"
                              value={editMissionDue}
                              onChange={(e) => setEditMissionDue(e.target.value)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-mono"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={editMissionDesc}
                            onChange={(e) => setEditMissionDesc(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                          />
                          <div className="flex items-center justify-between gap-3">
                            <select
                              value={editMissionStatus}
                              onChange={(e) =>
                                setEditMissionStatus(e.target.value as MissionStatus)
                              }
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                            >
                              <option value="todo">À faire</option>
                              <option value="in_progress">En cours</option>
                              <option value="done">Terminée</option>
                            </select>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMissionId(null)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs cursor-pointer"
                              >
                                Annuler
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveMissionEdit(m)}
                                className="px-3 py-1.5 rounded-lg bg-[#0B162C] text-white text-xs cursor-pointer"
                              >
                                Enregistrer
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-[#0B162C]">
                                {m.assignedToName}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="text-[#9A7524] font-medium">
                                {getTeamLabel(
                                  userTeamByUid.get(m.assignedToUid) ?? m.team,
                                  true
                                )}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span
                                className={`font-semibold ${
                                  cls.isOverdue
                                    ? 'text-red-700'
                                    : m.status === 'done'
                                    ? 'text-emerald-700'
                                    : m.status === 'in_progress'
                                    ? 'text-[#9A7524]'
                                    : 'text-slate-600'
                                }`}
                              >
                                {cls.isOverdue && (
                                  <AlertTriangle className="w-3 h-3 inline mr-1" />
                                )}
                                {cls.isOverdue
                                  ? 'En retard'
                                  : m.status === 'done'
                                  ? 'Terminée'
                                  : m.status === 'in_progress'
                                  ? 'En cours'
                                  : 'À faire'}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="text-slate-500">
                                Créée le {formatFullDateFr(m.createdDate)}
                              </span>
                              {m.dueDate && (
                                <>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span className="text-slate-500">
                                    Échéance {formatFullDateFr(m.dueDate)}
                                  </span>
                                </>
                              )}
                              {m.completedAt && (
                                <>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span className="text-emerald-700">
                                    Réalisée le {formatFullDateFr(m.completedAt)}
                                  </span>
                                </>
                              )}
                            </div>

                            <p className="text-sm font-semibold text-[#0B162C]">
                              {m.title}
                            </p>
                            {m.description && (
                              <p className="text-xs text-slate-600">
                                {m.description}
                              </p>
                            )}
                            {m.completionComment && (
                              <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-1.5 mt-1.5">
                                Retour mandataire : {m.completionComment}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditMission(m)}
                              title="Modifier la mission"
                              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-[#0B162C] hover:bg-slate-50 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void adminDeleteMission(m.id)}
                              title="Supprimer la mission"
                              className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: GOALS MANAGEMENT */}
      {subTab === 'goals' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-[#0B162C] mb-1">
              Définir un objectif individuel
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              Les barres de progression se calculent automatiquement depuis le tableau de saisie quotidienne du mandataire.
            </p>

            <form
              onSubmit={handleCreateGoal}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
            >
              <select
                aria-label="Mandataire cible"
                value={gOwnerUid || activeMandataires[0]?.uid || ''}
                onChange={(e) => setGOwnerUid(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
              >
                {activeMandataires.map((a) => (
                  <option key={a.uid} value={a.uid}>
                    {a.fullName} · {getTeamLabel(a.team, true)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Indicateur de l'objectif"
                value={gKpiKey}
                onChange={(e) => setGKpiKey(e.target.value as KpiKey)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
              >
                {KPI_DEFINITIONS.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Périodicité"
                value={gPeriodType}
                onChange={(e) => setGPeriodType(e.target.value as GoalPeriodType)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
              >
                <option value="daily">Quotidien</option>
                <option value="weekly">Hebdomadaire</option>
                <option value="monthly">Mensuel</option>
              </select>

              <input
                type="number"
                required
                min={1}
                max={100000000}
                value={gTargetValue}
                onChange={(e) => setGTargetValue(e.target.value)}
                placeholder="Cible"
                className="px-3 py-2 rounded-lg border border-slate-200 font-mono text-sm text-[#0B162C]"
              />

              <button
                type="submit"
                disabled={gCreating || activeMandataires.length === 0}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 text-[#E5C97B]" />
                <span>{gCreating ? 'Ajout...' : 'Définir'}</span>
              </button>
            </form>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h3 className="text-base font-semibold text-[#0B162C]">
                Objectifs configurés ({filteredGoals.length})
              </h3>
              <select
                aria-label="Filtrer objectifs par mandataire"
                value={gFilterAgent}
                onChange={(e) => setGFilterAgent(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0B162C]"
              >
                <option value="ALL">Tous les mandataires</option>
                {activeMandataires.map((a) => (
                  <option key={a.uid} value={a.uid}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="divide-y divide-slate-100">
              {filteredGoals.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  Aucun objectif défini pour le moment.
                </div>
              ) : (
                filteredGoals.map((goal) => {
                  const kpiDef = KPI_DEFINITIONS.find((k) => k.key === goal.kpiKey)!;
                  const agentActs = activitiesByAgent.get(goal.ownerUid) || [];
                  const prog = computeGoalProgress(
                    goal.kpiKey,
                    goal.periodType,
                    goal.targetValue,
                    agentActs,
                    todayIso
                  );
                  const isEditing = editingGoalId === goal.id;

                  return (
                    <div
                      key={goal.id}
                      className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                    >
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[#0B162C]">
                            {goal.ownerName}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-slate-500">
                            {getTeamLabel(
                              userTeamByUid.get(goal.ownerUid) ?? goal.team,
                              true
                            )}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-[#9A7524] font-medium">
                            {kpiDef.label}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-slate-500">
                            {periodFr(goal.periodType)}
                          </span>
                        </div>

                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <select
                              value={editGoalPeriod}
                              onChange={(e) =>
                                setEditGoalPeriod(e.target.value as GoalPeriodType)
                              }
                              className="px-2.5 py-1.5 rounded border border-slate-200 text-xs"
                            >
                              <option value="daily">Quotidien</option>
                              <option value="weekly">Hebdomadaire</option>
                              <option value="monthly">Mensuel</option>
                            </select>
                            <input
                              type="number"
                              min={1}
                              max={100000000}
                              value={editGoalTarget}
                              onChange={(e) => setEditGoalTarget(e.target.value)}
                              className="w-32 px-2.5 py-1.5 rounded border border-slate-200 font-mono text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveGoalEdit(goal.id)}
                              className="px-3 py-1.5 rounded bg-[#0B162C] text-white text-xs cursor-pointer"
                            >
                              Valider
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGoalId(null)}
                              className="px-3 py-1.5 rounded border border-slate-200 text-xs cursor-pointer"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <div className="max-w-md space-y-1.5">
                            <div className="flex justify-between text-xs font-mono tabular-nums">
                              <span className="text-[#0B162C] font-semibold">
                                {kpiDef.unit === 'currency'
                                  ? `${formatEuro(prog.current)} / ${formatEuro(prog.target)}`
                                  : `${formatNumber(prog.current)} / ${formatNumber(prog.target)}`}
                              </span>
                              <span className="text-slate-600">
                                {prog.rawPercent}%
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  prog.rawPercent >= 100
                                    ? 'bg-emerald-600'
                                    : 'bg-[#C9A24D]'
                                }`}
                                style={{ width: `${prog.barPercent}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGoalId(goal.id);
                            setEditGoalTarget(String(goal.targetValue));
                            setEditGoalPeriod(goal.periodType);
                          }}
                          title="Modifier l'objectif"
                          className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-[#0B162C] hover:bg-slate-50 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void adminDeleteGoal(goal.id)}
                          title="Supprimer l'objectif"
                          className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: ACCOUNTS & VALIDATION MANAGEMENT */}
      {subTab === 'accounts' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-base font-semibold text-[#0B162C]">
              Comptes & Affectations ({getTeamFilterLabel(teamFilter)})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ajoutez des mandataires à Tours ou Rouen, affectez les inscriptions et déplacez un mandataire entre les équipes à tout moment.
            </p>
          </div>

          <form
            onSubmit={handleCreateAccount}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4"
          >
            <input
              type="text"
              required
              placeholder="Nom complet"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
            />
            <input
              type="email"
              required
              placeholder="E-mail professionnel"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
            />
            <select
              aria-label="Équipe"
              value={newTeam}
              onChange={(e) => {
                const t = e.target.value as TeamId;
                setNewTeam(t);
                if (t === 'rouen' && newSector === 'Tours Centre') {
                  setNewSector('Rouen Centre');
                } else if (t === 'tours' && newSector === 'Rouen Centre') {
                  setNewSector('Tours Centre');
                }
              }}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
            >
              <option value="tours">Équipe Tours</option>
              <option value="rouen">Équipe Rouen</option>
            </select>
            <input
              type="text"
              placeholder="Secteur"
              value={newSector}
              onChange={(e) => setNewSector(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
            />
            <select
              aria-label="Rôle"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C]"
            >
              <option value="mandataire">Mandataire</option>
              <option value="admin">Administrateur</option>
            </select>
            <button
              type="submit"
              disabled={creatingAccount}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-[#E5C97B]" />
              <span>{creatingAccount ? 'Ajout...' : 'Ajouter'}</span>
            </button>
          </form>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Nom complet</th>
                  <th className="px-4 py-3">E-mail</th>
                  <th className="px-4 py-3">Équipe</th>
                  <th className="px-4 py-3">Secteur</th>
                  <th className="px-4 py-3">Validation</th>
                  <th className="px-4 py-3">Rôle</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {scopedUsers.map((member) => {
                  const isSelf = member.uid === currentAdminUid;
                  const status = member.approvalStatus ?? 'approved';
                  const memberTeam = normalizeTeam(member.team);
                  const pendingChoice = pendingTeamMap[member.uid] ?? memberTeam;

                  return (
                    <tr key={member.uid} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-medium text-[#0B162C]">
                        <button
                          type="button"
                          onClick={() => onInspectAgent(member.uid)}
                          className="hover:text-[#9A7524] cursor-pointer text-left"
                        >
                          {member.fullName}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {member.email}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {member.role === 'admin' ? (
                          <span className="text-slate-500">Direction</span>
                        ) : status === 'pending' ? (
                          <select
                            aria-label={`Équipe pour ${member.fullName}`}
                            value={pendingChoice}
                            onChange={(e) =>
                              setPendingTeamMap((prev) => ({
                                ...prev,
                                [member.uid]: e.target.value as TeamId,
                              }))
                            }
                            className="px-2 py-1 rounded border border-[#C9A24D] bg-[#FAF6EC] text-xs font-medium text-[#0B162C]"
                          >
                            <option value="tours">Équipe Tours</option>
                            <option value="rouen">Équipe Rouen</option>
                          </select>
                        ) : (
                          <select
                            aria-label={`Équipe de ${member.fullName}`}
                            value={memberTeam}
                            disabled={movingUid === member.uid}
                            onChange={(e) =>
                              void handleMoveUserTeam(
                                member.uid,
                                e.target.value as TeamId
                              )
                            }
                            className="px-2 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-[#0B162C] disabled:opacity-50"
                          >
                            <option value="tours">Équipe Tours</option>
                            <option value="rouen">Équipe Rouen</option>
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {member.sector}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {status === 'pending' ? (
                          <span className="text-[#9A7524] font-semibold">
                            En attente
                          </span>
                        ) : status === 'rejected' ? (
                          <span className="text-red-700 font-semibold">Refusé</span>
                        ) : member.active ? (
                          <span className="text-emerald-700 font-medium">
                            Validé · Actif
                          </span>
                        ) : (
                          <span className="text-slate-400">Désactivé</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {isSelf ? (
                          <span className="font-medium text-[#0B162C]">
                            Administrateur
                          </span>
                        ) : (
                          <select
                            aria-label={`Rôle de ${member.fullName}`}
                            value={member.role}
                            onChange={(e) =>
                              void adminUpdateTeamMember(member.uid, {
                                role: e.target.value as UserRole,
                              })
                            }
                            className="px-2 py-1 rounded border border-slate-200 bg-white text-xs text-[#0B162C]"
                          >
                            <option value="mandataire">Mandataire</option>
                            <option value="admin">Administrateur</option>
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {!isSelf && status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void adminApproveUser(member.uid, pendingChoice)
                                }
                                title="Accepter l'inscription"
                                className="p-1.5 rounded-md border border-emerald-200 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void adminRejectUser(member.uid)}
                                title="Refuser l'inscription"
                                className="p-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {!isSelf && status === 'approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                void adminUpdateTeamMember(member.uid, {
                                  active: !member.active,
                                })
                              }
                              title={
                                member.active
                                  ? 'Désactiver le compte'
                                  : 'Réactiver le compte'
                              }
                              className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-[#0B162C] hover:bg-slate-100 cursor-pointer"
                            >
                              {member.active ? (
                                <UserX className="w-3.5 h-3.5" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          {!isSelf && member.isManaged && (
                            <button
                              type="button"
                              onClick={() =>
                                void adminDeleteTeamMember(member.uid)
                              }
                              title="Supprimer la fiche"
                              className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
