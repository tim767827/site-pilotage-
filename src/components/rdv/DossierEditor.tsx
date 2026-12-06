import React, { useMemo } from 'react';
import { Lightbulb } from 'lucide-react';
import {
  PRODUCTS,
  ProductAmounts,
  ProductKey,
  ProductSignature,
  R2_STATUS_LABELS,
  R2_STATUSES,
  R2Status,
  SIGNATURE_STATUS_LABELS,
  SignatureStatus,
  YesNo,
} from '../../types/rdv.ts';
import { compareAmounts, getActualAmounts, suggestR2Status } from '../../lib/rdvLogic.ts';
import { DossierEditable } from '../../lib/rdvService.ts';
import { formatEuro } from '../../lib/dateUtils.ts';
import { ChoiceGroup, inputClass } from './RdvShared.tsx';

const YES_NO: Array<{ value: 'oui' | 'non'; label: string }> = [
  { value: 'oui', label: 'Oui' },
  { value: 'non', label: 'Non' },
];

export function initialSignedDuring(value: DossierEditable): YesNo {
  if (Object.values(value.signatures).some((s) => s?.status === 'signe')) return 'oui';
  if (value.fmrSigned || value.remainingSignatures) return 'non';
  return '';
}

export function validateDossierEditable(value: DossierEditable, signedDuring: YesNo): string[] {
  const errors: string[] = [];
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!signedDuring) errors.push('Indiquez si des signatures ont été réalisées.');
  for (const p of PRODUCTS) {
    const s = value.signatures[p.key];
    if (!s) continue;
    if (s.status === 'signe' && (s.amount === null || !(s.amount >= 0))) {
      errors.push(`Montant signé manquant pour ${p.label}.`);
    }
  }
  if (signedDuring === 'oui' && !Object.values(value.signatures).some((s) => s?.status === 'signe')) {
    errors.push('Renseignez au moins un produit signé.');
  }
  if (!value.fmrSigned) errors.push('Indiquez si la FMR a été signée.');
  if (!value.remainingSignatures) errors.push('Indiquez s\'il reste des signatures à prévoir.');
  if (value.remainingSignatures === 'oui' && !value.r3Fixed) errors.push('Indiquez si un R3 de signature a été fixé.');
  if (value.r3Fixed === 'oui' && !iso.test(value.r3Date)) errors.push('Indiquez la date du R3.');
  return errors;
}

export function DossierEditor({
  forecast,
  value,
  onChange,
  signedDuring,
  onSignedDuringChange,
  disabled,
}: {
  forecast: ProductAmounts;
  value: DossierEditable;
  onChange: (next: DossierEditable) => void;
  signedDuring: YesNo;
  onSignedDuringChange: (v: YesNo) => void;
  disabled?: boolean;
}) {
  const set = (patch: Partial<DossierEditable>) => onChange({ ...value, ...patch });
  const setSig = (key: ProductKey, patch: Partial<ProductSignature>) => {
    const current: ProductSignature = value.signatures[key] ?? { status: '', amount: null, plannedDate: '', signedDate: '' };
    set({ signatures: { ...value.signatures, [key]: { ...current, ...patch } } });
  };

  const suggestion = useMemo(() => suggestR2Status({ forecast, signatures: value.signatures }), [forecast, value.signatures]);
  const comparison = useMemo(() => compareAmounts(forecast, getActualAmounts(value.signatures)), [forecast, value.signatures]);
  const statusOptions: Array<Exclude<SignatureStatus, ''>> =
    signedDuring === 'oui' ? ['signe', 'a_signer', 'reporte', 'annule'] : ['a_signer', 'reporte', 'annule'];

  return (
    <div className="space-y-6">
      <ChoiceGroup
        label="Des signatures ont-elles été réalisées pendant le rendez-vous ?"
        value={signedDuring}
        options={YES_NO}
        onChange={(v) => {
          onSignedDuringChange(v);
          if (v === 'non') {
            // Retire les « signé » si l'on répond non.
            const next = { ...value.signatures };
            for (const p of PRODUCTS) if (next[p.key]?.status === 'signe') delete next[p.key];
            set({ signatures: next });
          }
        }}
        disabled={disabled}
      />

      {signedDuring !== '' && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-[#0B162C]">
            {signedDuring === 'oui' ? 'Montants réellement signés par produit' : 'Signatures à prévoir, reportées ou annulées'}
          </h3>
          <p className="text-xs text-slate-500">
            Le prévisionnel importé reste affiché et n'est jamais remplacé par le réel.
          </p>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Produit</th>
                  <th className="text-right font-medium px-3 py-2">Prévisionnel</th>
                  <th className="text-left font-medium px-3 py-2">Signature</th>
                  <th className="text-left font-medium px-3 py-2">Montant signé / date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PRODUCTS.map((p) => {
                  const sig = value.signatures[p.key];
                  const f = forecast[p.key];
                  return (
                    <tr key={p.key}>
                      <td className="px-3 py-2 font-medium text-[#0B162C] whitespace-nowrap">{p.label}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                        {typeof f === 'number' ? formatEuro(f) : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          aria-label={`Signature ${p.label}`}
                          className={inputClass}
                          value={sig?.status ?? ''}
                          disabled={disabled}
                          onChange={(e) =>
                            setSig(p.key, {
                              status: e.target.value as SignatureStatus,
                              amount: e.target.value === 'signe' ? sig?.amount ?? null : null,
                            })
                          }
                        >
                          <option value="">—</option>
                          {statusOptions.map((s) => (
                            <option key={s} value={s}>
                              {SIGNATURE_STATUS_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2 min-w-[150px]">
                        {sig?.status === 'signe' && (
                          <input
                            type="number"
                            min={0}
                            step={1}
                            inputMode="decimal"
                            aria-label={`Montant signé ${p.label}`}
                            className={inputClass}
                            placeholder="Montant (€)"
                            value={sig.amount ?? ''}
                            disabled={disabled}
                            onChange={(e) =>
                              setSig(p.key, { amount: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })
                            }
                          />
                        )}
                        {(sig?.status === 'reporte' || sig?.status === 'a_signer') && (
                          <input
                            type="date"
                            aria-label={`Date prévue ${p.label}`}
                            className={inputClass}
                            value={sig.plannedDate}
                            disabled={disabled}
                            onChange={(e) => setSig(p.key, { plannedDate: e.target.value })}
                          />
                        )}
                        {sig?.status === 'annule' && (
                          <span className="text-xs text-slate-500">Prévisionnel conservé pour l'historique</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ChoiceGroup label="La FMR a-t-elle été signée ?" value={value.fmrSigned} options={YES_NO} onChange={(v) => set({ fmrSigned: v })} disabled={disabled} />

      <ChoiceGroup
        label="Reste-t-il des signatures à prévoir après ce rendez-vous ?"
        value={value.remainingSignatures}
        options={YES_NO}
        onChange={(v) => set({ remainingSignatures: v, ...(v === 'non' ? { r3Fixed: '' as YesNo, r3Date: '' } : {}) })}
        disabled={disabled}
      />
      {value.remainingSignatures === 'oui' && (
        <div className="pl-4 border-l-2 border-[#E2C785] space-y-4">
          <ChoiceGroup
            label="Un R3 de signature a-t-il été fixé ?"
            value={value.r3Fixed}
            options={YES_NO}
            onChange={(v) => set({ r3Fixed: v, ...(v === 'non' ? { r3Date: '' } : {}) })}
            disabled={disabled}
          />
          {value.r3Fixed === 'oui' && (
            <label className="block space-y-1 max-w-xs">
              <span className="text-sm font-medium text-[#0B162C]">Date du R3</span>
              <input type="date" className={inputClass} value={value.r3Date} disabled={disabled} onChange={(e) => set({ r3Date: e.target.value })} />
              <span className="text-xs text-slate-500">Le R3 sera ajouté à l'agenda, lié à ce dossier.</span>
            </label>
          )}
        </div>
      )}

      <div className="space-y-2">
        <label className="block space-y-1 max-w-sm">
          <span className="text-sm font-medium text-[#0B162C]">Statut du R2</span>
          <select className={inputClass} value={value.status} disabled={disabled} onChange={(e) => set({ status: e.target.value as R2Status })}>
            {R2_STATUSES.map((s) => (
              <option key={s} value={s}>
                {R2_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        {suggestion && suggestion !== value.status && !disabled && (
          <p className="text-xs text-slate-600 flex items-center gap-1.5">
            <Lightbulb className="w-3.5 h-3.5 text-[#C9A24D]" />
            D'après les signatures : « {R2_STATUS_LABELS[suggestion]} ».
            <button type="button" className="underline text-[#0B162C] cursor-pointer" onClick={() => set({ status: suggestion })}>
              Appliquer
            </button>
          </p>
        )}
        <p className="text-xs text-slate-500">Le statut du R2 est indépendant de celui des signatures.</p>
      </div>

      <label className="block space-y-1">
        <span className="text-sm font-medium text-[#0B162C]">Commentaire (facultatif)</span>
        <textarea className={inputClass} rows={2} maxLength={1500} value={value.comment} disabled={disabled} onChange={(e) => set({ comment: e.target.value })} />
      </label>

      <ComparisonTable rows={comparison} />
    </div>
  );
}

export function ComparisonTable({ rows }: { rows: ReturnType<typeof compareAmounts> }) {
  const any = rows.some((r) => r.forecast !== null || r.actual !== null);
  if (!any) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-[#0B162C]">Prévisionnel / réel signé</h3>
      <div className="overflow-x-auto border border-slate-200 rounded-lg">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-3 py-2">Produit</th>
              <th className="text-right font-medium px-3 py-2">Prévisionnel</th>
              <th className="text-right font-medium px-3 py-2">Réel signé</th>
              <th className="text-right font-medium px-3 py-2">Différence</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.product}>
                <td className="px-3 py-2 font-medium text-[#0B162C]">{PRODUCTS.find((p) => p.key === r.product)?.label}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.forecast !== null ? formatEuro(r.forecast) : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.actual !== null ? formatEuro(r.actual) : '—'}</td>
                <td
                  className={`px-3 py-2 text-right tabular-nums font-medium ${
                    r.diff === null ? 'text-slate-400' : r.diff < 0 ? 'text-rose-700' : r.diff > 0 ? 'text-emerald-700' : 'text-slate-700'
                  }`}
                >
                  {r.diff === null ? '—' : `${r.diff > 0 ? '+' : ''}${formatEuro(r.diff)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400">« — » : donnée manquante, aucune différence n'est calculée.</p>
    </div>
  );
}
