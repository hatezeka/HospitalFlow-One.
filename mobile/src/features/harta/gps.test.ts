import {
  distancaETekstit,
  distancaM,
  drejtimiGrade,
  drejtimiRelativ,
  gjendjaGps,
  kendiRelativ,
  lidhjaEHartave,
  piketEBusulles,
  type HyrjaGps,
} from './gps';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

// Koordinata sintetike, jo te nje spitali real.
const hyrja = (id: string, lat: number, lng: number, aksesueshme = true, saktesia_m = 5): HyrjaGps => ({
  id, emri: id, ndertesa: null, spitali: 'Test', lat, lng, saktesia_m, aksesueshme,
});

describe('M31 GPS deri te hyrja', () => {
  it('distanca: 0,001 gradë gjerësi ≈ 111 m', () => {
    expect(Math.round(distancaM({ lat: 10, lng: 20 }, { lat: 10.001, lng: 20 }))).toBe(111);
    expect(distancaM({ lat: 10, lng: 20 }, { lat: 10, lng: 20 })).toBe(0);
  });

  it('drejtimi dhe busulla', () => {
    const a = { lat: 10, lng: 20 };
    expect(Math.round(drejtimiGrade(a, { lat: 10.01, lng: 20 }))).toBe(0);
    expect(Math.round(drejtimiGrade(a, { lat: 10, lng: 20.01 }))).toBe(90);
    expect(Math.round(drejtimiGrade(a, { lat: 9.99, lng: 20 }))).toBe(180);
    expect(Math.round(drejtimiGrade(a, { lat: 10, lng: 19.99 }))).toBe(270);
    expect(piketEBusulles(0)).toBe('m31_n');
    expect(piketEBusulles(44)).toBe('m31_ne');
    expect(piketEBusulles(350)).toBe('m31_n');
    expect(piketEBusulles(225)).toBe('m31_sw');
  });

  it('drejtimi relativ sipas kahut të telefonit', () => {
    expect(kendiRelativ(90, 90)).toBe(0);
    expect(drejtimiRelativ(kendiRelativ(90, 0))).toBe('m31_rel_right');
    expect(drejtimiRelativ(kendiRelativ(0, 90))).toBe('m31_rel_left');
    expect(drejtimiRelativ(kendiRelativ(180, 0))).toBe('m31_rel_back');
  });

  it('distanca e lexueshme', () => {
    expect(distancaETekstit(3)).toEqual({ vlera: '10', njesia: 'm' });
    expect(distancaETekstit(124)).toEqual({ vlera: '120', njesia: 'm' });
    expect(distancaETekstit(1260)).toEqual({ vlera: '1.3', njesia: 'km' });
  });

  it('gjendja: hyrja më e afërt, pranë, larg, sinjal i dobët, pa hyrje', () => {
    const hyrjet = [hyrja('A', 10, 20), hyrja('B', 10.003, 20, false)];
    const ne = { lat: 10.0025, lng: 20, saktesia_m: 8 };
    const g = gjendjaGps(ne, hyrjet);
    expect(g.lloji).toBe('NE_RRUGE');
    if (g.lloji === 'NE_RRUGE') expect(g.hyrja.id).toBe('B');
    // Pa shkallë: vetëm hyrja e aksesueshme A.
    const ga = gjendjaGps(ne, hyrjet, { aksesueshme: true });
    expect(ga.lloji === 'NE_RRUGE' && ga.hyrja.id).toBe('A');
    expect(ga.lloji === 'NE_RRUGE' && Math.round(ga.drejtimi)).toBe(180);
    expect(gjendjaGps({ lat: 10.0001, lng: 20, saktesia_m: 5 }, hyrjet).lloji).toBe('PRANE');
    expect(gjendjaGps({ lat: 11, lng: 20, saktesia_m: 5 }, hyrjet).lloji).toBe('LARG');
    expect(gjendjaGps({ lat: 10.0025, lng: 20, saktesia_m: 60 }, hyrjet).lloji).toBe('I_DOBET');
    expect(gjendjaGps(ne, []).lloji).toBe('PA_HYRJE');
    expect(gjendjaGps(ne, hyrjet, { hyrja: 'X' }).lloji).toBe('PA_HYRJE');
  });

  it('lidhja e hartave mbart vetëm destinacionin', () => {
    const l = lidhjaEHartave({ lat: 10.5, lng: 20.25 }, 'android');
    expect(l).toContain('destination=10.5,20.25');
    expect(l).not.toContain('origin');
    expect(lidhjaEHartave({ lat: 1, lng: 2 }, 'ios')).toContain('daddr=1,2');
  });
});
