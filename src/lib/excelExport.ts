import * as XLSX from 'xlsx';
import {
  DailyActivity,
  getTeamFilterLabel,
  getTeamLabel,
  KPI_DEFINITIONS,
  KpiKey,
  normalizeTeam,
  TeamFilter,
  TeamUser,
} from '../types/activity.ts';

function enumerateIsoDates(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const current = new Date(sy, sm - 1, sd, 12, 0, 0);
  const end = new Date(ey, em - 1, ed, 12, 0, 0);

  let guard = 0;
  while (current <= end && guard < 366) {
    const y = current.getFullYear();
    const m = String(current.getMonth() + 1).padStart(2, '0');
    const d = String(current.getDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
    current.setDate(current.getDate() + 1);
    guard++;
  }
  return result;
}

export function exportTeamExcelReport(params: {
  agents: TeamUser[];
  activities: DailyActivity[];
  startDate: string;
  endDate: string;
  selectedAgentUid?: string;
  teamFilter?: TeamFilter;
}) {
  const {
    agents,
    activities,
    startDate,
    endDate,
    selectedAgentUid,
    teamFilter = 'all',
  } = params;
  const wb = XLSX.utils.book_new();
  const isSingle = Boolean(selectedAgentUid && selectedAgentUid !== 'ALL');
  const scopedAgents =
    teamFilter === 'all'
      ? agents
      : agents.filter((a) => normalizeTeam(a.team) === teamFilter);
  const targetAgents = isSingle
    ? agents.filter((a) => a.uid === selectedAgentUid)
    : scopedAgents.filter(
        (a) => a.active || activities.some((act) => act.ownerUid === a.uid)
      );

  const activityMap = new Map<string, DailyActivity>();
  for (const act of activities) {
    activityMap.set(`${act.ownerUid}_${act.date}`, act);
  }

  const dates = enumerateIsoDates(startDate, endDate);

  // Sheet 1: Synthèse par mandataire
  const summaryRows: Array<Record<string, string | number>> = [];
  const grandTotals: Record<KpiKey, number> = {
    recommandations: 0,
    rdvPoses: 0,
    rdvVus: 0,
    r2Vendus: 0,
    r2Realises: 0,
    chiffreAffaires: 0,
  };

  for (const agent of targetAgents) {
    const agentTotals: Record<KpiKey, number> = {
      recommandations: 0,
      rdvPoses: 0,
      rdvVus: 0,
      r2Vendus: 0,
      r2Realises: 0,
      chiffreAffaires: 0,
    };

    for (const date of dates) {
      const rec = activityMap.get(`${agent.uid}_${date}`);
      if (rec) {
        for (const kpi of KPI_DEFINITIONS) {
          agentTotals[kpi.key] += rec[kpi.key] || 0;
        }
      }
    }

    for (const kpi of KPI_DEFINITIONS) {
      grandTotals[kpi.key] += agentTotals[kpi.key];
    }

    summaryRows.push({
      Mandataire: agent.fullName,
      Équipe: getTeamLabel(agent.team, true),
      Secteur: agent.sector,
      Email: agent.email,
      Recommandations: agentTotals.recommandations,
      'RDV posés': agentTotals.rdvPoses,
      'RDV vus': agentTotals.rdvVus,
      'R2 vendus': agentTotals.r2Vendus,
      'R2 réalisés': agentTotals.r2Realises,
      "Chiffre d'affaires (€)": agentTotals.chiffreAffaires,
    });
  }

  if (!isSingle && targetAgents.length > 0) {
    summaryRows.push({
      Mandataire: 'TOTAL ÉQUIPE',
      Équipe: getTeamFilterLabel(teamFilter),
      Secteur: 'Consolidé',
      Email: `${targetAgents.length} mandataire(s)`,
      Recommandations: grandTotals.recommandations,
      'RDV posés': grandTotals.rdvPoses,
      'RDV vus': grandTotals.rdvVus,
      'R2 vendus': grandTotals.r2Vendus,
      'R2 réalisés': grandTotals.r2Realises,
      "Chiffre d'affaires (€)": grandTotals.chiffreAffaires,
    });
  }

  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 24 },
    { wch: 16 },
    { wch: 24 },
    { wch: 28 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Synthèse');

  // If single agent, create an Excel-style horizontal grid matching their personal table
  if (isSingle && targetAgents.length === 1) {
    const agent = targetAgents[0];
    const gridRows: Array<Record<string, string | number>> = [];
    for (const kpi of KPI_DEFINITIONS) {
      const row: Record<string, string | number> = {
        Indicateur: kpi.label,
      };
      let total = 0;
      for (const date of dates) {
        const rec = activityMap.get(`${agent.uid}_${date}`);
        const val = rec ? rec[kpi.key] || 0 : 0;
        row[date] = val;
        total += val;
      }
      row['Total Période'] = total;
      gridRows.push(row);
    }
    const wsGrid = XLSX.utils.json_to_sheet(gridRows);
    wsGrid['!cols'] = [{ wch: 22 }, ...dates.map(() => ({ wch: 12 })), { wch: 15 }];
    XLSX.utils.book_append_sheet(wb, wsGrid, 'Tableau Quotidien');
  }

  // Sheet 2/3: Détail Quotidien brut (historique complet)
  const detailRows: Array<Record<string, string | number>> = [];
  for (const agent of targetAgents) {
    for (const date of dates) {
      const rec = activityMap.get(`${agent.uid}_${date}`);
      if (rec) {
        detailRows.push({
          Date: date,
          Mandataire: agent.fullName,
          Équipe: getTeamLabel(agent.team, true),
          Secteur: agent.sector,
          Recommandations: rec.recommandations || 0,
          'RDV posés': rec.rdvPoses || 0,
          'RDV vus': rec.rdvVus || 0,
          'R2 vendus': rec.r2Vendus || 0,
          'R2 réalisés': rec.r2Realises || 0,
          "Chiffre d'affaires (€)": rec.chiffreAffaires || 0,
        });
      }
    }
  }

  if (detailRows.length === 0) {
    detailRows.push({
      Date: startDate,
      Mandataire: 'Aucune saisie sur cette période',
      Équipe: getTeamFilterLabel(teamFilter),
      Secteur: '',
      Recommandations: 0,
      'RDV posés': 0,
      'RDV vus': 0,
      'R2 vendus': 0,
      'R2 réalisés': 0,
      "Chiffre d'affaires (€)": 0,
    });
  }

  const wsDetail = XLSX.utils.json_to_sheet(detailRows);
  wsDetail['!cols'] = [
    { wch: 13 },
    { wch: 24 },
    { wch: 14 },
    { wch: 24 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Historique Quotidien');

  const safeLabel =
    isSingle && targetAgents[0]
      ? targetAgents[0].fullName.replace(/[^a-zA-Z0-9_-]/g, '_')
      : teamFilter === 'tours'
      ? 'Equipe_Tours'
      : teamFilter === 'rouen'
      ? 'Equipe_Rouen'
      : 'Tours_et_Rouen';
  const filename = `Valoire_${safeLabel}_${startDate}_au_${endDate}.xlsx`;
  XLSX.writeFile(wb, filename);
}
