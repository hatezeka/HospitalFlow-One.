import { useCallback, useEffect, useRef, useState } from 'react';

export type PressHandler = () => void | Promise<unknown>;

/**
 * Protects an action from rapid repeated presses.
 *
 *  - While a returned promise is pending, further presses are ignored and
 *    `pending` is true (the control shows a busy state).
 *  - Synchronous handlers are throttled by `cooldownMs`.
 *
 * Async handlers own their error handling; a rejection only releases the
 * guard (and is reported in development).
 */
export function usePressGuard(handler: PressHandler | undefined, options: { cooldownMs: number; disabled?: boolean }) {
  const { cooldownMs, disabled = false } = options;
  const busy = useRef(false);
  const lastAccepted = useRef(-Infinity);
  const mounted = useRef(true);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onPress = useCallback(() => {
    if (disabled || !handler || busy.current) return;
    const now = Date.now();
    if (now - lastAccepted.current < cooldownMs) return;
    lastAccepted.current = now;

    const result = handler();
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      busy.current = true;
      setPending(true);
      const release = () => {
        busy.current = false;
        if (mounted.current) setPending(false);
      };
      (result as Promise<unknown>).then(release, (error: unknown) => {
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.error('[usePressGuard] Unhandled rejection', error);
        release();
      });
    }
  }, [cooldownMs, disabled, handler]);

  return { onPress, pending };
}
