import type { AppStateStatus } from 'react-native';

import { bindInboxForeground } from './realtime-foreground';

function fixture(initial: AppStateStatus = 'active') {
  let change: (state: AppStateStatus) => void = () => undefined;
  const stop = jest.fn();
  const unsubscribe = jest.fn();
  const status = jest.fn();
  const current = jest.fn(() => true);
  const revalidate = jest.fn(async () => undefined);
  const start = jest.fn(() => stop);
  const dispose = bindInboxForeground({
    initial, subscribe: (listener) => { change = listener; return unsubscribe; },
    current, revalidate, status, start,
  });
  return { emit: change, stop, unsubscribe, status, current, revalidate, start, dispose };
}

describe('P16.09-B inbox foreground lifecycle', () => {
  it('closes the current stream on inactive, deduplicates state events, and waits for revalidation on resume', async () => {
    const f = fixture();
    expect(f.start).toHaveBeenCalledTimes(1);
    f.emit('inactive');
    f.emit('background');
    expect(f.stop).toHaveBeenCalledTimes(1);
    expect(f.status).toHaveBeenLastCalledWith('paused');
    f.emit('active');
    f.emit('active');
    expect(f.revalidate).toHaveBeenCalledTimes(1);
    expect(f.start).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(f.start).toHaveBeenCalledTimes(2);
    f.dispose();
    expect(f.stop).toHaveBeenCalledTimes(2);
    expect(f.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('ignores a prior resume result after a background bounce or disposal', async () => {
    const f = fixture('background');
    let finish!: () => void;
    f.revalidate.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(undefined); }));
    f.emit('active');
    f.emit('background');
    f.emit('active');
    await Promise.resolve();
    finish();
    await Promise.resolve();
    expect(f.start).toHaveBeenCalledTimes(1);
    f.emit('background');
    f.emit('active');
    f.dispose();
    await Promise.resolve();
    expect(f.start).toHaveBeenCalledTimes(1);
  });

  it('keeps a revoked context disconnected after foreground revalidation', async () => {
    const f = fixture('background');
    f.current.mockReturnValue(false);
    f.emit('active');
    await Promise.resolve();
    expect(f.start).not.toHaveBeenCalled();
    expect(f.status).toHaveBeenLastCalledWith('denied');
    f.dispose();
  });
});
