import { createMemoryBackend, createPreferenceStore, PREFERENCE_STORAGE_KEYS, type KeyValueBackend } from './preference-store';

describe('preference store', () => {
  it('stores and reads validated presentation preferences', () => {
    const backend = createMemoryBackend();
    const store = createPreferenceStore(backend);
    store.set('theme', 'dark');
    store.set('locale', 'en');
    expect(store.get('theme')).toBe('dark');
    expect(store.get('locale')).toBe('en');
    expect(backend.snapshot()).toEqual({ 'hf1.pref.theme': 'dark', 'hf1.pref.locale': 'en' });
  });

  it('only ever writes allow-listed keys', () => {
    expect(PREFERENCE_STORAGE_KEYS).toEqual(['hf1.pref.theme', 'hf1.pref.locale']);
    const store = createPreferenceStore(createMemoryBackend());
    // Sensitive data has no key; bypassing the types is rejected at runtime too.
    const unsafe = store as unknown as { set(key: string, value: string): void; get(key: string): unknown };
    expect(() => unsafe.set('accessToken', 'eyJ...')).toThrow(/not an allowed preference key/);
    expect(() => unsafe.set('patientName', 'x')).toThrow();
    expect(() => unsafe.get('session')).toThrow();
  });

  it('rejects invalid values on write and ignores corrupted values on read', () => {
    const backend = createMemoryBackend({ 'hf1.pref.theme': 'neon', 'hf1.pref.locale': 'de' });
    const store = createPreferenceStore(backend);
    expect(store.get('theme')).toBeUndefined();
    expect(store.get('locale')).toBeUndefined();
    expect(() => (store as unknown as { set(k: string, v: string): void }).set('theme', 'neon')).toThrow(/invalid value/);
  });

  it('degrades gracefully when storage is unavailable', () => {
    const broken: KeyValueBackend = {
      getItem: () => {
        throw new Error('storage unavailable');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('nope');
      },
    };
    const store = createPreferenceStore(broken);
    expect(store.get('theme')).toBeUndefined();
    expect(() => store.set('theme', 'light')).not.toThrow();
    expect(() => store.clear('theme')).not.toThrow();
  });

  it('clears a preference', () => {
    const backend = createMemoryBackend({ 'hf1.pref.theme': 'dark' });
    const store = createPreferenceStore(backend);
    store.clear('theme');
    expect(store.get('theme')).toBeUndefined();
  });
});
