import { perputhet } from './rolet';

describe('perputhet (roli i zgjedhur ne hyrje vs roli nga user_roles)', () => {
  it('lejon rolet e stafit per secilen zgjedhje', () => {
    expect(perputhet('infermiere', 'NURSE')).toBe(true);
    expect(perputhet('infermiere', 'HEAD_NURSE')).toBe(true);
    expect(perputhet('mjek', 'DOCTOR')).toBe(true);
    expect(perputhet('staf', 'CLEANER')).toBe(true);
    expect(perputhet('staf', 'ADMIN')).toBe(true);
  });

  it('nuk lejon llogari pa rol ose me rolin PATIENT si staf', () => {
    expect(perputhet('staf', null)).toBe(false);
    expect(perputhet('staf', 'PATIENT')).toBe(false);
  });

  it('nuk lejon rol te gabuar', () => {
    expect(perputhet('mjek', 'NURSE')).toBe(false);
    expect(perputhet('infermiere', 'DOCTOR')).toBe(false);
  });
});
