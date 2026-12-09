import type { AppStateStatus } from 'react-native';

import type { RealtimeStatus } from './realtime-coordinator';

type Options = {
  readonly initial: string | null | undefined;
  readonly subscribe: (change: (state: AppStateStatus) => void) => () => void;
  readonly current: () => boolean;
  readonly revalidate: () => Promise<void>;
  readonly status: (status: RealtimeStatus) => void;
  readonly start: () => () => void;
};

/** Close the live transport when the app loses foreground. Resume from an authoritative snapshot. */
export function bindInboxForeground(options: Options): () => void {
  let active = !options.initial || options.initial === 'active';
  let generation = 0;
  let stop: (() => void) | undefined;

  const unsubscribe = options.subscribe((state) => {
    const next = state === 'active';
    if (active === next) return;
    active = next;
    const attempt = ++generation;
    if (!active) {
      stop?.();
      stop = undefined;
      options.status('paused');
      return;
    }
    options.status('connecting');
    void options.revalidate().then(() => {
      if (generation !== attempt) return;
      if (options.current()) stop = options.start();
      else options.status('denied');
    }, () => {
      if (generation === attempt) options.status('stale');
    });
  });

  if (active && options.current()) stop = options.start();
  else if (!active) options.status('paused');

  return () => {
    generation += 1;
    unsubscribe();
    stop?.();
  };
}
