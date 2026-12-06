import { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isBootstrappedAdminEmail,
  OperationType,
} from './firebase.ts';
import {
  Announcement,
  AnnouncementImportance,
  AppNotification,
  DailyActivity,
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
import { formatIsoDate, getTodayIso, parseIsoDate } from './dateUtils.ts';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now().toString(36)}_${rand}`);
}

export interface RegistrationPayload {
  fullName?: string;
  sector?: string;
  requestedTeam?: TeamId;
}

export async function ensureUserProfile(
  firebaseUser: FirebaseUser,
  registration?: RegistrationPayload
): Promise<TeamUser> {
  const userPath = `users/${firebaseUser.uid}`;
  try {
    const userRef = doc(db, 'users', firebaseUser.uid);
    const snap = await getDoc(userRef);
    const isBootstrapAdmin = isBootstrappedAdminEmail(firebaseUser.email);

    if (isBootstrapAdmin) {
      const adminRef = doc(db, 'admins', firebaseUser.uid);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: firebaseUser.uid,
          email: firebaseUser.email || 'timeo.corbard@gmail.com',
          createdAt: serverTimestamp(),
        });
      }
    }

    if (snap.exists()) {
      const data = snap.data() as TeamUser;
      const normalizedTeam = normalizeTeam(data.team);
      if (isBootstrapAdmin && (data.role !== 'admin' || data.approvalStatus !== 'approved')) {
        await updateDoc(userRef, {
          role: 'admin',
          approvalStatus: 'approved',
          active: true,
          updatedAt: serverTimestamp(),
        });
        return {
          ...data,
          team: normalizedTeam,
          role: 'admin',
          approvalStatus: 'approved',
          active: true,
        };
      }
      return {
        ...data,
        team: normalizedTeam,
        approvalStatus: data.approvalStatus ?? 'approved',
      };
    }

    const email = firebaseUser.email || `${firebaseUser.uid}@tours-immo.fr`;
    const fallbackName = email.split('@')[0].replace(/[._]/g, ' ');
    const chosenName = (
      registration?.fullName?.trim() ||
      firebaseUser.displayName ||
      fallbackName
    ).slice(0, 100);
    const chosenTeam: TeamId = isBootstrapAdmin
      ? 'tours'
      : normalizeTeam(registration?.requestedTeam);
    const defaultSector = chosenTeam === 'rouen' ? 'Rouen Centre' : 'Tours Centre';
    const chosenSector = (
      registration?.sector?.trim() ||
      (isBootstrapAdmin ? 'Direction · Tours & Rouen' : defaultSector)
    ).slice(0, 80);

    const role: UserRole = isBootstrapAdmin ? 'admin' : 'mandataire';
    const approvalStatus = isBootstrapAdmin ? 'approved' : 'pending';
    const active = isBootstrapAdmin;

    const newUser: Omit<TeamUser, 'createdAt' | 'updatedAt'> & {
      createdAt: ReturnType<typeof serverTimestamp>;
      updatedAt: ReturnType<typeof serverTimestamp>;
    } = {
      uid: firebaseUser.uid,
      email,
      fullName: chosenName,
      role,
      approvalStatus,
      team: chosenTeam,
      sector: chosenSector,
      active,
      isManaged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, newUser);

    if (!isBootstrapAdmin) {
      const notifId = `account_pending_${firebaseUser.uid}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientUid: 'ADMIN_BROADCAST',
        recipientRole: 'admin',
        type: 'account_pending',
        title: 'Nouvelle demande de validation',
        body: `${chosenName} (${chosenSector}) souhaite rejoindre l'${getTeamLabel(chosenTeam)}.`,
        read: false,
        relatedId: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
    }

    return newUser as TeamUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeMyProfile(
  uid: string,
  onData: (profile: TeamUser | null) => void
): () => void {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as TeamUser;
      onData({
        ...data,
        team: normalizeTeam(data.team),
        approvalStatus: data.approvalStatus ?? 'approved',
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeAllUsers(
  onData: (users: TeamUser[]) => void
): () => void {
  const path = 'users';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => {
        const data = d.data() as TeamUser;
        return {
          ...data,
          team: normalizeTeam(data.team),
          approvalStatus: data.approvalStatus ?? 'approved',
        };
      });
      list.sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr'));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeMyActivities(
  uid: string,
  onData: (byDate: Record<string, DailyActivity>) => void
): () => void {
  const path = 'daily_activities';
  const q = query(
    collection(db, path),
    where('ownerUid', '==', uid),
    limit(400)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, DailyActivity> = {};
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data() as Omit<DailyActivity, 'id'>;
        map[data.date] = {
          ...data,
          team: normalizeTeam(data.team),
          id: docSnap.id,
        };
      }
      onData(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminActivitiesInRange(
  startDate: string,
  endDate: string,
  onData: (records: DailyActivity[]) => void
): () => void {
  const path = 'daily_activities';
  const q = query(
    collection(db, path),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    limit(2500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const records = snapshot.docs.map((d) => {
        const data = d.data() as Omit<DailyActivity, 'id'>;
        return {
          ...data,
          team: normalizeTeam(data.team),
          id: d.id,
        };
      });
      onData(records);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function fetchActivitiesForExport(
  startDate: string,
  endDate: string,
  agentUid?: string
): Promise<DailyActivity[]> {
  const path = 'daily_activities';
  try {
    const q = query(
      collection(db, path),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
      limit(5000)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => {
      const data = d.data() as Omit<DailyActivity, 'id'>;
      return {
        ...data,
        team: normalizeTeam(data.team),
        id: d.id,
      };
    });
    if (agentUid && agentUid !== 'ALL') {
      return rows.filter((r) => r.ownerUid === agentUid);
    }
    return rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertDailyCell(
  ownerUid: string,
  date: string,
  kpiKey: KpiKey,
  rawValue: number,
  existingRecord?: DailyActivity,
  team?: TeamId
): Promise<void> {
  const kpiDef = KPI_DEFINITIONS.find((k) => k.key === kpiKey);
  const maxAllowed = kpiDef ? kpiDef.max : 100000000;
  const clamped = Math.max(0, Math.min(maxAllowed, Number.isFinite(rawValue) ? rawValue : 0));
  const safeVal =
    kpiKey === 'chiffreAffaires'
      ? Math.round(clamped * 100) / 100
      : Math.round(clamped);

  if (existingRecord && existingRecord[kpiKey] === safeVal) {
    return;
  }
  if (!existingRecord && safeVal === 0) {
    return;
  }

  const docId = `${ownerUid}_${date}`;
  const path = `daily_activities/${docId}`;
  const docRef = doc(db, 'daily_activities', docId);

  try {
    if (existingRecord) {
      await updateDoc(docRef, {
        [kpiKey]: safeVal,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerUid,
        team: normalizeTeam(team),
        date,
        monthKey: date.slice(0, 7),
        recommandations: kpiKey === 'recommandations' ? safeVal : 0,
        rdvPoses: kpiKey === 'rdvPoses' ? safeVal : 0,
        rdvVus: kpiKey === 'rdvVus' ? safeVal : 0,
        r2Vendus: kpiKey === 'r2Vendus' ? safeVal : 0,
        r2Realises: kpiKey === 'r2Realises' ? safeVal : 0,
        chiffreAffaires: kpiKey === 'chiffreAffaires' ? safeVal : 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMyProfileFields(
  uid: string,
  fullName: string,
  sector: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      fullName: fullName.trim().slice(0, 100),
      sector: sector.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminCreateManagedMandataire(input: {
  fullName: string;
  email: string;
  sector: string;
  role: UserRole;
  team?: TeamId;
}): Promise<string> {
  const slug = sanitizeId(
    `mandataire_${input.fullName.toLowerCase().replace(/\s+/g, '_')}_${Date.now().toString(36)}`
  );
  const path = `users/${slug}`;
  const chosenTeam = normalizeTeam(input.team);
  try {
    await setDoc(doc(db, 'users', slug), {
      uid: slug,
      email: input.email.trim().toLowerCase().slice(0, 150),
      fullName: input.fullName.trim().slice(0, 100),
      role: input.role,
      approvalStatus: 'approved',
      team: chosenTeam,
      sector: input.sector.trim().slice(0, 80),
      active: true,
      isManaged: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return slug;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminUpdateTeamMember(
  uid: string,
  patch: Partial<
    Pick<TeamUser, 'fullName' | 'email' | 'sector' | 'role' | 'team' | 'active' | 'approvalStatus'>
  >
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminApproveUser(
  uid: string,
  assignedTeam: TeamId
): Promise<void> {
  const path = `users/${uid}`;
  const cleanTeam = normalizeTeam(assignedTeam);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      approvalStatus: 'approved',
      team: cleanTeam,
      active: true,
      updatedAt: serverTimestamp(),
    });
    const notifId = makeId('notif');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid: uid,
      recipientRole: 'mandataire',
      type: 'account_status',
      title: 'Compte validé',
      body: `Votre compte mandataire a été approuvé et rattaché à l'${getTeamLabel(cleanTeam)}. Bienvenue dans votre espace Valoire Pilotage.`,
      read: false,
      relatedId: uid,
      createdAt: serverTimestamp(),
    });
    const reqNotifRef = doc(db, 'notifications', `account_pending_${uid}`);
    const reqSnap = await getDoc(reqNotifRef);
    if (reqSnap.exists()) {
      batch.update(reqNotifRef, { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminChangeUserTeam(
  uid: string,
  newTeam: TeamId
): Promise<void> {
  const path = `users/${uid}`;
  const cleanTeam = normalizeTeam(newTeam);
  try {
    // 1. Fetch user's existing missions, goals, and daily activities to keep team consistent across all collections
    const [missionsSnap, goalsSnap, activitiesSnap] = await Promise.all([
      getDocs(query(collection(db, 'missions'), where('assignedToUid', '==', uid), limit(500))),
      getDocs(query(collection(db, 'goals'), where('ownerUid', '==', uid), limit(300))),
      getDocs(query(collection(db, 'daily_activities'), where('ownerUid', '==', uid), limit(1000))),
    ]);

    const refsToUpdate = [
      doc(db, 'users', uid),
      ...missionsSnap.docs.map((d) => d.ref),
      ...goalsSnap.docs.map((d) => d.ref),
      ...activitiesSnap.docs.map((d) => d.ref),
    ];

    const chunkSize = 400;
    for (let i = 0; i < refsToUpdate.length; i += chunkSize) {
      const chunk = refsToUpdate.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.update(ref, {
          team: cleanTeam,
          updatedAt: serverTimestamp(),
        });
      }
      if (i === 0) {
        const notifId = makeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          recipientUid: uid,
          recipientRole: 'mandataire',
          type: 'account_status',
          title: 'Changement d’équipe',
          body: `Votre rattachement a été mis à jour vers l'${getTeamLabel(cleanTeam)}.`,
          read: false,
          relatedId: uid,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminRejectUser(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      approvalStatus: 'rejected',
      active: false,
      updatedAt: serverTimestamp(),
    });
    const reqNotifRef = doc(db, 'notifications', `account_pending_${uid}`);
    const reqSnap = await getDoc(reqNotifRef);
    if (reqSnap.exists()) {
      batch.update(reqNotifRef, { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteTeamMember(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// MISSIONS
// ============================================================================

export function subscribeMyMissions(
  uid: string,
  onData: (missions: Mission[]) => void
): () => void {
  const path = 'missions';
  const q = query(
    collection(db, path),
    where('assignedToUid', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() as Mission;
        return { ...data, team: normalizeTeam(data.team) };
      });
      list.sort((a, b) => (b.createdDate > a.createdDate ? 1 : -1));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAllMissions(
  onData: (missions: Mission[]) => void
): () => void {
  const path = 'missions';
  const q = query(collection(db, path), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() as Mission;
        return { ...data, team: normalizeTeam(data.team) };
      });
      list.sort((a, b) => (b.createdDate > a.createdDate ? 1 : -1));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function adminCreateMissionsForAgents(input: {
  title: string;
  description: string;
  dueDate: string;
  targetAgents: Array<{ uid: string; fullName: string; team?: TeamId }>;
  adminUid: string;
}): Promise<void> {
  const path = 'missions';
  try {
    const batch = writeBatch(db);
    const today = getTodayIso();
    const cleanTitle = input.title.trim().slice(0, 140);
    const cleanDesc = input.description.trim().slice(0, 1500);
    const cleanDue = input.dueDate.trim();

    for (const agent of input.targetAgents) {
      const missionId = makeId('mission');
      batch.set(doc(db, 'missions', missionId), {
        id: missionId,
        title: cleanTitle,
        description: cleanDesc,
        assignedToUid: agent.uid,
        assignedToName: agent.fullName.slice(0, 100),
        team: normalizeTeam(agent.team),
        createdByUid: input.adminUid,
        status: 'todo' as MissionStatus,
        createdDate: today,
        dueDate: cleanDue,
        completionComment: '',
        completedAt: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const notifId = makeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientUid: agent.uid,
        recipientRole: 'mandataire',
        type: 'mission_new',
        title: 'Nouvelle mission assignée',
        body: cleanDue
          ? `${cleanTitle} (échéance : ${cleanDue})`
          : cleanTitle,
        read: false,
        relatedId: missionId,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminUpdateMission(
  mission: Mission,
  patch: Partial<Pick<Mission, 'title' | 'description' | 'dueDate' | 'status' | 'assignedToUid' | 'assignedToName'>>
): Promise<void> {
  const path = `missions/${mission.id}`;
  try {
    const batch = writeBatch(db);
    const nextStatus = patch.status ?? mission.status;
    const nextCompletedAt =
      nextStatus === 'done'
        ? mission.completedAt || getTodayIso()
        : '';

    batch.update(doc(db, 'missions', mission.id), {
      ...patch,
      completedAt: nextCompletedAt,
      updatedAt: serverTimestamp(),
    });

    const targetUid = patch.assignedToUid ?? mission.assignedToUid;
    const notifId = makeId('notif');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid: targetUid,
      recipientRole: 'mandataire',
      type: 'mission_updated',
      title: 'Mission mise à jour',
      body: (patch.title ?? mission.title).slice(0, 160),
      read: false,
      relatedId: mission.id,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteMission(missionId: string): Promise<void> {
  const path = `missions/${missionId}`;
  try {
    await deleteDoc(doc(db, 'missions', missionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function agentUpdateMissionStatus(
  missionId: string,
  status: MissionStatus,
  completionComment: string
): Promise<void> {
  const path = `missions/${missionId}`;
  try {
    await updateDoc(doc(db, 'missions', missionId), {
      status,
      completionComment: completionComment.trim().slice(0, 800),
      completedAt: status === 'done' ? getTodayIso() : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// GOALS (OBJECTIFS)
// ============================================================================

export function subscribeMyGoals(
  uid: string,
  onData: (goals: Goal[]) => void
): () => void {
  const path = 'goals';
  const q = query(
    collection(db, path),
    where('ownerUid', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data() as Goal;
          return { ...data, team: normalizeTeam(data.team) };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAllGoals(onData: (goals: Goal[]) => void): () => void {
  const path = 'goals';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data() as Goal;
          return { ...data, team: normalizeTeam(data.team) };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function adminCreateGoal(input: {
  ownerUid: string;
  ownerName: string;
  team?: TeamId;
  kpiKey: KpiKey;
  periodType: GoalPeriodType;
  targetValue: number;
  adminUid: string;
}): Promise<void> {
  const goalId = makeId('goal');
  const path = `goals/${goalId}`;
  try {
    const batch = writeBatch(db);
    const safeTarget = Math.max(1, Math.min(100000000, input.targetValue));

    batch.set(doc(db, 'goals', goalId), {
      id: goalId,
      ownerUid: input.ownerUid,
      ownerName: input.ownerName.slice(0, 100),
      team: normalizeTeam(input.team),
      kpiKey: input.kpiKey,
      periodType: input.periodType,
      targetValue: safeTarget,
      active: true,
      createdByUid: input.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const kpiLabel = KPI_DEFINITIONS.find((k) => k.key === input.kpiKey)?.label || input.kpiKey;
    const periodLabel =
      input.periodType === 'daily'
        ? 'quotidien'
        : input.periodType === 'weekly'
        ? 'hebdomadaire'
        : 'mensuel';

    const notifId = makeId('notif');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid: input.ownerUid,
      recipientRole: 'mandataire',
      type: 'goal_new',
      title: 'Nouvel objectif défini',
      body: `Objectif ${periodLabel} : ${safeTarget} (${kpiLabel})`,
      read: false,
      relatedId: goalId,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminUpdateGoal(
  goalId: string,
  patch: Partial<Pick<Goal, 'kpiKey' | 'periodType' | 'targetValue' | 'active'>>
): Promise<void> {
  const path = `goals/${goalId}`;
  try {
    await updateDoc(doc(db, 'goals', goalId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteGoal(goalId: string): Promise<void> {
  const path = `goals/${goalId}`;
  try {
    await deleteDoc(doc(db, 'goals', goalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// ANNOUNCEMENTS (ACTUALITÉS)
// ============================================================================

export function subscribeAnnouncements(
  onData: (announcements: Announcement[]) => void
): () => void {
  const path = 'announcements';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() as Announcement;
        return {
          ...data,
          targetTeam: data.targetTeam ?? ('all' as TeamFilter),
        };
      });
      list.sort((a, b) => {
        if (a.publishedDate !== b.publishedDate) {
          return b.publishedDate > a.publishedDate ? 1 : -1;
        }
        return b.id > a.id ? 1 : -1;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function adminCreateAnnouncement(input: {
  title: string;
  message: string;
  importance: AnnouncementImportance;
  targetTeam: TeamFilter;
  authorUid: string;
  authorName: string;
  mandataires: TeamUser[];
}): Promise<void> {
  const annId = makeId('news');
  const path = `announcements/${annId}`;
  try {
    const batch = writeBatch(db);
    const cleanTitle = input.title.trim().slice(0, 160);
    const cleanMessage = input.message.trim().slice(0, 3000);
    const targetTeam: TeamFilter = input.targetTeam ?? 'all';

    batch.set(doc(db, 'announcements', annId), {
      id: annId,
      title: cleanTitle,
      message: cleanMessage,
      importance: input.importance,
      targetTeam,
      publishedDate: getTodayIso(),
      authorUid: input.authorUid,
      authorName: input.authorName.slice(0, 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const approvedMandataires = input.mandataires.filter(
      (u) =>
        u.role === 'mandataire' &&
        u.active &&
        (u.approvalStatus ?? 'approved') === 'approved' &&
        (targetTeam === 'all' || normalizeTeam(u.team) === targetTeam)
    );

    for (const agent of approvedMandataires) {
      const notifId = makeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientUid: agent.uid,
        recipientRole: 'mandataire',
        type: 'announcement',
        title:
          input.importance === 'important'
            ? `Annonce importante : ${cleanTitle}`
            : `Actualité équipe : ${cleanTitle}`,
        body: cleanMessage.slice(0, 220),
        read: false,
        relatedId: annId,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminDeleteAnnouncement(announcementId: string): Promise<void> {
  const path = `announcements/${announcementId}`;
  try {
    await deleteDoc(doc(db, 'announcements', announcementId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// NOTIFICATIONS
// ============================================================================

export function subscribeMyNotifications(
  uid: string,
  isAdmin: boolean,
  onData: (items: AppNotification[]) => void
): () => void {
  const path = 'notifications';
  const q = isAdmin
    ? query(
        collection(db, path),
        where('recipientUid', 'in', ['ADMIN_BROADCAST', uid]),
        limit(80)
      )
    : query(collection(db, path), where('recipientUid', '==', uid), limit(80));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as AppNotification);
      list.sort((a, b) => {
        if (a.read !== b.read) return a.read ? 1 : -1;
        return b.id > a.id ? 1 : -1;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(
  items: AppNotification[]
): Promise<void> {
  const unread = items.filter((n) => !n.read);
  if (unread.length === 0) return;
  const path = 'notifications';
  try {
    const batch = writeBatch(db);
    for (const item of unread.slice(0, 400)) {
      batch.update(doc(db, 'notifications', item.id), { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// EXISTING OPTIONAL DEMO SEEDER FOR TOURS SPREADSHEET TESTING
// ============================================================================

const TOURS_DEMO_AGENTS: Array<{
  uid: string;
  fullName: string;
  email: string;
  sector: string;
  baseScale: number;
}> = [
  { uid: 'demo_tours_01', fullName: 'Camille Moreau', email: 'c.moreau@valoire-tours.fr', sector: 'Tours Centre · Prébendes', baseScale: 1.2 },
  { uid: 'demo_tours_02', fullName: 'Antoine Lefèvre', email: 'a.lefevre@valoire-tours.fr', sector: 'Saint-Cyr-sur-Loire', baseScale: 1.0 },
  { uid: 'demo_tours_03', fullName: 'Sophie Delacroix', email: 's.delacroix@valoire-tours.fr', sector: 'Tours Nord · Sainte-Radegonde', baseScale: 1.35 },
  { uid: 'demo_tours_04', fullName: 'Julien Mercier', email: 'j.mercier@valoire-tours.fr', sector: 'Joué-lès-Tours', baseScale: 0.9 },
  { uid: 'demo_tours_05', fullName: 'Claire Beaulieu', email: 'c.beaulieu@valoire-tours.fr', sector: 'Fondettes', baseScale: 1.15 },
  { uid: 'demo_tours_06', fullName: 'Nicolas Girard', email: 'n.girard@valoire-tours.fr', sector: 'Saint-Avertin', baseScale: 0.85 },
  { uid: 'demo_tours_07', fullName: 'Élodie Fontaine', email: 'e.fontaine@valoire-tours.fr', sector: 'Chambray-lès-Tours', baseScale: 1.1 },
  { uid: 'demo_tours_08', fullName: 'Thomas Chevalier', email: 't.chevalier@valoire-tours.fr', sector: 'Tours Velpeau', baseScale: 0.95 },
  { uid: 'demo_tours_09', fullName: 'Margaux Garnier', email: 'm.garnier@valoire-tours.fr', sector: 'Tours Paul-Bert', baseScale: 1.25 },
  { uid: 'demo_tours_10', fullName: 'Baptiste Laurent', email: 'b.laurent@valoire-tours.fr', sector: 'La Riche', baseScale: 0.8 },
  { uid: 'demo_tours_11', fullName: 'Pauline Marchand', email: 'p.marchand@valoire-tours.fr', sector: 'Tours Grammont', baseScale: 1.05 },
  { uid: 'demo_tours_12', fullName: 'Maxime Rousseau', email: 'm.rousseau@valoire-tours.fr', sector: 'Montlouis-sur-Loire', baseScale: 0.95 },
];

export async function seedToursDemoTeam(anchorIsoDate: string): Promise<number> {
  const path = 'users / daily_activities (batch)';
  try {
    const batch = writeBatch(db);
    let ops = 0;

    for (const agent of TOURS_DEMO_AGENTS) {
      batch.set(doc(db, 'users', agent.uid), {
        uid: agent.uid,
        email: agent.email,
        fullName: agent.fullName,
        role: 'mandataire',
        approvalStatus: 'approved',
        sector: agent.sector,
        active: true,
        isManaged: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      ops++;
    }

    const anchor = parseIsoDate(anchorIsoDate);
    const sampleDates: string[] = [];
    for (let offset = 12; offset >= 0; offset--) {
      const d = new Date(anchor);
      d.setDate(anchor.getDate() - offset);
      const day = d.getDay();
      if (day !== 0) {
        sampleDates.push(formatIsoDate(d));
      }
      if (sampleDates.length >= 10) break;
    }

    TOURS_DEMO_AGENTS.forEach((agent, agentIdx) => {
      sampleDates.forEach((isoDate, dayIdx) => {
        const seed = (agentIdx + 1) * 7 + (dayIdx + 1) * 13;
        const recs = Math.round(((seed % 4) + 1) * agent.baseScale);
        const rdvPoses = Math.round(((seed % 5) + 1) * agent.baseScale);
        const rdvVus = Math.max(0, rdvPoses - (seed % 2));
        const r2Vendus =
          (seed % 3 === 0 ? 1 : 0) +
          (agentIdx % 4 === 0 && dayIdx % 3 === 0 ? 1 : 0);
        const r2Realises = Math.max(0, r2Vendus - (dayIdx % 4 === 0 ? 1 : 0));
        const ca =
          r2Vendus > 0
            ? Math.round(((4500 + (seed % 6) * 1200) * agent.baseScale) / 100) * 100
            : dayIdx % 5 === 0
            ? 3200
            : 0;

        const docId = `${agent.uid}_${isoDate}`;
        batch.set(doc(db, 'daily_activities', docId), {
          ownerUid: agent.uid,
          date: isoDate,
          monthKey: isoDate.slice(0, 7),
          recommandations: recs,
          rdvPoses,
          rdvVus,
          r2Vendus,
          r2Realises,
          chiffreAffaires: ca,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        ops++;
      });
    });

    await batch.commit();
    return ops;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
