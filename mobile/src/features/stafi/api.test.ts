import { grupoSipasRepartit, type AnetariIStafit } from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const a = (emri: string, reparti: string | null): AnetariIStafit => ({
  user_id: emri,
  emri,
  mbiemri: null,
  roli: 'NURSE',
  reparti_id: reparti,
  reparti,
  disponueshmeria: null,
});

describe('grupoSipasRepartit', () => {
  it('repartet sipas emrit, "pa repart" ne fund, anetaret sipas emrit', () => {
    const g = grupoSipasRepartit([a('Vesa', null), a('Teuta', 'Interne'), a('Arta', 'Kirurgji'), a('Blerta', 'Interne')]);
    expect(g.map((x) => x.reparti)).toEqual(['Interne', 'Kirurgji', null]);
    expect(g[0].anetaret.map((x) => x.emri)).toEqual(['Blerta', 'Teuta']);
  });
});
