import { mundTeAnulojeKerkesen, mundTeAnulojeTerminin } from './anulimi';

const UNE = 'u-1';
const TJETER = 'u-2';

describe('mundTeAnulojeKerkesen', () => {
  const baza = { eskalimet: [], userId: UNE, roli: 'NURSE' as const };

  it('krijuesi anulon vetem kur kerkesa eshte ne pritje', () => {
    expect(
      mundTeAnulojeKerkesen({ ...baza, kerkesa: { statusi: 'PENDING', krijuar_nga: UNE, infermieri_id: null } })
    ).toBe(true);
    expect(
      mundTeAnulojeKerkesen({ ...baza, kerkesa: { statusi: 'ACCEPTED', krijuar_nga: UNE, infermieri_id: TJETER } })
    ).toBe(false);
  });

  it('infermieri pergjegjes anulon ne ACCEPTED, IN_PROGRESS dhe FOLLOW_UP', () => {
    for (const statusi of ['ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP'] as const) {
      expect(
        mundTeAnulojeKerkesen({ ...baza, kerkesa: { statusi, krijuar_nga: TJETER, infermieri_id: UNE } })
      ).toBe(true);
    }
  });

  it('nuk anulohet kerkesa e perfunduar, e anuluar ose me eskalim te hapur', () => {
    for (const statusi of ['COMPLETED', 'CANCELLED', 'ESCALATED', 'DOCTOR_RESPONDED'] as const) {
      expect(
        mundTeAnulojeKerkesen({ ...baza, kerkesa: { statusi, krijuar_nga: UNE, infermieri_id: UNE } })
      ).toBe(false);
    }
    expect(
      mundTeAnulojeKerkesen({
        ...baza,
        eskalimet: [{ statusi: 'RESPONDED' }],
        kerkesa: { statusi: 'IN_PROGRESS', krijuar_nga: UNE, infermieri_id: UNE },
      })
    ).toBe(false);
  });

  it('infermieri tjeter nuk anulon; kryeinfermierja po', () => {
    const kerkesa = { statusi: 'ACCEPTED' as const, krijuar_nga: TJETER, infermieri_id: TJETER };
    expect(mundTeAnulojeKerkesen({ ...baza, kerkesa })).toBe(false);
    expect(mundTeAnulojeKerkesen({ ...baza, roli: 'HEAD_NURSE', kerkesa })).toBe(true);
  });
});

describe('mundTeAnulojeTerminin', () => {
  const tani = Date.parse('2026-12-16T08:00:00Z');
  const neArdhme = '2026-12-16T10:00:00Z';

  it('infermierja anulon terminin ne pritje ose te pranuar', () => {
    const t = { infermieri_id: UNE, mjeku_id: TJETER, mbaron_me: neArdhme };
    expect(mundTeAnulojeTerminin({ ...t, statusi: 'REQUESTED' }, UNE, tani)).toBe(true);
    expect(mundTeAnulojeTerminin({ ...t, statusi: 'ACCEPTED' }, UNE, tani)).toBe(true);
    expect(mundTeAnulojeTerminin({ ...t, statusi: 'DECLINED' }, UNE, tani)).toBe(false);
  });

  it('mjeku anulon vetem terminin e pranuar', () => {
    const t = { infermieri_id: TJETER, mjeku_id: UNE, mbaron_me: neArdhme };
    expect(mundTeAnulojeTerminin({ ...t, statusi: 'ACCEPTED' }, UNE, tani)).toBe(true);
    expect(mundTeAnulojeTerminin({ ...t, statusi: 'REQUESTED' }, UNE, tani)).toBe(false);
  });

  it('termini i kaluar ose i huaj nuk anulohet', () => {
    const t = { infermieri_id: UNE, mjeku_id: TJETER, statusi: 'ACCEPTED' as const };
    expect(mundTeAnulojeTerminin({ ...t, mbaron_me: '2026-12-16T07:00:00Z' }, UNE, tani)).toBe(false);
    expect(mundTeAnulojeTerminin({ ...t, mbaron_me: neArdhme }, 'u-3', tani)).toBe(false);
  });
});
