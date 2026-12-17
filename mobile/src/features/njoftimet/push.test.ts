import { destinacioniINjoftimit, hapjaNgaParametrat } from './push';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-notifications', () => ({}));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null, easConfig: null } }));

describe('destinacioniINjoftimit (N3)', () => {
  it('hap vetem ftesat me id te vlefshme', () => {
    expect(destinacioniINjoftimit({ lloji: 'ftesa', id: '3F2504E0-4F89-41D3-9A0C-0305E82C3301' })).toEqual({
      ftesa: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    });
  });

  it('kerkesa dhe eskalimi hapen me id; detyrat, pastrimi dhe dhomat pa id (A2)', () => {
    const id = '3F2504E0-4F89-41D3-9A0C-0305E82C3301';
    expect(destinacioniINjoftimit({ lloji: 'kerkese', id })).toEqual({ hap: 'kerkese', id: id.toLowerCase() });
    expect(destinacioniINjoftimit({ lloji: 'eskalim', id })).toEqual({ hap: 'eskalim', id: id.toLowerCase() });
    expect(destinacioniINjoftimit({ lloji: 'detyre' })).toEqual({ hap: 'detyrat' });
    expect(destinacioniINjoftimit({ lloji: 'kerkesa_ime' })).toEqual({ hap: 'kerkesat_e_mia' });
    expect(destinacioniINjoftimit({ lloji: 'pastrim' })).toEqual({ hap: 'pastrim' });
    expect(destinacioniINjoftimit({ lloji: 'dhomat', id: 'x' })).toEqual({ hap: 'dhomat' });
  });

  it('injoron cdo gje tjeter (pa navigim te sajuar nga te dhenat e njoftimit)', () => {
    expect(destinacioniINjoftimit({ lloji: 'kerkese', id: '../admin' })).toBeNull();
    expect(destinacioniINjoftimit({ lloji: 'kerkese' })).toBeNull();
    expect(destinacioniINjoftimit({ lloji: 'toString' })).toBeNull();
    expect(destinacioniINjoftimit({ lloji: 'admin' })).toBeNull();
    expect(destinacioniINjoftimit({ lloji: 'ftesa', id: '../admin' })).toBeNull();
    expect(destinacioniINjoftimit(null)).toBeNull();
    expect(destinacioniINjoftimit('ftesa')).toBeNull();
  });
});

describe('hapjaNgaParametrat (A2)', () => {
  it('pranon vetem llojet e njohura; id vetem uuid', () => {
    expect(hapjaNgaParametrat('dhomat')).toEqual({ lloji: 'dhomat' });
    expect(hapjaNgaParametrat('eskalim', '3f2504e0-4f89-41d3-9a0c-0305e82c3301')).toEqual({
      lloji: 'eskalim',
      id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    });
    expect(hapjaNgaParametrat('eskalim', 'abc')).toBeNull();
    expect(hapjaNgaParametrat('detyre')).toBeNull();
    expect(hapjaNgaParametrat(['dhomat'])).toBeNull();
    expect(hapjaNgaParametrat(undefined)).toBeNull();
  });
});
