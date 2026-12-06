const FRENCH_DAYS_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const FRENCH_MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];
const FRENCH_MONTHS_SHORT = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

export function getTodayIso(): string {
  return formatIsoDate(new Date());
}

/**
 * Returns the 7 ISO dates (Monday -> Sunday) of the week containing anchorDate.
 */
export function getWeekDays(anchorIso: string): string[] {
  const date = parseIsoDate(anchorIso);
  const jsDay = date.getDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(date);
  monday.setDate(date.getDate() + diffToMonday);

  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push(formatIsoDate(d));
  }
  return days;
}

export function getMonthDays(year: number, monthIndex: number): string[] {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const days: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    days.push(formatIsoDate(new Date(year, monthIndex, day, 12, 0, 0)));
  }
  return days;
}

export function shiftWeek(anchorIso: string, deltaWeeks: number): string {
  const d = parseIsoDate(anchorIso);
  d.setDate(d.getDate() + deltaWeeks * 7);
  return formatIsoDate(d);
}

export function shiftMonth(
  year: number,
  monthIndex: number,
  deltaMonths: number
): { year: number; monthIndex: number } {
  const d = new Date(year, monthIndex + deltaMonths, 1, 12, 0, 0);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

export function getDayHeaderInfo(isoDate: string) {
  const d = parseIsoDate(isoDate);
  const todayIso = getTodayIso();
  const dayOfWeek = d.getDay();
  return {
    iso: isoDate,
    dayShort: FRENCH_DAYS_SHORT[dayOfWeek],
    dayNum: String(d.getDate()).padStart(2, '0'),
    monthShort: FRENCH_MONTHS_SHORT[d.getMonth()],
    isToday: isoDate === todayIso,
    isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
  };
}

export function formatWeekRangeLabel(days: string[]): string {
  if (days.length === 0) return '';
  const first = parseIsoDate(days[0]);
  const last = parseIsoDate(days[days.length - 1]);
  const fDay = String(first.getDate()).padStart(2, '0');
  const lDay = String(last.getDate()).padStart(2, '0');
  const fMonth = FRENCH_MONTHS_SHORT[first.getMonth()];
  const lMonth = FRENCH_MONTHS_SHORT[last.getMonth()];
  if (first.getMonth() === last.getMonth()) {
    return `${fDay} – ${lDay} ${lMonth} ${last.getFullYear()}`;
  }
  return `${fDay} ${fMonth} – ${lDay} ${lMonth} ${last.getFullYear()}`;
}

export function formatMonthLabel(year: number, monthIndex: number): string {
  return `${FRENCH_MONTHS[monthIndex]} ${year}`;
}

export function formatFullDateFr(isoDate: string): string {
  const d = parseIsoDate(isoDate);
  return `${String(d.getDate()).padStart(2, '0')} ${FRENCH_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatEuro(value: number): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 2,
  }).format(value || 0);
}

export function computeGoalProgress(
  kpiKey: 'recommandations' | 'rdvPoses' | 'rdvVus' | 'r2Vendus' | 'r2Realises' | 'chiffreAffaires',
  periodType: 'daily' | 'weekly' | 'monthly',
  targetValue: number,
  activities: Array<{
    date: string;
    monthKey: string;
    recommandations: number;
    rdvPoses: number;
    rdvVus: number;
    r2Vendus: number;
    r2Realises: number;
    chiffreAffaires: number;
  }>,
  referenceIsoDate: string = getTodayIso()
): { current: number; target: number; rawPercent: number; barPercent: number } {
  const weekSet = new Set(getWeekDays(referenceIsoDate));
  const monthKey = referenceIsoDate.slice(0, 7);

  let current = 0;
  for (const act of activities) {
    if (periodType === 'daily' && act.date === referenceIsoDate) {
      current += act[kpiKey] || 0;
    } else if (periodType === 'weekly' && weekSet.has(act.date)) {
      current += act[kpiKey] || 0;
    } else if (periodType === 'monthly' && act.monthKey === monthKey) {
      current += act[kpiKey] || 0;
    }
  }

  const safeTarget = Math.max(1, targetValue);
  const rawPercent = Math.round((current / safeTarget) * 100);
  const barPercent = Math.min(100, Math.max(0, rawPercent));
  return { current, target: targetValue, rawPercent, barPercent };
}

export function classifyMission(
  mission: { status: string; dueDate: string; createdDate: string },
  todayIso: string = getTodayIso()
) {
  const weekDays = getWeekDays(todayIso);
  const isDone = mission.status === 'done';
  const isOverdue = !isDone && mission.dueDate !== '' && mission.dueDate < todayIso;
  const isToday =
    !isDone &&
    (mission.dueDate === todayIso ||
      (mission.dueDate === '' && mission.createdDate === todayIso));
  const isThisWeek =
    !isDone &&
    (mission.dueDate !== ''
      ? weekDays.includes(mission.dueDate)
      : weekDays.includes(mission.createdDate));

  return { isOverdue, isToday, isThisWeek, isDone };
}
