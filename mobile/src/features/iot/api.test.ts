import { grupoSipasDhomes, llojetQeMungojne, type PajisjaIoT } from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const p = (dhoma: string, lloji: PajisjaIoT['lloji'], aktive = true): PajisjaIoT => ({
  id: `${dhoma}-${lloji}`,
  dhoma_id: dhoma,
  dhoma_kodi: dhoma,
  dhoma_emri: `Dhoma ${dhoma}`,
  reparti: 'Interne',
  lloji,
  demo: true,
  aktive,
  sinjali_hapur: null,
});

describe('IoT DEMO', () => {
  it('grupon pajisjet sipas dhomes dhe ruan renditjen e serverit', () => {
    const g = grupoSipasDhomes([p('101', 'KOSHI'), p('101', 'SAPUNI'), p('102', 'SAPUNI')]);
    expect(g.map((x) => x.kodi)).toEqual(['101', '102']);
    expect(g[0].pajisjet.map((x) => x.lloji)).toEqual(['KOSHI', 'SAPUNI']);
  });

  it('llojet qe mungojne: pajisja e caktivizuar llogaritet si mungese', () => {
    expect(llojetQeMungojne([p('101', 'SAPUNI'), p('101', 'KOSHI', false)])).toEqual(['KOSHI', 'PESHQIRET']);
    expect(llojetQeMungojne([])).toEqual(['SAPUNI', 'KOSHI', 'PESHQIRET']);
  });
});
