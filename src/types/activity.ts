export type UserRole = 'admin' | 'mandataire';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type TeamId = 'tours' | 'rouen';
export type TeamFilter = 'all' | TeamId;

export const TEAM_OPTIONS: Array<{ id: TeamId; label: string; shortLabel: string }> = [
  { id: 'tours', label: 'Équipe Tours', shortLabel: 'Tours' },
  { id: 'rouen', label: 'Équipe Rouen', shortLabel: 'Rouen' },
];

export function normalizeTeam(team?: string | null): TeamId {
  return team === 'rouen' ? 'rouen' : 'tours';
}

export function getTeamLabel(team?: string | null, short = false): string {
  const norm = normalizeTeam(team);
  if (short) return norm === 'rouen' ? 'Rouen' : 'Tours';
  return norm === 'rouen' ? 'Équipe Rouen' : 'Équipe Tours';
}

export function getTeamFilterLabel(filter: TeamFilter): string {
  if (filter === 'tours') return 'Équipe Tours';
  if (filter === 'rouen') return 'Équipe Rouen';
  return 'Tours + Rouen';
}

export type KpiKey =
  | 'recommandations'
  | 'rdvPoses'
  | 'rdvVus'
  | 'r2Vendus'
  | 'r2Realises'
  | 'chiffreAffaires';

export interface KpiDefinition {
  key: KpiKey;
  label: string;
  shortLabel: string;
  unit: 'count' | 'currency';
  max: number;
  step: number;
}

export const KPI_DEFINITIONS: KpiDefinition[] = [
  {
    key: 'recommandations',
    label: 'Recommandations',
    shortLabel: 'Recom.',
    unit: 'count',
    max: 10000,
    step: 1,
  },
  {
    key: 'rdvPoses',
    label: 'RDV posés',
    shortLabel: 'RDV posés',
    unit: 'count',
    max: 10000,
    step: 1,
  },
  {
    key: 'rdvVus',
    label: 'RDV vus',
    shortLabel: 'RDV vus',
    unit: 'count',
    max: 10000,
    step: 1,
  },
  {
    key: 'r2Vendus',
    label: 'R2 vendus',
    shortLabel: 'R2 vendus',
    unit: 'count',
    max: 10000,
    step: 1,
  },
  {
    key: 'r2Realises',
    label: 'R2 réalisés',
    shortLabel: 'R2 réalisés',
    unit: 'count',
    max: 10000,
    step: 1,
  },
  {
    key: 'chiffreAffaires',
    label: "Chiffre d'affaires",
    shortLabel: 'CA (€)',
    unit: 'currency',
    max: 100000000,
    step: 100,
  },
];

export interface TeamUser {
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  approvalStatus?: ApprovalStatus;
  team?: TeamId;
  sector: string;
  active: boolean;
  isManaged: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailyActivity {
  id: string;
  ownerUid: string;
  team?: TeamId;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  recommandations: number;
  rdvPoses: number;
  rdvVus: number;
  r2Vendus: number;
  r2Realises: number;
  chiffreAffaires: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MissionStatus = 'todo' | 'in_progress' | 'done';

export interface Mission {
  id: string;
  title: string;
  description: string;
  assignedToUid: string;
  assignedToName: string;
  team?: TeamId;
  createdByUid: string;
  status: MissionStatus;
  createdDate: string; // YYYY-MM-DD
  dueDate: string; // '' or YYYY-MM-DD
  completionComment: string;
  completedAt: string; // '' or YYYY-MM-DD
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type GoalPeriodType = 'daily' | 'weekly' | 'monthly';

export interface Goal {
  id: string;
  ownerUid: string;
  ownerName: string;
  team?: TeamId;
  kpiKey: KpiKey;
  periodType: GoalPeriodType;
  targetValue: number;
  active: boolean;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AnnouncementImportance = 'normal' | 'important';

export interface Announcement {
  id: string;
  title: string;
  message: string;
  importance: AnnouncementImportance;
  targetTeam?: TeamFilter;
  publishedDate: string; // YYYY-MM-DD
  authorUid: string;
  authorName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NotificationType =
  | 'mission_new'
  | 'mission_updated'
  | 'announcement'
  | 'goal_new'
  | 'account_pending'
  | 'account_status';

export interface AppNotification {
  id: string;
  recipientUid: string;
  recipientRole: UserRole;
  type: NotificationType;
  title: string;
  body: string;
  read: boolean;
  relatedId: string;
  createdAt?: unknown;
}

export type PeriodMode = 'week' | 'month';

export type AppSection =
  | 'overview'
  | 'team_management'
  | 'matrix'
  | 'spreadsheet'
  | 'announcements'
  | 'team_exports'
  | 'agent_home'
  | 'agent_missions'
  | 'rdv_agenda'
  | 'r2_tracking'
  | 'rdv_dashboard'
  | 'rdv_imports'
  | 'profile';
