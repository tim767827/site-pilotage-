import { describe, expect, test } from 'bun:test';
import { compareAmounts, computeObjective, getActualAmounts, getRdvPeriodStart, suggestR2Status } from '../src/lib/rdvLogic.ts';

describe('logique RDV', () => {
  test('objectif hebdomadaire : 16/20 → 4 manquants, 80 %', () => {
    const o = computeObjective(16);
    expect(o.posed).toBe(16);
    expect(o.target).toBe(20);
    expect(o.missing).toBe(4);
    expect(o.percent).toBe(80);
  });

  test('objectif dépassé : aucun manquant', () => {
    expect(computeObjective(23).missing).toBe(0);
  });

  test('période du vendredi au jeudi', () => {
    expect(getRdvPeriodStart('2026-12-04')).toBe('2026-12-04'); // vendredi
    expect(getRdvPeriodStart('2026-12-10')).toBe('2026-12-04'); // jeudi
    expect(getRdvPeriodStart('2026-12-11')).toBe('2026-12-11'); // vendredi suivant
  });

  test('comparaison prévisionnel / réel : pas de différence si une donnée manque', () => {
    const actual = getActualAmounts({
      cu: { status: 'signe', amount: 8000, plannedDate: '', signedDate: '' },
      per: { status: 'signe', amount: 5000, plannedDate: '', signedDate: '' },
      av: { status: 'reporte', amount: null, plannedDate: '2026-12-20', signedDate: '' },
    } as never);
    const rows = Object.fromEntries(compareAmounts({ cu: 10000, per: 5000, av: 8000 }, actual).map((r) => [r.product, r]));
    expect(rows.cu.diff).toBe(-2000);
    expect(rows.per.diff).toBe(0);
    expect(rows.av.actual).toBeNull();
    expect(rows.av.diff).toBeNull();
    expect(rows.ade.diff).toBeNull();
  });

  test('statut R2 suggéré (jamais appliqué automatiquement) : vente partielle', () => {
    expect(
      suggestR2Status({
        forecast: { cu: 10000, av: 8000 },
        signatures: { cu: { status: 'signe', amount: 8000, plannedDate: '', signedDate: '' }, av: { status: 'reporte', amount: null, plannedDate: '', signedDate: '' } },
      } as never)
    ).toBe('vente_partielle');
  });
});
