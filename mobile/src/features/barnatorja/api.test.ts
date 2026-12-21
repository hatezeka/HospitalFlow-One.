import {
  filtriIFurnizimit,
  kerkoNeStok,
  mundNukKa,
  sasiaEVlefshme,
  veprimiIInfermieres,
  veprimiIRadhes,
  type BarnaEStokut,
  type FurnizimiIUrdhrit,
} from './api';

const barna = (emri: string, forma: string | null, aktive = true): BarnaEStokut => ({
  id: emri,
  emri,
  forma,
  njesia: 'copë',
  sasia: 10,
  minimumi: 2,
  aktive,
  demo: true,
  e_ulet: false,
  perditesuar_me: '2026-12-20T10:00:00Z',
});

const furnizim = (statusi: FurnizimiIUrdhrit['statusi']): FurnizimiIUrdhrit => ({
  urdhri_id: 'u',
  id: 'f',
  statusi,
  arsyeja: null,
  perditesuar_me: '2026-12-20T10:00:00Z',
  derguar_me: null,
  marre_me: null,
});

describe('radha e barnatores', () => {
  it('ndan statuset ne te hapura, ne rruge dhe te mbyllura', () => {
    expect(filtriIFurnizimit('KERKUAR')).toBe('hapur');
    expect(filtriIFurnizimit('NE_PERGATITJE')).toBe('hapur');
    expect(filtriIFurnizimit('GATI')).toBe('hapur');
    expect(filtriIFurnizimit('DERGUAR')).toBe('derguar');
    expect(filtriIFurnizimit('MARRE')).toBe('mbyllur');
    expect(filtriIFurnizimit('NUK_KA')).toBe('mbyllur');
    expect(filtriIFurnizimit('ANULUAR')).toBe('mbyllur');
  });

  it('jep hapin e radhes dhe asnje veprim pas dergimit', () => {
    expect(veprimiIRadhes('KERKUAR')).toBe('PERGATIT');
    expect(veprimiIRadhes('NE_PERGATITJE')).toBe('GATI');
    expect(veprimiIRadhes('GATI')).toBe('DERGO');
    expect(veprimiIRadhes('DERGUAR')).toBeNull();
    expect(veprimiIRadhes('MARRE')).toBeNull();
    expect(mundNukKa('GATI')).toBe(true);
    expect(mundNukKa('DERGUAR')).toBe(false);
  });
});

describe('stoku', () => {
  const lista = [barna('Paracetamol 500 mg', 'tabletë'), barna('Glukozë 5%', 'infuzion'), barna('Ibuprofen 400 mg', null, false)];

  it('kerkon pa dallim shkronjash dhe shenjash, vetem te aktivet', () => {
    expect(kerkoNeStok(lista, 'GLUKOZE').map((b) => b.emri)).toEqual(['Glukozë 5%']);
    expect(kerkoNeStok(lista, 'tablete').map((b) => b.emri)).toEqual(['Paracetamol 500 mg']);
    expect(kerkoNeStok(lista, 'ibuprofen')).toEqual([]);
    expect(kerkoNeStok(lista, '  ')).toHaveLength(2);
  });

  it('pranon vetem sasi te plota 1..10000', () => {
    expect(sasiaEVlefshme('6')).toBe(6);
    expect(sasiaEVlefshme(' 10000 ')).toBe(10000);
    expect(sasiaEVlefshme('0')).toBeNull();
    expect(sasiaEVlefshme('10001')).toBeNull();
    expect(sasiaEVlefshme('2.5')).toBeNull();
    expect(sasiaEVlefshme('-3')).toBeNull();
    expect(sasiaEVlefshme('')).toBeNull();
  });
});

describe('infermierja', () => {
  it('konfirmon vetem te derguarat dhe kerkon perseri pas mbylljes', () => {
    expect(veprimiIInfermieres(furnizim('DERGUAR'), true)).toBe('MARRE');
    expect(veprimiIInfermieres(furnizim('DERGUAR'), false)).toBe('MARRE');
    expect(veprimiIInfermieres(furnizim('KERKUAR'), true)).toBeNull();
    expect(veprimiIInfermieres(furnizim('GATI'), true)).toBeNull();
    expect(veprimiIInfermieres(furnizim('MARRE'), true)).toBe('KERKO');
    expect(veprimiIInfermieres(furnizim('NUK_KA'), true)).toBe('KERKO');
    expect(veprimiIInfermieres(undefined, true)).toBe('KERKO');
    expect(veprimiIInfermieres(furnizim('NUK_KA'), false)).toBeNull();
  });
});
