import {
  eshteUrgjenteEHapur,
  pershkrimiIUrdhrit,
  raportiEshteBosh,
  raportiMundKonfirmohet,
  urdhriEshteIPlote,
  urgjentetTeParat,
  veprimiIPastruesit,
} from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

describe('raporti (V-1)', () => {
  it('konfirmohet vetem me diagnoze ose plan, si ne server', () => {
    expect(raportiMundKonfirmohet({ diagnoza: '', plani: '' })).toBe(false);
    expect(raportiMundKonfirmohet({ diagnoza: '  ab ', plani: '' })).toBe(false);
    expect(raportiMundKonfirmohet({ diagnoza: 'Cefale', plani: '' })).toBe(true);
    expect(raportiMundKonfirmohet({ diagnoza: '', plani: 'Kontroll' })).toBe(true);
  });

  it('raporti bosh nuk ruhet', () => {
    expect(raportiEshteBosh({ anamneza: ' ', ekzaminimi: '', diagnoza: '', plani: '' })).toBe(true);
    expect(raportiEshteBosh({ anamneza: 'x', ekzaminimi: '', diagnoza: '', plani: '' })).toBe(false);
  });
});

describe('urdhri i terapise (V-1): vetem kontroll forme, pa kontroll klinik', () => {
  const baza = { preparati: 'Paracetamol (demo)', doza: '500 mg', rruga: 'oral', cdo_ore: 8, udhezimet: '' };

  it('pranon urdhrin e plote dhe "nje here"', () => {
    expect(urdhriEshteIPlote(baza)).toBe(true);
    expect(urdhriEshteIPlote({ ...baza, cdo_ore: null })).toBe(true);
  });

  it('refuzon fushat bosh, kufijte dhe intervalin jashte 1–24', () => {
    expect(urdhriEshteIPlote({ ...baza, preparati: 'P' })).toBe(false);
    expect(urdhriEshteIPlote({ ...baza, doza: '  ' })).toBe(false);
    expect(urdhriEshteIPlote({ ...baza, rruga: '' })).toBe(false);
    expect(urdhriEshteIPlote({ ...baza, cdo_ore: 30 })).toBe(false);
    expect(urdhriEshteIPlote({ ...baza, cdo_ore: 0 })).toBe(false);
    expect(urdhriEshteIPlote({ ...baza, udhezimet: 'x'.repeat(301) })).toBe(false);
  });

  it('pershkrimi eshte teksti i mjekut, pa interpretim', () => {
    expect(pershkrimiIUrdhrit(baza)).toBe('Paracetamol (demo) 500 mg · oral');
  });
});

describe('radha e perbashket e pastrimit (V-2)', () => {
  const uid = 'u1';
  it('kerkesat e pastruesit mbeten personale (J6)', () => {
    expect(veprimiIPastruesit({ burimi: 'PASTRUES', statusi: 'ne_pritje' }, uid)).toBe('personale');
    expect(veprimiIPastruesit({ statusi: 'ne_pritje' }, uid)).toBe('personale');
  });

  it('merre → fillo → kryeje vetem nga ai qe e mori; te tjeret e shohin te marre', () => {
    expect(veprimiIPastruesit({ burimi: 'PACIENT', statusi: 'ne_pritje', marre_nga: null }, uid)).toBe('merre');
    expect(veprimiIPastruesit({ burimi: 'STAF', statusi: 'ne_proces', marre_nga: uid, filluar_me: null }, uid)).toBe('fillo');
    expect(
      veprimiIPastruesit({ burimi: 'STAF', statusi: 'ne_proces', marre_nga: uid, filluar_me: '2026-12-16T08:00:00Z' }, uid)
    ).toBe('kryeje');
    expect(veprimiIPastruesit({ burimi: 'STAF', statusi: 'ne_proces', marre_nga: 'u2' }, uid)).toBe('e_marre');
    expect(veprimiIPastruesit({ burimi: 'PACIENT', statusi: 'perfunduar', marre_nga: uid }, uid)).toBe('asnje');
  });
});

describe('ndihma urgjente (V-4)', () => {
  const k = (id: string, lloji: string | null, statusi = 'PENDING') => ({ id, lloji_pacientit: lloji, statusi });

  it('urgjentet e hapura dalin te parat; renditja tjeter mbetet', () => {
    const r = urgjentetTeParat([k('a', 'uje'), k('b', 'urgjent'), k('c', null), k('d', 'urgjent', 'COMPLETED')]);
    expect(r.map((x) => x.id)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('e mbyllura ose e anuluar nuk konsiderohet urgjente', () => {
    expect(eshteUrgjenteEHapur(k('x', 'urgjent', 'ACCEPTED'))).toBe(true);
    expect(eshteUrgjenteEHapur(k('x', 'urgjent', 'CANCELLED'))).toBe(false);
    expect(eshteUrgjenteEHapur(k('x', 'ndihme'))).toBe(false);
  });
});
