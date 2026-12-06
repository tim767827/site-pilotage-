import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  getTeamFilterLabel,
  getTeamLabel,
  normalizeTeam,
  TeamFilter,
  TeamId,
  TeamUser,
  UserRole,
} from '../types/activity.ts';
import {
  formatIsoDate,
  getMonthDays,
  getTodayIso,
  getWeekDays,
  shiftMonth,
} from '../lib/dateUtils.ts';
import {
  adminChangeUserTeam,
  adminCreateManagedMandataire,
  adminDeleteTeamMember,
  adminUpdateTeamMember,
  fetchActivitiesForExport,
  seedToursDemoTeam,
} from '../lib/activityService.ts';
import { exportTeamExcelReport } from '../lib/excelExport.ts';

interface TeamAndExportsProps {
  currentAdminUid: string;
  agents: TeamUser[];
  teamFilter: TeamFilter;
  onInspectAgent: (uid: string) => void;
}

export function TeamAndExports({
  currentAdminUid,
  agents,
  teamFilter,
  onInspectAgent,
}: TeamAndExportsProps) {
  const todayIso = getTodayIso();
  const currentWeek = useMemo(() => getWeekDays(todayIso), [todayIso]);

  const [exportTeamScope, setExportTeamScope] = useState<TeamFilter>(teamFilter);
  const [exportAgentUid, setExportAgentUid] = useState<string>('ALL');
  const [exportStartDate, setExportStartDate] = useState<string>(currentWeek[0]);
  const [exportEndDate, setExportEndDate] = useState<string>(
    currentWeek[currentWeek.length - 1]
  );
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Add mandataire form state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTeam, setNewTeam] = useState<TeamId>(
    teamFilter === 'rouen' ? 'rouen' : 'tours'
  );
  const [newSector, setNewSector] = useState(
    teamFilter === 'rouen' ? 'Rouen Centre' : 'Tours Centre'
  );
  const [newRole, setNewRole] = useState<UserRole>('mandataire');
  const [creating, setCreating] = useState(false);
  const [movingUid, setMovingUid] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    setExportTeamScope(teamFilter);
    setExportAgentUid('ALL');
    if (teamFilter === 'rouen' || teamFilter === 'tours') {
      setNewTeam(teamFilter);
      setNewSector(teamFilter === 'rouen' ? 'Rouen Centre' : 'Tours Centre');
    }
  }, [teamFilter]);

  const exportEligibleAgents = useMemo(() => {
    if (exportTeamScope === 'all') return agents;
    return agents.filter((a) => normalizeTeam(a.team) === exportTeamScope);
  }, [agents, exportTeamScope]);

  const scopedDirectoryAgents = useMemo(() => {
    if (teamFilter === 'all') return agents;
    return agents.filter((a) => normalizeTeam(a.team) === teamFilter);
  }, [agents, teamFilter]);

  const applyPreset = (preset: 'this_week' | 'this_month' | 'prev_month' | 'ytd') => {
    const now = new Date();
    if (preset === 'this_week') {
      const w = getWeekDays(todayIso);
      setExportStartDate(w[0]);
      setExportEndDate(w[w.length - 1]);
    } else if (preset === 'this_month') {
      const m = getMonthDays(now.getFullYear(), now.getMonth());
      setExportStartDate(m[0]);
      setExportEndDate(m[m.length - 1]);
    } else if (preset === 'prev_month') {
      const prev = shiftMonth(now.getFullYear(), now.getMonth(), -1);
      const m = getMonthDays(prev.year, prev.monthIndex);
      setExportStartDate(m[0]);
      setExportEndDate(m[m.length - 1]);
    } else {
      setExportStartDate(formatIsoDate(new Date(now.getFullYear(), 0, 1)));
      setExportEndDate(todayIso);
    }
  };

  const handleRunExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exportStartDate || !exportEndDate || exportStartDate > exportEndDate) {
      setExportNotice('Veuillez sélectionner une plage de dates valide.');
      return;
    }
    setExporting(true);
    setExportNotice(null);
    try {
      const records = await fetchActivitiesForExport(
        exportStartDate,
        exportEndDate,
        exportAgentUid
      );
      const allowedUids = new Set(exportEligibleAgents.map((a) => a.uid));
      const scopedRecords =
        exportAgentUid !== 'ALL' || exportTeamScope === 'all'
          ? records
          : records.filter((r) => allowedUids.has(r.ownerUid));

      exportTeamExcelReport({
        agents,
        activities: scopedRecords,
        startDate: exportStartDate,
        endDate: exportEndDate,
        selectedAgentUid: exportAgentUid,
        teamFilter: exportTeamScope,
      });
      setExportNotice(
        `Export généré (${getTeamFilterLabel(exportTeamScope)} · ${scopedRecords.length} ligne(s) quotidienne(s)).`
      );
    } catch {
      setExportNotice("Une erreur est survenue lors de l'export Excel.");
    } finally {
      setExporting(false);
    }
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) return;
    setCreating(true);
    setActionMsg(null);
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
      setActionMsg(`Mandataire ajouté à l'${getTeamLabel(newTeam)}.`);
    } catch {
      setActionMsg("Impossible d'ajouter ce mandataire.");
    } finally {
      setCreating(false);
    }
  };

  const handleMoveTeam = async (uid: string, targetTeam: TeamId) => {
    setMovingUid(uid);
    setActionMsg(null);
    try {
      await adminChangeUserTeam(uid, targetTeam);
      setActionMsg(`Mandataire déplacé vers l'${getTeamLabel(targetTeam)}.`);
    } finally {
      setMovingUid(null);
    }
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    setActionMsg(null);
    try {
      await seedToursDemoTeam(todayIso);
      setActionMsg('Équipe de démonstration (12 mandataires à Tours) initialisée.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Excel Export Module */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5 mb-6">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#0B162C] text-[#E5C97B] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#0B162C]">
                Export Excel & Historique (.xlsx)
              </h2>
              <p className="text-sm text-slate-500 mt-0.5">
                Exportez les résultats consolidés de Tours, de Rouen, des deux équipes ou d'un mandataire sur n'importe quelle période.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleRunExport} className="space-y-5">
          {/* Quick Period Presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1">
              Raccourcis :
            </span>
            <button
              type="button"
              onClick={() => applyPreset('this_week')}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Semaine en cours
            </button>
            <button
              type="button"
              onClick={() => applyPreset('this_month')}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Mois en cours
            </button>
            <button
              type="button"
              onClick={() => applyPreset('prev_month')}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Mois précédent
            </button>
            <button
              type="button"
              onClick={() => applyPreset('ytd')}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Année en cours
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="export-team"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Équipe à exporter
              </label>
              <select
                id="export-team"
                value={exportTeamScope}
                onChange={(e) => {
                  setExportTeamScope(e.target.value as TeamFilter);
                  setExportAgentUid('ALL');
                }}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
              >
                <option value="all">Tours + Rouen ({agents.length})</option>
                <option value="tours">Équipe Tours uniquement</option>
                <option value="rouen">Équipe Rouen uniquement</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="export-agent"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Périmètre mandataire
              </label>
              <select
                id="export-agent"
                value={exportAgentUid}
                onChange={(e) => setExportAgentUid(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
              >
                <option value="ALL">
                  Tout le périmètre ({exportEligibleAgents.length})
                </option>
                {exportEligibleAgents.map((a) => (
                  <option key={a.uid} value={a.uid}>
                    {a.fullName} · {getTeamLabel(a.team, true)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="export-start"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Date de début
              </label>
              <input
                id="export-start"
                type="date"
                value={exportStartDate}
                onChange={(e) => setExportStartDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
              />
            </div>

            <div>
              <label
                htmlFor="export-end"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Date de fin
              </label>
              <input
                id="export-end"
                type="date"
                value={exportEndDate}
                onChange={(e) => setExportEndDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <p className="text-xs text-slate-500">
              {exportNotice ||
                'Le fichier inclut la synthèse par mandataire (avec colonne Équipe) et le détail historique quotidien.'}
            </p>
            <button
              type="submit"
              disabled={exporting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#E5C97B]" />
              <span>
                {exporting ? 'Préparation Excel...' : 'Télécharger le fichier Excel'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* Team Management Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h2 className="text-lg font-semibold text-[#0B162C]">
              Annuaire & Affectation ({getTeamFilterLabel(teamFilter)} · {scopedDirectoryAgents.length} membre(s))
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Ajoutez des mandataires à Tours ou Rouen, changez leur affectation d'équipe et gérez les rôles.
            </p>
          </div>

          {agents.filter((a) => a.role === 'mandataire').length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDemo}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#C9A24D] bg-[#FAF6EC] text-[#0B162C] text-xs font-semibold hover:bg-[#F4ECD8] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#9A7524]" />
              <span>
                {seeding
                  ? 'Initialisation...'
                  : 'Initialiser données démo (12 mandataires Tours)'}
              </span>
            </button>
          )}
        </div>

        {/* Add Member Form */}
        <form
          onSubmit={handleCreateMember}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4"
        >
          <input
            type="text"
            required
            placeholder="Nom complet"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
          />
          <input
            type="email"
            required
            placeholder="E-mail professionnel"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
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
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
          >
            <option value="tours">Équipe Tours</option>
            <option value="rouen">Équipe Rouen</option>
          </select>
          <input
            type="text"
            placeholder="Secteur"
            value={newSector}
            onChange={(e) => setNewSector(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
          />
          <select
            aria-label="Rôle"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
          >
            <option value="mandataire">Mandataire</option>
            <option value="admin">Administrateur</option>
          </select>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Plus className="w-4 h-4 text-[#E5C97B]" />
            <span>{creating ? 'Ajout...' : 'Ajouter'}</span>
          </button>
        </form>

        {actionMsg && (
          <p className="text-xs font-medium text-[#9A7524]">{actionMsg}</p>
        )}

        {/* Team Members Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Nom complet</th>
                <th className="px-4 py-3">E-mail</th>
                <th className="px-4 py-3">Équipe</th>
                <th className="px-4 py-3">Secteur</th>
                <th className="px-4 py-3">Rôle</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {scopedDirectoryAgents.map((member) => {
                const isSelf = member.uid === currentAdminUid;
                const currentTeam = normalizeTeam(member.team);
                return (
                  <tr key={member.uid} className="hover:bg-slate-50/70">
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
                      ) : (
                        <select
                          aria-label={`Équipe de ${member.fullName}`}
                          value={currentTeam}
                          disabled={movingUid === member.uid}
                          onChange={(e) =>
                            void handleMoveTeam(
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
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={
                          member.active
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-400'
                        }
                      >
                        {member.active ? 'Actif' : 'Inactif'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void adminUpdateTeamMember(member.uid, {
                                  active: !member.active,
                                })
                              }
                              title={
                                member.active
                                  ? 'Désactiver le suivi'
                                  : 'Réactiver le suivi'
                              }
                              className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-[#0B162C] hover:bg-slate-100 cursor-pointer"
                            >
                              {member.active ? (
                                <UserX className="w-3.5 h-3.5" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {member.isManaged && (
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
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
