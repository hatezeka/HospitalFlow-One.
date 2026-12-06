import { useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../../theme/ThemeProvider';
import { AppText } from '../AppText';
import { Button } from '../Button';
import { Icon, type IconName } from '../Icon';
import { StatusBadge } from '../StatusBadge';
import { EmptyState, ErrorState, LoadingState, OfflineState } from '../StateViews';
import type { PresentedStatus } from '../display/Display';
import { InlineMessage } from '../feedback/Feedback';
import { ModalSheet } from '../feedback/ModalSheet';
import { RadioGroup } from '../forms/SelectionControls';

// ---------------------------------------------------------------- ListRow

export type ListRowProps = {
  readonly title: string;
  readonly subtitle?: string;
  readonly meta?: string;
  readonly status?: PresentedStatus;
  readonly icon?: IconName;
  readonly onPress?: () => void;
  readonly accessibilityHint?: string;
  readonly testID?: string;
};

/**
 * One list entry, read as a single element. With `onPress` the whole row
 * (≥ 48 px) is a button with a chevron; without, it is static text.
 */
export function ListRow({ title, subtitle, meta, status, icon, onPress, accessibilityHint, testID }: ListRowProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const spoken = [title, subtitle, meta, status ? t('a11y.status', { label: status.label }) : undefined].filter(Boolean).join(', ');
  const content = (
    <>
      {icon ? <Icon name={icon} size="lg" color={theme.colors.brand.primary} /> : null}
      <View style={{ flex: 1, gap: theme.spacing.xxs }}>
        <AppText variant="bodyStrong">{title}</AppText>
        {subtitle ? <AppText tone="secondary">{subtitle}</AppText> : null}
        {meta ? (
          <AppText variant="caption" tone="tertiary">
            {meta}
          </AppText>
        ) : null}
        {status ? <StatusBadge kind="feedback" tone={status.tone} label={status.label} /> : null}
      </View>
      {onPress ? <Icon name="chevronRight" size="md" /> : null}
    </>
  );
  const style = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: theme.spacing.md, minHeight: theme.touchTarget.minimum, paddingVertical: theme.spacing.md };
  return onPress ? (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [style, { backgroundColor: pressed ? theme.colors.background.surfaceSunken : 'transparent' }]}>
      {content}
    </Pressable>
  ) : (
    <View testID={testID} accessible accessibilityLabel={spoken} style={style}>
      {content}
    </View>
  );
}

// ---------------------------------------------------------------- Filters and sort

export type FilterOption<T extends string> = { readonly value: T; readonly label: string };

/**
 * Explicit filter toggles. Only server-supported filters should be offered;
 * the component never filters data itself.
 */
export function FilterChips<T extends string>({ label, options, selected, onChange, testID }: {
  readonly label: string;
  readonly options: readonly FilterOption<T>[];
  readonly selected: readonly T[];
  readonly onChange: (selected: T[]) => void;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t, tp } = useI18n();
  return (
    <View testID={testID} style={{ gap: theme.spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Icon name="filter" size="sm" />
        <AppText variant="label" style={{ flex: 1 }}>
          {label}
        </AppText>
        {selected.length > 0 ? (
          <Pressable
            onPress={() => onChange([])}
            accessibilityRole="button"
            accessibilityLabel={t('list.clearFilters')}
            testID={testID ? `${testID}-clear` : undefined}
            style={{ minHeight: theme.touchTarget.minimum, justifyContent: 'center', paddingHorizontal: theme.spacing.sm }}>
            <AppText variant="label" tone="link">
              {t('list.clearFilters')}
            </AppText>
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {options.map((option) => {
          const on = selected.includes(option.value);
          return (
            <Pressable
              key={option.value}
              testID={testID ? `${testID}-${option.value}` : undefined}
              onPress={() => onChange(on ? selected.filter((v) => v !== option.value) : [...selected, option.value])}
              accessibilityRole="checkbox"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: on }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.spacing.xs,
                minHeight: theme.touchTarget.minimum,
                paddingHorizontal: theme.spacing.md,
                borderRadius: theme.radius.pill,
                borderWidth: on ? 2 : 1,
                borderColor: on ? theme.colors.brand.primary : theme.colors.border.strong,
                backgroundColor: on ? theme.colors.action.secondaryBg : theme.colors.background.surface,
                maxWidth: '100%',
              }}>
              {on ? <Icon name="check" size="sm" color={theme.colors.action.secondaryFg} /> : null}
              <Text style={[theme.typography.label, { color: on ? theme.colors.action.secondaryFg : theme.colors.text.primary, flexShrink: 1 }]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="caption" tone="secondary" accessibilityLiveRegion="polite">
        {selected.length === 0 ? t('list.noFilters') : tp('list.activeFilters', selected.length)}
      </AppText>
    </View>
  );
}

/** Shows the active sort and lets the user pick another server-supported order. */
export function SortControl<T extends string>({ label, options, value, onChange, testID }: {
  readonly label: string;
  readonly options: readonly FilterOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.label ?? t('common.unknownValue');
  return (
    <>
      <Pressable
        testID={testID}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('list.sortedBy', { label: current })}
        accessibilityHint={t('form.selectHint')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, minHeight: theme.touchTarget.minimum, alignSelf: 'flex-start' }}>
        <Icon name="sort" size="sm" color={theme.colors.text.link} />
        <AppText variant="label" tone="link">
          {t('list.sortedBy', { label: current })}
        </AppText>
      </Pressable>
      <ModalSheet visible={open} title={label} onClose={() => setOpen(false)} testID={testID ? `${testID}-sheet` : undefined}>
        <RadioGroup
          label={label}
          options={options}
          value={value}
          onChange={(next) => {
            onChange(next);
            setOpen(false);
          }}
          testID={testID ? `${testID}-options` : undefined}
        />
      </ModalSheet>
    </>
  );
}

// ---------------------------------------------------------------- CollectionList

export type CollectionListProps<T> = {
  readonly items: readonly T[];
  /** Stable, unique key from the record identity (never the index). */
  readonly keyExtractor: (item: T) => string;
  readonly renderItem: (item: T) => ReactElement;
  readonly isInitialLoading: boolean;
  readonly error?: unknown;
  /** Translated message for `error` (e.g. from `toPresentableError`). */
  readonly errorMessage?: string;
  readonly errorRequestId?: string | null;
  readonly hasMore?: boolean;
  readonly loadingMore?: boolean;
  readonly loadMoreError?: unknown;
  readonly refreshing?: boolean;
  readonly refreshError?: unknown;
  readonly offline?: boolean;
  readonly onLoadMore?: () => void;
  readonly onRefresh?: () => void;
  readonly onRetry?: () => void;
  readonly header?: ReactNode;
  readonly loadingLabel?: string;
  readonly emptyTitle?: string;
  readonly emptyBody?: string;
  /**
   * `true` (default) renders a virtualised FlatList that is itself the
   * screen's scroll container. `false` renders plain rows, for short lists
   * embedded in a scrolling screen.
   */
  readonly virtualized?: boolean;
  readonly testID?: string;
};

/**
 * Collection presentation with every asynchronous state: first load, error,
 * offline, empty, rows, refresh, load-more (explicit button plus guarded
 * end-of-list loading) and end of list. It holds no data of its own.
 */
export function CollectionList<T>(props: CollectionListProps<T>) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const {
    items,
    keyExtractor,
    renderItem,
    isInitialLoading,
    error,
    errorMessage,
    errorRequestId,
    hasMore = false,
    loadingMore = false,
    loadMoreError,
    refreshing = false,
    refreshError,
    offline = false,
    onLoadMore,
    onRefresh,
    onRetry,
    header,
    loadingLabel,
    emptyTitle,
    emptyBody,
    virtualized = true,
    testID,
  } = props;

  const separator = () => <View style={{ height: 1, backgroundColor: theme.colors.border.subtle }} />;

  let body: ReactNode = null;
  if (items.length === 0) {
    if (offline) body = <OfflineState onRetry={onRetry} testID={testID ? `${testID}-offline` : undefined} />;
    else if (isInitialLoading) body = <LoadingState label={loadingLabel} testID={testID ? `${testID}-loading` : undefined} />;
    else if (error) body = <ErrorState message={errorMessage} requestId={errorRequestId} onRetry={onRetry} testID={testID ? `${testID}-error` : undefined} />;
    else body = <EmptyState title={emptyTitle} body={emptyBody} testID={testID ? `${testID}-empty` : undefined} />;
  }

  const banner = (
    <>
      {offline && items.length > 0 ? <InlineMessage tone="warning" message={t('list.offlineStale')} testID={testID ? `${testID}-stale` : undefined} /> : null}
      {refreshError ? <InlineMessage tone="error" message={t('list.refreshFailed')} testID={testID ? `${testID}-refresh-error` : undefined} /> : null}
    </>
  );

  const footer =
    items.length === 0 ? null : (
      <View style={{ paddingVertical: theme.spacing.md, gap: theme.spacing.sm }}>
        {loadMoreError ? <InlineMessage tone="error" message={t('list.loadMoreFailed')} testID={testID ? `${testID}-more-error` : undefined} /> : null}
        {hasMore ? (
          <Button
            variant="secondary"
            label={loadMoreError ? t('list.loadMoreRetry') : t('list.loadMore')}
            loading={loadingMore}
            disabled={offline || refreshing}
            onPress={onLoadMore}
            testID={testID ? `${testID}-more` : undefined}
          />
        ) : (
          <AppText variant="caption" tone="tertiary" align="center" testID={testID ? `${testID}-end` : undefined}>
            {t('list.end')}
          </AppText>
        )}
      </View>
    );

  if (!virtualized || items.length === 0) {
    return (
      <View testID={testID} style={{ gap: theme.spacing.sm }}>
        {header}
        {banner}
        {body}
        {items.length > 0 ? (
          <View accessibilityRole="list">
            {items.map((item, index) => (
              <View key={keyExtractor(item)}>
                {index > 0 ? separator() : null}
                {renderItem(item)}
              </View>
            ))}
          </View>
        ) : null}
        {footer}
      </View>
    );
  }

  return (
    <FlatList
      testID={testID}
      data={items}
      keyExtractor={keyExtractor}
      renderItem={({ item }) => renderItem(item)}
      ItemSeparatorComponent={separator}
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.sm }}>
          {header}
          {banner}
        </View>
      }
      ListFooterComponent={footer ?? undefined}
      onEndReached={() => {
        if (hasMore && !loadingMore && !loadMoreError && !offline) onLoadMore?.();
      }}
      onEndReachedThreshold={0.4}
      refreshing={refreshing}
      onRefresh={onRefresh}
      accessibilityRole="list"
    />
  );
}
