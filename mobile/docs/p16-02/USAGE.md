# P16.02 — Usage

Live, synthetic examples of every component: development showcase at
`/dev/design-system` (development builds only; see `ComponentShowcaseSections.tsx`).

## Form field with server-defined limits

```tsx
const [beds, setBeds] = useState<number | null>(null);
<NumericField
  label={t('…')}
  value={beds}
  onChange={setBeds}
  min={schema.minimum}      // only when the OpenAPI schema publishes it
  max={schema.maximum}
  integer
  errorText={serverFieldError} // server validation wins over local parsing
/>
```

Local parsing never replaces server validation. Do not invent bounds,
lengths or patterns that the API contract does not publish.

## Calendar date vs instant

```tsx
// Calendar date (appointment day, date of birth): no time zone, never shifts.
<DateField label={t('…')} value={day} onChange={setDay} />   // LocalDate | null
// Instant (created/verified at): always carries Z/offset; display in an explicit zone.
formatInstant(task.createdAt as Instant, locale, { timeZone: hospitalTimeZone });
```

Never convert a `LocalDate` through `new Date()` in the device zone.

## Cursor-paginated list

```tsx
const list = useCursorPagination<Task>({
  fetchPage: ({ cursor, limit, signal }) => api.listTasks({ cursor, limit, signal }), // returns meta.pagination
  getKey: (task) => task.taskId,
  queryKey: JSON.stringify({ search, statuses, sort }), // change restarts from page 1
});
<CollectionList items={list.items} keyExtractor={(x) => x.taskId} renderItem={…}
  isInitialLoading={list.isInitialLoading} error={list.error} errorMessage={…}
  hasMore={list.hasMore} loadingMore={list.loadingMore} loadMoreError={list.loadMoreError}
  refreshing={list.refreshing} refreshError={list.refreshError} offline={isOffline}
  onLoadMore={list.loadMore} onRefresh={list.refresh} onRetry={list.retry} />
```

The cursor is opaque: never build, parse, store or log it.

## Confirmation of an important action

```tsx
<ConfirmDialog
  visible={open}
  title={t('…')} message={t('…')} consequences={[t('…')]}
  confirmLabel={t('…')} tone="destructive"
  status={operation.status}          // from the P16.01 operation model
  retrySafe={false}                  // true only with idempotency guarantees
  onConfirm={submit}                 // caller sends the request
  onVerify={reloadCurrentState}      // offered after conflict / unknown outcome
  onClose={() => setOpen(false)}
/>
// Close and toast only after the authoritative confirmation:
if (status === 'confirmed') { setOpen(false); toast.notifyOperation('confirmed', t('…')); }
```

## Hospital values

```tsx
<WorkflowTaskStatusBadge status={task.status} />   // unknown strings → "Unknown value"
<VerificationStateView status={verification.status} verifierName={…} decidedAt={…} timeZone={…} />
<RoomBedSummary roomLabel="2.14" occupancy={{ label: t('…'), tone: 'success' }} /> // caller-mapped
```

## Rules for new screens (P16.03+)

1. Every visible string comes from `sq.ts` / `en.ts` (both languages, same placeholders).
2. Status meaning always in text + icon, never colour alone.
3. Do not compute lifecycle transitions, readiness, triage or clinical conclusions in UI.
4. Do not show success before `confirmed`; do not auto-retry mutations.
5. Do not persist protected records (lists are memory-only).
