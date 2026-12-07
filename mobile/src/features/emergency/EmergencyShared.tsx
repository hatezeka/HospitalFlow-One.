/**
 * Presentation shared by the emergency areas (P16.07): exact instants and
 * the command runner. Builds on the P16.06 `OpsShared` frame (zone gate,
 * screen frame, hospital time) and the shared `CommandRunner`; it adds no
 * second visual system and no second submission model.
 */
import { useCallback, type ReactElement } from 'react';

import { CollectionList } from '@/design-system/components/collections/Collections';
import { formatInstantInZone, type Instant } from '@/design-system/components/forms/date-time-values';
import { useI18n } from '@/localization/LocalizationProvider';
import type { FetchCursorPage } from '@/services/pagination/cursor-pagination';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useHospitalTimeText, usePageFailureText } from '../ops/OpsShared';

/**
 * An open-ended, cursor-paginated collection (opaque cursors, explicit
 * "load more", refresh, every loading / empty / error state). `queryKey`
 * binds the cursor to the filters: changing a filter restarts from the
 * first page and never reuses an older cursor.
 */
export function EmPagedList<T>({
  fetchPage,
  getKey,
  queryKey,
  renderItem,
  emptyTitle,
  emptyBody,
  testID,
}: {
  readonly fetchPage: FetchCursorPage<T>;
  readonly getKey: (item: T) => string;
  readonly queryKey: string;
  readonly renderItem: (item: T) => ReactElement;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly testID: string;
}) {
  const failureText = usePageFailureText();
  const list = useCursorPagination<T>({ fetchPage, getKey, queryKey, limit: 20 });
  const f = failureText(list.error);
  return (
    <CollectionList
      virtualized={false}
      items={list.items}
      keyExtractor={getKey}
      renderItem={renderItem}
      isInitialLoading={list.isInitialLoading}
      error={list.error}
      errorMessage={f.message}
      errorRequestId={f.requestId}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      loadMoreError={list.loadMoreError}
      onLoadMore={list.loadMore}
      refreshing={list.refreshing}
      refreshError={list.refreshError}
      onRefresh={list.refresh}
      onRetry={list.retry}
      emptyTitle={emptyTitle}
      emptyBody={emptyBody}
      testID={testID}
    />
  );
}

/**
 * Hospital-local time AND the exact UTC instant, for moments where the exact
 * time matters (inspection evidence, readiness, recovery, shift boundaries).
 * The device zone is never used.
 */
export function useExactTimeText() {
  const { t, locale } = useI18n();
  const local = useHospitalTimeText();
  return useCallback(
    (at: Instant) => {
      const utc = formatInstantInZone(at, locale, 'UTC');
      return utc ? t('em.time.exact', { local: local(at), utc }) : local(at);
    },
    [local, locale, t],
  );
}

export { OpsActionRunner as EmActionRunner, OpsScreen as EmScreen, Caption, SectionHeader, useHospitalTimeText, useOpsReady as useEmReady, usePageFailureText } from '../ops/OpsShared';
