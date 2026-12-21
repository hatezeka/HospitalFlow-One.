import { perputhet } from './rolet';

describe('perputhet (roli i zgjedhur ne hyrje vs roli nga user_roles)', () => {
  it('lejon rolet e stafit per secilen zgjedhje', () => {
    expect(perputhet('infermiere', 'NURSE')).toBe(true);
    expect(perputhet('infermiere', 'HEAD_NURSE')).toBe(true);
    expect(perputhet('mjek', 'DOCTOR')).toBe(true);
    expect(perputhet('staf', 'CLEANER')).toBe(true);
    expect(perputhet('admin', 'ADMIN')).toBe(true);
    expect(perputhet('recepsion', 'RECEPTIONIST')).toBe(true);
    expect(perputhet('barnatore', 'PHARMACIST')).toBe(true);
  });

  it('nuk lejon llogari pa rol ose me rolin PATIENT si staf', () => {
    expect(perputhet('staf', null)).toBe(false);
    expect(perputhet('staf', 'PATIENT')).toBe(false);
  });

  it('nuk lejon rol te gabuar', () => {
    expect(perputhet('mjek', 'NURSE')).toBe(false);
    expect(perputhet('infermiere', 'DOCTOR')).toBe(false);
    // M22: administratori hyn nga zgjedhja e vet, jo nga personeli i pastrimit.
    expect(perputhet('staf', 'ADMIN')).toBe(false);
    expect(perputhet('admin', 'CLEANER')).toBe(false);
    expect(perputhet('admin', 'DOCTOR')).toBe(false);
    expect(perputhet('recepsion', 'NURSE')).toBe(false);
    expect(perputhet('staf', 'RECEPTIONIST')).toBe(false);
    expect(perputhet('barnatore', 'NURSE')).toBe(false);
    expect(perputhet('recepsion', 'PHARMACIST')).toBe(false);
  });
});
