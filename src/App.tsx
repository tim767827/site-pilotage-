import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import { Menu } from 'lucide-react';
import { auth } from './lib/firebase.ts';
import {
  ensureUserProfile,
  RegistrationPayload,
  subscribeAdminActivitiesInRange,
  subscribeAllGoals,
  subscribeAllMissions,
  subscribeAllUsers,
  subscribeAnnouncements,
  subscribeMyActivities,
  subscribeMyGoals,
  subscribeMyMissions,
  subscribeMyNotifications,
  subscribeMyProfile,
} from './lib/activityService.ts';
import {
  Announcement,
  AppNotification,
  AppSection,
  DailyActivity,
  getTeamFilterLabel,
  getTeamLabel,
  Goal,
  Mission,
  normalizeTeam,
  PeriodMode,
  TeamFilter,
  TeamUser,
} from './types/activity.ts';
import {
  getMonthDays,
  getTodayIso,
  getWeekDays,
} from './lib/dateUtils.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import { PendingApprovalScreen } from './components/PendingApprovalScreen.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { NotificationBell } from './components/NotificationBell.tsx';
import { EditableSpreadsheet } from './components/EditableSpreadsheet.tsx';
import { AdminOverview } from './components/AdminOverview.tsx';
import { AdminMatrixTable } from './components/AdminMatrixTable.tsx';
import { TeamAndExports } from './components/TeamAndExports.tsx';
import { TeamManagementView } from './components/TeamManagementView.tsx';
import { AgentDashboard } from './components/AgentDashboard.tsx';
import { AgentMissionsView } from './components/AgentMissionsView.tsx';
import { AnnouncementsView } from './components/AnnouncementsView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { AgendaView } from './components/rdv/AgendaView.tsx';
import { R2TrackingView } from './components/rdv/R2TrackingView.tsx';
import { RdvDashboard } from './components/rdv/RdvDashboard.tsx';
import { ImportCenter } from './components/rdv/ImportCenter.tsx';

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<TeamUser | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const pendingRegistrationRef = useRef<RegistrationPayload | null>(null);

  const [activeSection, setActiveSection] = useState<AppSection>('agent_home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Personal or inspected mandataire activities
  const [inspectedAgentUid, setInspectedAgentUid] = useState<string | null>(null);
  const [agentActivitiesByDate, setAgentActivitiesByDate] = useState<
    Record<string, DailyActivity>
  >({});
  const [agentActivitiesLoading, setAgentActivitiesLoading] = useState(true);

  // Admin shared period state & team data
  const [adminTeamFilter, setAdminTeamFilter] = useState<TeamFilter>('all');
  const [adminPeriodMode, setAdminPeriodMode] = useState<PeriodMode>('week');
  const [adminWeekAnchor, setAdminWeekAnchor] = useState<string>(getTodayIso());
  const [adminMonthState, setAdminMonthState] = useState<{
    year: number;
    monthIndex: number;
  }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  });
  const [allUsers, setAllUsers] = useState<TeamUser[]>([]);
  const [adminActivities, setAdminActivities] = useState<DailyActivity[]>([]);
  const [trackingActivities, setTrackingActivities] = useState<DailyActivity[]>([]);

  // Workspace extensions: Missions, Goals, Announcements, Notifications
  const [missions, setMissions] = useState<Mission[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // 1. Auth Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }
      setProfileLoading(true);
      try {
        const regPayload = pendingRegistrationRef.current ?? undefined;
        pendingRegistrationRef.current = null;
        const ensured = await ensureUserProfile(user, regPayload);
        setProfile(ensured);
        setInspectedAgentUid(ensured.uid);
        setActiveSection(ensured.role === 'admin' ? 'overview' : 'agent_home');
      } finally {
        setProfileLoading(false);
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // 2. Keep current user profile synced
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid) return;
    const unsub = subscribeMyProfile(firebaseUser.uid, (updated) => {
      if (updated) setProfile(updated);
    });
    return unsub;
  }, [authReady, firebaseUser?.uid]);

  const isAdmin = profile?.role === 'admin';
  const isApproved =
    Boolean(isAdmin) ||
    (Boolean(profile) &&
      (profile?.approvalStatus ?? 'approved') === 'approved' &&
      Boolean(profile?.active));

  // 3. Subscribe to personal (or admin-inspected) mandataire activities
  const targetUid =
    isAdmin && inspectedAgentUid ? inspectedAgentUid : profile?.uid || null;

  useEffect(() => {
    if (!authReady || !isApproved || !profile || !targetUid) return;
    setAgentActivitiesLoading(true);
    const unsub = subscribeMyActivities(targetUid, (map) => {
      setAgentActivitiesByDate(map);
      setAgentActivitiesLoading(false);
    });
    return unsub;
  }, [authReady, isApproved, profile?.uid, targetUid]);

  // 4. Admin-only subscriptions (team directory + period activities + current month/week tracking)
  const adminRange = useMemo(() => {
    const days =
      adminPeriodMode === 'week'
        ? getWeekDays(adminWeekAnchor)
        : getMonthDays(adminMonthState.year, adminMonthState.monthIndex);
    return { start: days[0], end: days[days.length - 1] };
  }, [adminPeriodMode, adminWeekAnchor, adminMonthState]);

  const currentTrackingRange = useMemo(() => {
    const today = getTodayIso();
    const now = new Date();
    const week = getWeekDays(today);
    const month = getMonthDays(now.getFullYear(), now.getMonth());
    const start = week[0] < month[0] ? week[0] : month[0];
    const end =
      week[week.length - 1] > month[month.length - 1]
        ? week[week.length - 1]
        : month[month.length - 1];
    return { start, end };
  }, []);

  useEffect(() => {
    if (!authReady || !isAdmin) return;
    const unsubUsers = subscribeAllUsers(setAllUsers);
    return unsubUsers;
  }, [authReady, isAdmin]);

  useEffect(() => {
    if (!authReady || !isAdmin) return;
    const unsubActs = subscribeAdminActivitiesInRange(
      adminRange.start,
      adminRange.end,
      setAdminActivities
    );
    return unsubActs;
  }, [authReady, isAdmin, adminRange.start, adminRange.end]);

  useEffect(() => {
    if (!authReady || !isAdmin) return;
    const unsubTracking = subscribeAdminActivitiesInRange(
      currentTrackingRange.start,
      currentTrackingRange.end,
      setTrackingActivities
    );
    return unsubTracking;
  }, [authReady, isAdmin, currentTrackingRange.start, currentTrackingRange.end]);

  // 5. Missions, Goals, Announcements & Notifications (only when approved)
  useEffect(() => {
    if (!authReady || !isApproved || !profile) return;

    const unsubMissions = isAdmin
      ? subscribeAllMissions(setMissions)
      : subscribeMyMissions(profile.uid, setMissions);

    const unsubGoals = isAdmin
      ? subscribeAllGoals(setGoals)
      : subscribeMyGoals(profile.uid, setGoals);

    const unsubNews = subscribeAnnouncements(setAnnouncements);
    const unsubNotifs = subscribeMyNotifications(
      profile.uid,
      Boolean(isAdmin),
      setNotifications
    );

    return () => {
      unsubMissions();
      unsubGoals();
      unsubNews();
      unsubNotifs();
    };
  }, [authReady, isApproved, isAdmin, profile?.uid]);

  const activeAgentUid =
    (isAdmin ? allUsers.find((u) => u.uid === targetUid)?.uid : null) ||
    profile?.uid ||
    null;

  const spreadsheetAgentList = useMemo(() => {
    if (!isAdmin) return undefined;
    if (adminTeamFilter === 'all') return allUsers;
    return allUsers.filter(
      (u) => u.uid === activeAgentUid || normalizeTeam(u.team) === adminTeamFilter
    );
  }, [isAdmin, allUsers, adminTeamFilter, activeAgentUid]);

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[#0B162C] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#C9A24D] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-[#E5C97B] tracking-wide">
            Chargement de votre espace Valoire...
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <LoginScreen
        onPrepareRegistration={(payload) => {
          pendingRegistrationRef.current = payload;
        }}
      />
    );
  }

  if (!isApproved) {
    return (
      <PendingApprovalScreen
        profile={profile}
        onSignOut={() => void signOut(auth)}
      />
    );
  }

  const inspectedAgent =
    (isAdmin ? allUsers.find((u) => u.uid === targetUid) : null) || profile;

  const handleInspectAgent = (uid: string) => {
    setInspectedAgentUid(uid);
    setActiveSection('spreadsheet');
  };

  const pendingCount = isAdmin
    ? allUsers.filter((u) => u.approvalStatus === 'pending').length
    : 0;

  const sectionMeta: Record<AppSection, { title: string; subtitle: string }> = {
    overview: {
      title: 'Tableau de Bord Global',
      subtitle: `Direction · ${getTeamFilterLabel(adminTeamFilter)}`,
    },
    team_management: {
      title: "Gestion de l'équipe",
      subtitle: `Missions, objectifs individuels, suivi quotidien et affectations (${getTeamFilterLabel(adminTeamFilter)})`,
    },
    matrix: {
      title: 'Tableau Global Équipe',
      subtitle: `Comparaison multi-mandataires par date et indicateur (${getTeamFilterLabel(adminTeamFilter)})`,
    },
    spreadsheet: {
      title: isAdmin
        ? `Suivi Individuel · ${inspectedAgent.fullName}`
        : "Mon Tableau d'Activité",
      subtitle: isAdmin
        ? `${getTeamLabel(inspectedAgent.team)} · Saisie directe avec sauvegarde automatique`
        : `${getTeamLabel(profile.team)} · Grille interactive quotidienne avec sauvegarde automatique`,
    },
    announcements: {
      title: "Actualités de l'équipe",
      subtitle: isAdmin
        ? `Communications et annonces (${getTeamFilterLabel(adminTeamFilter)})`
        : `Communications et annonces · ${getTeamLabel(profile.team)}`,
    },
    team_exports: {
      title: 'Équipe & Exports Excel',
      subtitle: `Extraction historique multi-feuilles et gestion Tours & Rouen`,
    },
    agent_home: {
      title: 'Mon Espace Personnel',
      subtitle: `${getTeamLabel(profile.team)} · Missions, objectifs automatiques et accès saisie`,
    },
    agent_missions: {
      title: 'Mes Missions',
      subtitle: 'Suivi et validation de vos missions assignées',
    },
    rdv_agenda: {
      title: 'Agenda et suivi des rendez-vous',
      subtitle: isAdmin
        ? `Consultation et correction par mandataire (${getTeamFilterLabel(adminTeamFilter)})`
        : `${getTeamLabel(profile.team)} · Semaine du vendredi au jeudi · Objectif 20 RDV`,
    },
    r2_tracking: {
      title: 'Suivi des R2',
      subtitle: isAdmin
        ? `Dossiers R2, prévisionnel et signatures (${getTeamFilterLabel(adminTeamFilter)})`
        : 'Vos R2 à travailler, signatures et reports',
    },
    rdv_dashboard: {
      title: 'Pilotage des rendez-vous et des R2',
      subtitle: `Rendez-vous, objectifs, signatures et montants (${getTeamFilterLabel(adminTeamFilter)})`,
    },
    rdv_imports: {
      title: 'Imports Excel des rendez-vous',
      subtitle: 'Agenda hebdomadaire et R2 à travailler · aperçu avant validation',
    },
    profile: {
      title: 'Mon Profil',
      subtitle: 'Paramètres personnels, équipe et secteur géographique',
    },
  };

  const adminOnlySections: AppSection[] = [
    'overview',
    'team_management',
    'matrix',
    'team_exports',
    'rdv_dashboard',
    'rdv_imports',
  ];
  const agentOnlySections: AppSection[] = ['agent_home', 'agent_missions'];

  let safeSection = activeSection;
  if (!isAdmin && adminOnlySections.includes(safeSection)) {
    safeSection = 'agent_home';
  } else if (isAdmin && agentOnlySections.includes(safeSection)) {
    safeSection = 'overview';
  }

  const currentMeta = sectionMeta[safeSection];

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar
        profile={profile}
        activeSection={safeSection}
        onSelectSection={setActiveSection}
        onSignOut={() => void signOut(auth)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        pendingCount={pendingCount}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-[#0B162C] hover:bg-slate-50"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-semibold text-[#0B162C] truncate">
                {currentMeta.title}
              </h1>
              <p className="text-xs text-slate-500 truncate">
                {currentMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4 shrink-0">
            {isAdmin && (
              <div
                role="group"
                aria-label="Sélecteur d'équipe"
                className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200"
              >
                {(
                  [
                    { id: 'all', label: 'Tours + Rouen' },
                    { id: 'tours', label: 'Tours' },
                    { id: 'rouen', label: 'Rouen' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAdminTeamFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      adminTeamFilter === opt.id
                        ? 'bg-[#0B162C] text-[#E5C97B]'
                        : 'text-slate-600 hover:text-[#0B162C]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            <NotificationBell
              notifications={notifications}
              isAdmin={Boolean(isAdmin)}
              onNavigate={setActiveSection}
            />
            <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-[#0B162C]">{profile.fullName}</span>
              <span aria-hidden="true">·</span>
              <span>
                {isAdmin ? 'Administrateur' : getTeamLabel(profile.team, true)}
              </span>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          {safeSection === 'overview' && isAdmin && (
            <AdminOverview
              agents={allUsers}
              activities={adminActivities}
              teamFilter={adminTeamFilter}
              onChangeTeamFilter={setAdminTeamFilter}
              periodMode={adminPeriodMode}
              onChangePeriodMode={setAdminPeriodMode}
              weekAnchor={adminWeekAnchor}
              onChangeWeekAnchor={setAdminWeekAnchor}
              monthState={adminMonthState}
              onChangeMonthState={setAdminMonthState}
              onInspectAgent={handleInspectAgent}
            />
          )}

          {safeSection === 'team_management' && isAdmin && (
            <TeamManagementView
              currentAdminUid={profile.uid}
              teamFilter={adminTeamFilter}
              users={allUsers}
              missions={missions}
              goals={goals}
              trackingActivities={trackingActivities}
              onInspectAgent={handleInspectAgent}
            />
          )}

          {safeSection === 'matrix' && isAdmin && (
            <AdminMatrixTable
              agents={allUsers}
              activities={adminActivities}
              teamFilter={adminTeamFilter}
              periodMode={adminPeriodMode}
              onChangePeriodMode={setAdminPeriodMode}
              weekAnchor={adminWeekAnchor}
              onChangeWeekAnchor={setAdminWeekAnchor}
              monthState={adminMonthState}
              onChangeMonthState={setAdminMonthState}
              onInspectAgent={handleInspectAgent}
            />
          )}

          {safeSection === 'agent_home' && !isAdmin && (
            <AgentDashboard
              profile={profile}
              activitiesByDate={agentActivitiesByDate}
              missions={missions}
              goals={goals}
              announcements={announcements}
              onOpenSpreadsheet={() => setActiveSection('spreadsheet')}
              onOpenMissions={() => setActiveSection('agent_missions')}
              onOpenAnnouncements={() => setActiveSection('announcements')}
              onOpenAgenda={() => setActiveSection('rdv_agenda')}
            />
          )}

          {safeSection === 'agent_missions' && !isAdmin && (
            <AgentMissionsView missions={missions} />
          )}

          {safeSection === 'spreadsheet' && (
            <EditableSpreadsheet
              targetAgent={inspectedAgent}
              allAgents={spreadsheetAgentList}
              isAdmin={Boolean(isAdmin)}
              onSelectAgent={(uid) => setInspectedAgentUid(uid)}
              activitiesByDate={agentActivitiesByDate}
              loading={agentActivitiesLoading}
            />
          )}

          {safeSection === 'announcements' && (
            <AnnouncementsView
              isAdmin={Boolean(isAdmin)}
              currentUser={profile}
              allUsers={allUsers}
              announcements={announcements}
              adminTeamFilter={adminTeamFilter}
            />
          )}

          {safeSection === 'team_exports' && isAdmin && (
            <TeamAndExports
              currentAdminUid={profile.uid}
              agents={allUsers}
              teamFilter={adminTeamFilter}
              onInspectAgent={handleInspectAgent}
            />
          )}

          {safeSection === 'rdv_agenda' && (
            <AgendaView
              profile={profile}
              isAdmin={Boolean(isAdmin)}
              agents={allUsers}
              teamFilter={adminTeamFilter}
            />
          )}

          {safeSection === 'r2_tracking' && (
            <R2TrackingView
              profile={profile}
              isAdmin={Boolean(isAdmin)}
              agents={allUsers}
              teamFilter={adminTeamFilter}
            />
          )}

          {safeSection === 'rdv_dashboard' && isAdmin && (
            <RdvDashboard
              profile={profile}
              agents={allUsers}
              teamFilter={adminTeamFilter}
              onChangeTeamFilter={setAdminTeamFilter}
            />
          )}

          {safeSection === 'rdv_imports' && isAdmin && (
            <ImportCenter profile={profile} users={allUsers} />
          )}

          {safeSection === 'profile' && <ProfileView profile={profile} />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
