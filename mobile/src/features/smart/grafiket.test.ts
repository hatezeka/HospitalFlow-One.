import { eskalimetSipasDites, kohaDeriNePranim, maksimumi, sipasStatusit } from './grafiket';

const TANI = new Date(2026, 11, 17, 15, 0);
const ne = (ditePara: number, ora = 10) => new Date(2026, 11, 17 - ditePara, ora, 0).toISOString();

describe('eskalimetSipasDites', () => {
  it('kthen 7 kolona, e fundit eshte sot, dhe numeron sipas dites lokale', () => {
    const k = eskalimetSipasDites(
      [
        { statusi: 'PENDING_REVIEW', krijuar_me: ne(0), pranuar_me: null },
        { statusi: 'RESPONDED', krijuar_me: ne(0, 1), pranuar_me: null },
        { statusi: 'RESPONDED', krijuar_me: ne(6), pranuar_me: null },
        { statusi: 'RESPONDED', krijuar_me: ne(9), pranuar_me: null },
      ],
      TANI
    );
    expect(k).toHaveLength(7);
    expect(k[6].label).toBe('17.12');
    expect(k[6].vlera).toBe(2);
    expect(k[0].label).toBe('11.12');
    expect(k[0].vlera).toBe(1);
    expect(k.reduce((a, x) => a + x.vlera, 0)).toBe(3);
  });
});

describe('sipasStatusit', () => {
  it('ruan rendin e rrjedhes dhe perfshin statuset me zero', () => {
    const r = sipasStatusit([
      { statusi: 'RESPONDED', krijuar_me: ne(0), pranuar_me: null },
      { statusi: 'PENDING_REVIEW', krijuar_me: ne(0), pranuar_me: null },
      { statusi: 'RESPONDED', krijuar_me: ne(1), pranuar_me: null },
    ]);
    expect(r.map((x) => [x.statusi, x.vlera])).toEqual([
      ['PENDING_REVIEW', 1],
      ['ACCEPTED', 0],
      ['RESPONDED', 2],
      ['ACKNOWLEDGED', 0],
      ['REFUZUAR', 0],
    ]);
  });
});

describe('kohaDeriNePranim', () => {
  it('i ndan kohet ne grupe dhe i le jashte ato pa pranim ose me kohe negative', () => {
    const baza = new Date(2026, 11, 17, 8, 0);
    const pas = (min: number) => new Date(baza.getTime() + min * 60000).toISOString();
    const r = kohaDeriNePranim([
      { statusi: 'RESPONDED', krijuar_me: baza.toISOString(), pranuar_me: pas(5) },
      { statusi: 'RESPONDED', krijuar_me: baza.toISOString(), pranuar_me: pas(15) },
      { statusi: 'RESPONDED', krijuar_me: baza.toISOString(), pranuar_me: pas(90) },
      { statusi: 'RESPONDED', krijuar_me: baza.toISOString(), pranuar_me: pas(600) },
      { statusi: 'PENDING_REVIEW', krijuar_me: baza.toISOString(), pranuar_me: null },
      { statusi: 'RESPONDED', krijuar_me: baza.toISOString(), pranuar_me: pas(-5) },
    ]);
    expect(r.map((x) => x.vlera)).toEqual([1, 1, 1, 1]);
  });
});

it('maksimumi eshte te pakten 1', () => {
  expect(maksimumi([0, 0])).toBe(1);
  expect(maksimumi([2, 5])).toBe(5);
});
