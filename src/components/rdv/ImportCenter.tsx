import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import { normalizeTeam, TeamId, TeamUser, TEAM_OPTIONS } from '../../types/activity.ts';
import { Appointment, ImportKind, ImportSettings, PRODUCTS, R2Dossier, RdvImportRecord } from '../../types/rdv.ts';
import {
  autoDetectMapping,
  checkMapping,
  ColumnMapping,
  detectHeaderRow,
  detectStructureChange,
  DoubtDecision,
  extractTable,
  getFieldDefs,
  getRowsDateRange,
  ImportField,
  matchAgent,
  normalizePersonName,
  parseRows,
  PlannedRow,
  planAgendaImport,
  planR2Import,
  readWorkbook,
  SheetData,
  summarizePlan,
} from '../../lib/excelImport.ts';
import { addDays, getDefaultImportPeriodStart, getRdvPeriodStart } from '../../lib/rdvLogic.ts';
import {
  Actor,
  commitImport,
  fetchAppointmentsBetween,
  fetchDossiersBetween,
  getImportSettings,
  saveAgentAlias,
  subscribeImportHistory,
  tsMillis,
} from '../../lib/rdvService.ts';
import { formatEuro, formatFullDateFr, getTodayIso } from '../../lib/dateUtils.ts';
import { describeError, ErrorNote, inputClass } from './RdvShared.tsx';

const ACTION_STYLE: Record<PlannedRow['action'], { label: string; cls: string }> = {
  create: { label: 'Nouveau', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  update: { label: 'Mise à jour', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  unchanged: { label: 'Déjà à jour', cls: 'bg-slate-50 text-slate-600 border-slate-200' },
  doubt: { label: 'Doublon possible', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  error: { label: 'Erreur', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  skip: { label: 'Ignoré', cls: 'bg-slate-50 text-slate-500 border-slate-200' },
};

function cellPreview(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).slice(0, 40);
}

export function ImportCenter({ profile, users }: { profile: TeamUser; users: TeamUser[] }) {
  const todayIso = getTodayIso();
  const [kind, setKind] = useState<ImportKind>('agenda');
  const [team, setTeam] = useState<TeamId>('rouen');
  const [periodStart, setPeriodStart] = useState(getDefaultImportPeriodStart(todayIso));
  const [settings, setSettings] = useState<ImportSettings | null>(null);
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<SheetData[]>([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [structureMissing, setStructureMissing] = useState<string[]>([]);
  const [structureAck, setStructureAck] = useState(false);
  const [plan, setPlan] = useState<PlannedRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<RdvImportRecord | null>(null);
  const [history, setHistory] = useState<RdvImportRecord[]>([]);
  const [existing, setExisting] = useState<{ appointments: Appointment[]; dossiers: R2Dossier[] }>({ appointments: [], dossiers: [] });

  const actor: Actor = { uid: profile.uid, name: profile.fullName, role: 'admin' };
  const periodEnd = addDays(periodStart, 6);

  useEffect(() => subscribeImportHistory(setHistory), []);
  useEffect(() => {
    setSettings(null);
    void getImportSettings(team).then(setSettings).catch((e) => setError(describeError(e)));
  }, [team]);

  const resetFile = () => {
    setSheets([]);
    setFileName('');
    setPlan(null);
    setMapping({});
    setStructureMissing([]);
    setStructureAck(false);
    setDone(null);
    setError('');
  };
  useEffect(resetFile, [kind, team]);

  const table = useMemo(() => {
    const sheet = sheets[sheetIdx];
    if (!sheet) return null;
    return extractTable(sheet.rows, detectHeaderRow(sheet.rows, kind), sheet.firstRowNumber);
  }, [sheets, sheetIdx, kind]);

  // Correspondance : mémorisée si toujours valable, sinon détection automatique.
  const settingsLoaded = settings !== null;
  useEffect(() => {
    if (!table || !settings) return;
    const saved = kind === 'agenda' ? settings.agendaMapping : settings.r2Mapping;
    const missing = detectStructureChange(saved, table.headers);
    setStructureMissing(missing);
    setStructureAck(false);
    if (saved && missing.length === 0) setMapping(saved.mapping as ColumnMapping);
    else setMapping(autoDetectMapping(table.headers, kind));
    setPlan(null);
    // Ne se relance pas quand seuls les alias changent (corrections manuelles conservées).
  }, [table, settingsLoaded, kind]);

  const mappingCheck = table ? checkMapping(mapping, table.headers, kind) : null;
  const fieldDefs = getFieldDefs(kind);

  const parsed = useMemo(() => {
    if (!table || !mappingCheck?.ok) return [];
    return parseRows(table, mapping, kind, team);
  }, [table, mapping, mappingCheck?.ok, kind, team]);

  const agentMatches = useMemo(() => {
    const names = Array.from(new Set(parsed.map((r) => r.agentName).filter(Boolean)));
    return names.map((name) => ({ name, match: matchAgent(name, users, settings?.aliases ?? {}, team) }));
  }, [parsed, users, settings, team]);
  const unresolved = agentMatches.filter((m) => !m.match.uid);
  const crossTeam = agentMatches.filter((m) => m.match.uid && m.match.otherTeam);

  const handleFile = async (file: File) => {
    resetFile();
    try {
      const buf = await file.arrayBuffer();
      const read = readWorkbook(buf);
      if (read.length === 0 || read.every((s) => s.rows.length === 0)) {
        setError('Le fichier ne contient aucune donnée lisible.');
        return;
      }
      setFileName(file.name);
      setSheets(read);
      setSheetIdx(Math.max(0, read.findIndex((s) => s.rows.length > 1)));
    } catch {
      setError('Fichier illisible. Déposez un fichier Excel (.xlsx, .xls) ou CSV exporté de la console.');
    }
  };

  const assignAlias = async (rawName: string, uid: string) => {
    if (!settings || !uid) return;
    try {
      setSettings(await saveAgentAlias(settings, normalizePersonName(rawName), uid));
      setPlan(null);
    } catch (e) {
      setError(describeError(e));
    }
  };

  const analyze = async () => {
    if (!settings) return;
    setError('');
    setBusy(true);
    try {
      const withOwners = parsed.map((row) => ({ row, ownerUid: matchAgent(row.agentName, users, settings.aliases, team).uid }));
      const range = getRowsDateRange(parsed) ?? { min: periodStart, max: periodEnd };
      const min = range.min < periodStart ? range.min : periodStart;
      const max = range.max > periodEnd ? range.max : periodEnd;
      let next: PlannedRow[];
      if (kind === 'agenda') {
        const existing = await fetchAppointmentsBetween(addDays(min, -21), addDays(max, 21));
        next = planAgendaImport(withOwners, existing.filter((a) => a.team === team));
        // Avertit des rendez-vous hors de la période choisie.
        next = next.map((p) =>
          p.row.date && (p.row.date < periodStart || p.row.date > periodEnd) && p.action !== 'error'
            ? { ...p, row: { ...p.row, warnings: [...p.row.warnings, 'Hors de la période sélectionnée'] } }
            : p
        );
        setExisting({ appointments: existing, dossiers: [] });
      } else {
        const [existingDossiers, appts] = await Promise.all([
          fetchDossiersBetween(addDays(min, -90), addDays(max, 60)),
          fetchAppointmentsBetween(addDays(min, -7), addDays(max, 7)),
        ]);
        next = planR2Import(withOwners, existingDossiers.filter((d) => d.team === team), appts.filter((a) => a.team === team));
        setExisting({ appointments: appts, dossiers: existingDossiers });
      }
      setPlan(next);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const setDecision = (idx: number, decision: DoubtDecision) =>
    setPlan((p) => (p ? p.map((row, i) => (i === idx ? { ...row, decision } : row)) : p));

  const summary = plan ? summarizePlan(plan) : null;
  const toWrite = plan
    ? plan.filter((p) => p.action === 'create' || p.action === 'update' || (p.action === 'doubt' && p.decision !== 'skip')).length
    : 0;

  const confirm = async () => {
    if (!plan || !settings || !table) return;
    setBusy(true);
    setError('');
    try {
      const ownerNames = Object.fromEntries(users.map((u) => [u.uid, u.fullName]));
      const record = await commitImport({
        kind,
        team,
        fileName,
        sheetName: sheets[sheetIdx]?.name ?? '',
        periodStart,
        periodEnd,
        plan,
        ownerNames,
        existingAppointments: existing.appointments,
        existingDossiers: existing.dossiers,
        actor,
        settings,
        mapping: { headers: table.headers, mapping: mapping as Record<string, string> },
      });
      setDone(record);
      setPlan(null);
      setSheets([]);
      setSettings(await getImportSettings(team));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const mandataires = users.filter((u) => u.role === 'mandataire').sort((a, b) => a.fullName.localeCompare(b.fullName));
  const canAnalyze = Boolean(mappingCheck?.ok && (structureMissing.length === 0 || structureAck) && unresolved.length === 0 && parsed.length > 0);

  return (
    <div className="space-y-6">
      {/* Étape 1 : paramètres */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-semibold text-[#0B162C]">1. Type d'import et centre</h2>
        <div className="flex flex-wrap gap-4 items-end">
          <div role="group" aria-label="Type d'import" className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(
              [
                { id: 'agenda', label: 'Agenda hebdomadaire' },
                { id: 'r2', label: 'R2 à travailler' },
              ] as const
            ).map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setKind(o.id)}
                className={`px-3 py-1.5 rounded-md text-sm font-semibold cursor-pointer ${kind === o.id ? 'bg-[#0B162C] text-[#E5C97B]' : 'text-slate-600'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <label className="space-y-1">
            <span className="block text-xs text-slate-500">Centre</span>
            <select className={inputClass} value={team} onChange={(e) => setTeam(normalizeTeam(e.target.value))}>
              {TEAM_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.shortLabel}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-slate-500">Semaine de suivi (vendredi)</span>
            <input
              type="date"
              className={inputClass}
              value={periodStart}
              onChange={(e) => e.target.value && setPeriodStart(getRdvPeriodStart(e.target.value))}
            />
          </label>
          <p className="text-xs text-slate-500 pb-2">
            Du {formatFullDateFr(periodStart)} au {formatFullDateFr(periodEnd)}
          </p>
        </div>
      </section>

      {/* Étape 2 : fichier */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-semibold text-[#0B162C]">2. Fichier Excel de la console</h2>
        <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 rounded-xl px-4 py-8 cursor-pointer hover:border-[#C9A24D] hover:bg-[#FAF6EC]/50">
          <Upload className="w-6 h-6 text-[#C9A24D]" />
          <span className="text-sm font-medium text-[#0B162C]">{fileName || 'Déposer ou choisir un fichier (.xlsx, .xls, .csv)'}</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
        </label>
        {sheets.length > 1 && (
          <label className="space-y-1 block max-w-xs">
            <span className="block text-xs text-slate-500">Feuille</span>
            <select className={inputClass} value={sheetIdx} onChange={(e) => setSheetIdx(Number(e.target.value))}>
              {sheets.map((s, i) => (
                <option key={s.name} value={i}>
                  {s.name} ({s.rows.length} lignes)
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      {/* Étape 3 : colonnes */}
      {table && settings && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#0B162C]">3. Colonnes détectées</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              En-tête trouvé ligne {(sheets[sheetIdx]?.firstRowNumber ?? 1) + table.headerRowIndex} · {table.dataRows.length} lignes de données.
              Vérifiez chaque association : aucune information absente du fichier n'est inventée.
            </p>
          </div>
          {structureMissing.length > 0 && (
            <div role="alert" className="border border-rose-300 bg-rose-50 rounded-lg p-4 space-y-2">
              <p className="text-sm font-semibold text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" /> La structure du fichier a changé depuis le dernier import.
              </p>
              <p className="text-sm text-rose-800">
                Colonnes attendues introuvables : {structureMissing.map((h) => `« ${h} »`).join(', ')}.
                Vérifiez la correspondance ci-dessous avant de continuer.
              </p>
              <label className="flex items-center gap-2 text-sm text-rose-900">
                <input type="checkbox" checked={structureAck} onChange={(e) => setStructureAck(e.target.checked)} />
                J'ai vérifié la nouvelle correspondance des colonnes.
              </label>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fieldDefs.map((f) => {
              const header = mapping[f.key] ?? '';
              const colIdx = header ? table.headers.indexOf(header) : -1;
              const sample = colIdx >= 0 ? table.dataRows.slice(0, 3).map((r) => cellPreview(r[colIdx])).filter(Boolean).join(' · ') : '';
              return (
                <label key={f.key} className="space-y-1 block">
                  <span className="block text-xs font-medium text-[#0B162C]">
                    {f.label} {f.required && <span className="text-rose-700">*</span>}
                  </span>
                  <select
                    className={inputClass}
                    value={header}
                    onChange={(e) => {
                      setMapping((m) => ({ ...m, [f.key as ImportField]: e.target.value || undefined }));
                      setPlan(null);
                    }}
                  >
                    <option value="">— Absent du fichier —</option>
                    {table.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  <span className="block text-[11px] text-slate-400 truncate">{sample ? `Ex. : ${sample}` : ' '}</span>
                </label>
              );
            })}
          </div>
          {mappingCheck && !mappingCheck.ok && (
            <ErrorNote
              message={[
                mappingCheck.missingRequired.length ? `Champs obligatoires non associés : ${mappingCheck.missingRequired.join(', ')}.` : '',
                mappingCheck.missingHeaders.length ? `Colonnes inexistantes : ${mappingCheck.missingHeaders.join(', ')}.` : '',
              ].join(' ')}
            />
          )}
        </section>
      )}

      {/* Étape 4 : mandataires */}
      {mappingCheck?.ok && agentMatches.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#0B162C]">4. Association des mandataires</h2>
          <p className="text-xs text-slate-500">
            {agentMatches.length - unresolved.length} / {agentMatches.length} noms reconnus. Une association choisie ici est mémorisée pour les prochains imports.
          </p>
          {unresolved.length > 0 && (
            <ul className="space-y-2">
              {unresolved.map(({ name, match }) => (
                <li key={name} className="flex flex-wrap items-center gap-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  <span className="text-sm font-medium text-amber-900">« {name} »</span>
                  <span className="text-xs text-amber-800">
                    {match.how === 'ambiguous' ? 'plusieurs comptes portent ce nom' : match.otherTeam ? 'compte trouvé dans l\'autre centre' : 'non reconnu'}
                  </span>
                  <select className={`${inputClass} max-w-xs`} defaultValue="" onChange={(e) => void assignAlias(name, e.target.value)}>
                    <option value="">Associer à…</option>
                    {match.suggestions.length > 0 && (
                      <optgroup label="Suggestions">
                        {match.suggestions.map((uid) => {
                          const u = users.find((x) => x.uid === uid);
                          return u ? <option key={uid} value={uid}>{u.fullName} · {normalizeTeam(u.team) === 'rouen' ? 'Rouen' : 'Tours'}</option> : null;
                        })}
                      </optgroup>
                    )}
                    <optgroup label="Tous les mandataires">
                      {mandataires.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.fullName} · {normalizeTeam(u.team) === 'rouen' ? 'Rouen' : 'Tours'}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </li>
              ))}
            </ul>
          )}
          {crossTeam.length > 0 && (
            <p className="text-xs text-amber-800">
              Attention : {crossTeam.map((c) => c.name).join(', ')} rattaché(s) à l'autre centre. Les rendez-vous seront affectés au centre importé.
            </p>
          )}
          {unresolved.length === 0 && (
            <p className="text-sm text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Tous les mandataires sont associés à un compte.
            </p>
          )}
          <button
            type="button"
            disabled={!canAnalyze || busy}
            onClick={() => void analyze()}
            className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#0B162C] text-[#E5C97B] disabled:opacity-50 cursor-pointer"
          >
            {busy && !plan ? 'Analyse…' : 'Analyser et prévisualiser'}
          </button>
        </section>
      )}

      {/* Étape 5 : aperçu */}
      {plan && summary && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#0B162C]">5. Aperçu avant validation</h2>
          <div className="flex flex-wrap gap-2 text-xs">
            {(['create', 'update', 'unchanged', 'doubt', 'error', 'skip'] as const).map((a) => (
              <span key={a} className={`px-2 py-1 rounded-md border ${ACTION_STYLE[a].cls}`}>
                {ACTION_STYLE[a].label} : <strong className="tabular-nums">{summary[a]}</strong>
              </span>
            ))}
          </div>
          {summary.doubt > 0 && (
            <p className="text-sm text-amber-800">
              {summary.doubt} doublon(s) possible(s) : choisissez pour chacun « mettre à jour l'existant », « créer un nouveau » ou « ignorer ».
            </p>
          )}
          <p className="text-xs text-slate-500">Les résultats déjà saisis par les mandataires ne sont jamais écrasés.</p>
          <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-[480px]">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 sticky top-0">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Ligne</th>
                  <th className="text-left font-medium px-3 py-2">Mandataire</th>
                  <th className="text-left font-medium px-3 py-2">Date</th>
                  <th className="text-left font-medium px-3 py-2">Heure</th>
                  <th className="text-left font-medium px-3 py-2">Client</th>
                  {kind === 'r2' && <th className="text-right font-medium px-3 py-2">Prévisionnel</th>}
                  <th className="text-left font-medium px-3 py-2">Action</th>
                  <th className="text-left font-medium px-3 py-2">Détail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {plan.map((p, i) => {
                  const owner = users.find((u) => u.uid === p.ownerUid);
                  const fc = PRODUCTS.filter((x) => typeof p.row.forecast[x.key] === 'number');
                  return (
                    <tr key={`${p.row.rowNumber}_${i}`} className={p.action === 'error' ? 'bg-rose-50/40' : p.action === 'doubt' ? 'bg-amber-50/40' : ''}>
                      <td className="px-3 py-2 tabular-nums text-slate-500">{p.row.rowNumber}</td>
                      <td className="px-3 py-2">{owner?.fullName ?? p.row.agentName ?? '—'}</td>
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap">{p.row.date ? formatFullDateFr(p.row.date) : '—'}</td>
                      <td className="px-3 py-2 tabular-nums">{p.row.time || '—'}</td>
                      <td className="px-3 py-2">{p.row.clientName || <span className="text-slate-400">absent</span>}</td>
                      {kind === 'r2' && (
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap" title={fc.map((x) => `${x.label} ${formatEuro(p.row.forecast[x.key] as number)}`).join(' · ')}>
                          {fc.length ? formatEuro(fc.reduce((s, x) => s + (p.row.forecast[x.key] as number), 0)) : '—'}
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <span className={`inline-block px-1.5 py-0.5 rounded border whitespace-nowrap ${ACTION_STYLE[p.action].cls}`}>{ACTION_STYLE[p.action].label}</span>
                        {p.action === 'doubt' && (
                          <select
                            aria-label={`Décision ligne ${p.row.rowNumber}`}
                            className="mt-1 block rounded border border-amber-300 px-1.5 py-1 text-xs"
                            value={p.decision}
                            onChange={(e) => setDecision(i, e.target.value as DoubtDecision)}
                          >
                            <option value="update">Mettre à jour l'existant</option>
                            <option value="create">Créer un nouveau</option>
                            <option value="skip">Ignorer</option>
                          </select>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600 min-w-[220px]">
                        {p.reason && <span className="block">{p.reason}</span>}
                        {p.changes.length > 0 && <span className="block text-sky-800">{p.changes.join(' · ')}</span>}
                        {p.row.warnings.length > 0 && <span className="block text-amber-700">{p.row.warnings.join(' · ')}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || toWrite === 0}
              onClick={() => void confirm()}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#0B162C] text-[#E5C97B] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Import en cours…' : `Confirmer l'import (${toWrite} ligne${toWrite > 1 ? 's' : ''} à enregistrer)`}
            </button>
            <button type="button" onClick={() => setPlan(null)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer">
              Revenir aux réglages
            </button>
          </div>
        </section>
      )}

      <ErrorNote message={error} />

      {done && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-900">
          Import terminé : {done.created} créé(s), {done.updated} mis à jour, {done.unchanged} inchangé(s), {done.skipped} ignoré(s).
        </div>
      )}

      {/* Historique */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <h2 className="text-base font-semibold text-[#0B162C] px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-[#C9A24D]" /> Historique des imports
        </h2>
        {history.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">Aucun import pour le moment.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2">Date</th>
                  <th className="text-left font-medium px-4 py-2">Type</th>
                  <th className="text-left font-medium px-4 py-2">Centre</th>
                  <th className="text-left font-medium px-4 py-2">Fichier</th>
                  <th className="text-left font-medium px-4 py-2">Période</th>
                  <th className="text-left font-medium px-4 py-2">Résultat</th>
                  <th className="text-left font-medium px-4 py-2">Par</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h.id} className="align-top">
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                      {new Date(tsMillis(h.createdAt)).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td className="px-4 py-2">{h.kind === 'agenda' ? 'Agenda' : 'R2'}</td>
                    <td className="px-4 py-2">{h.team === 'rouen' ? 'Rouen' : 'Tours'}</td>
                    <td className="px-4 py-2 max-w-[200px] truncate" title={h.fileName}>{h.fileName}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{formatFullDateFr(h.periodStart)} → {formatFullDateFr(h.periodEnd)}</td>
                    <td className="px-4 py-2 text-xs">
                      <span className={h.status === 'success' ? 'text-emerald-800' : 'text-amber-800'}>
                        {h.created} créés · {h.updated} m.à.j. · {h.unchanged} inchangés · {h.skipped} ignorés
                      </span>
                      {h.warnings.length > 0 && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-slate-500">{h.warnings.length} remarque(s)</summary>
                          <ul className="mt-1 space-y-0.5 text-slate-600">
                            {h.warnings.map((w, i) => (
                              <li key={i}>{w}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">{h.importedByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
