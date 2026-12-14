import { act, renderHook } from '@testing-library/react-native';

import { usePressGuard } from './use-press-guard';

describe('usePressGuard (before any re-render)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('blocks a second press of a pending async action even after the cooldown', async () => {
    let resolve!: () => void;
    const handler = jest.fn(() => new Promise<void>((r) => (resolve = r)));
    const { result } = await renderHook(() => usePressGuard(handler, { cooldownMs: 100 }));
    const press = result.current.onPress; // same callback instance, no re-render in between

    press();
    jest.advanceTimersByTime(1000);
    press();
    expect(handler).toHaveBeenCalledTimes(1);

    await act(async () => resolve());
    jest.advanceTimersByTime(1000);
    result.current.onPress();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('throttles synchronous handlers within the cooldown window', async () => {
    const handler = jest.fn();
    const { result } = await renderHook(() => usePressGuard(handler, { cooldownMs: 600 }));
    result.current.onPress();
    jest.advanceTimersByTime(599);
    result.current.onPress();
    expect(handler).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    result.current.onPress();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('never calls the handler while disabled', async () => {
    const handler = jest.fn();
    const { result } = await renderHook(() => usePressGuard(handler, { cooldownMs: 0, disabled: true }));
    result.current.onPress();
    expect(handler).not.toHaveBeenCalled();
  });
});
