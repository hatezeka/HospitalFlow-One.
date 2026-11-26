import { describe, expect, it } from 'vitest';

import {
  KALIMET,
  STATUSET_E_KERKESES,
  kontrolloVeprimin,
  veprimetELejuara,
  type StatusiKerkeses,
  type Veprimi,
} from './kerkesa-statusi.js';

const infermieriICaktuar = {
  roli: 'NURSE' as const,
  eshteInfermieriICaktuar: true,
};

function kalo(
  statusi: StatusiKerkeses,
  veprimi: Veprimi,
  roli: 'NURSE' | 'DOCTOR' = veprimi === 'mjeku_pergjigjet' ? 'DOCTOR' : 'NURSE',
): StatusiKerkeses {
  const rezultati = kontrolloVeprimin(veprimi, {
    statusi,
    roli,
    eshteInfermieriICaktuar: true,
  });
  if (!rezultati.lejohet) {
    throw new Error(rezultati.arsyeja);
  }
  return rezultati.statusiIRi;
}

describe('Rrjedha standarde (Workflow A)', () => {
  it('PENDING → ACCEPTED → IN_PROGRESS → COMPLETED', () => {
    let statusi: StatusiKerkeses = 'PENDING';
    statusi = kalo(statusi, 'prano');
    expect(statusi).toBe('ACCEPTED');
    statusi = kalo(statusi, 'fillo');
    expect(statusi).toBe('IN_PROGRESS');
    statusi = kalo(statusi, 'perfundo');
    expect(statusi).toBe('COMPLETED');
  });
});

describe('Rrjedha me eskalim (Workflow B)', () => {
  it('kalon neper mjekun dhe kthehet te infermieri para perfundimit', () => {
    const rruga: [Veprimi, StatusiKerkeses][] = [
      ['prano', 'ACCEPTED'],
      ['fillo', 'IN_PROGRESS'],
      ['eskalo', 'ESCALATED'],
      ['mjeku_pergjigjet', 'DOCTOR_RESPONDED'],
      ['konfirmo_pergjigjen', 'FOLLOW_UP'],
      ['fillo', 'IN_PROGRESS'],
      ['perfundo', 'COMPLETED'],
    ];

    let statusi: StatusiKerkeses = 'PENDING';
    for (const [veprimi, pritet] of rruga) {
      statusi = kalo(statusi, veprimi);
      expect(statusi).toBe(pritet);
    }
  });

  it('konfirmimi i pergjigjes nuk e shenon kerkesen si te perfunduar', () => {
    expect(kalo('DOCTOR_RESPONDED', 'konfirmo_pergjigjen')).toBe('FOLLOW_UP');
    expect(kalo('DOCTOR_RESPONDED', 'konfirmo_pergjigjen')).not.toBe('COMPLETED');
  });
});

describe('Autorizimi', () => {
  it('mjeku nuk mund te pranoje ose perfundoje detyre infermieri', () => {
    for (const veprimi of ['prano', 'fillo', 'perfundo', 'eskalo'] as const) {
      const rezultati = kontrolloVeprimin(veprimi, {
        statusi: KALIMET[veprimi].nga[0],
        roli: 'DOCTOR',
        eshteInfermieriICaktuar: true,
      });
      expect(rezultati.lejohet).toBe(false);
    }
  });

  it('infermieri nuk mund te pergjigjet ne emer te mjekut', () => {
    const rezultati = kontrolloVeprimin('mjeku_pergjigjet', {
      statusi: 'ESCALATED',
      ...infermieriICaktuar,
    });
    expect(rezultati.lejohet).toBe(false);
  });

  it('pacienti dhe pastruesi nuk kane asnje veprim', () => {
    for (const roli of ['PATIENT', 'CLEANER'] as const) {
      for (const statusi of STATUSET_E_KERKESES) {
        expect(
          veprimetELejuara({ statusi, roli, eshteInfermieriICaktuar: true }),
        ).toEqual([]);
      }
    }
  });

  it('nje infermier tjeter nuk mund te vazhdoje kerkesen e dikujt tjeter', () => {
    for (const veprimi of ['fillo', 'perfundo', 'eskalo', 'konfirmo_pergjigjen'] as const) {
      const rezultati = kontrolloVeprimin(veprimi, {
        statusi: KALIMET[veprimi].nga[0],
        roli: 'NURSE',
        eshteInfermieriICaktuar: false,
      });
      expect(rezultati.lejohet).toBe(false);
    }
  });

  it('kryeinfermierja ka te njejtat veprime si infermieri', () => {
    expect(
      veprimetELejuara({ statusi: 'IN_PROGRESS', roli: 'HEAD_NURSE', eshteInfermieriICaktuar: true }),
    ).toEqual(['perfundo', 'eskalo']);
  });
});

describe('Kalimet e ndaluara', () => {
  it('nuk lejon kapercim hapash (PENDING → COMPLETED)', () => {
    expect(
      kontrolloVeprimin('perfundo', { statusi: 'PENDING', ...infermieriICaktuar }).lejohet,
    ).toBe(false);
  });

  it('nuk lejon perfundimin kur ka eskalim te hapur', () => {
    const rezultati = kontrolloVeprimin('perfundo', {
      statusi: 'IN_PROGRESS',
      ...infermieriICaktuar,
      kaEskalimTeHapur: true,
    });
    expect(rezultati.lejohet).toBe(false);
  });

  it('kerkesat e perfunduara dhe te anuluara nuk kane me veprime', () => {
    for (const statusi of ['COMPLETED', 'CANCELLED'] as const) {
      expect(veprimetELejuara({ statusi, ...infermieriICaktuar })).toEqual([]);
      expect(
        veprimetELejuara({ statusi, roli: 'DOCTOR', eshteInfermieriICaktuar: false }),
      ).toEqual([]);
    }
  });

  it('nuk lejon eskalimin para se kerkesa te jete ne proces', () => {
    for (const statusi of ['PENDING', 'ACCEPTED', 'ESCALATED'] as const) {
      expect(
        kontrolloVeprimin('eskalo', { statusi, ...infermieriICaktuar }).lejohet,
      ).toBe(false);
    }
  });
});
