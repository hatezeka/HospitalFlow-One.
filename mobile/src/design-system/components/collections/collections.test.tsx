import { fireEvent, screen } from '@testing-library/react-native';

import { flatStyle, renderWithProviders } from '@/test-utils/render';

import { CollectionList, FilterChips, ListRow, SortControl } from './Collections';

type Row = { id: string; name: string };
const items: Row[] = [{ id: 'r1', name: 'Room 2.14' }, { id: 'r2', name: 'Room 2.15' }];
const base = { keyExtractor: (r: Row) => r.id, renderItem: (r: Row) => <ListRow title={r.name} testID={`row-${r.id}`} />, virtualized: false, testID: 'list' };

describe('CollectionList states', () => {
  it.each([
    [{ items: [], isInitialLoading: true }, 'list-loading'],
    [{ items: [], isInitialLoading: false, error: new Error('x') }, 'list-error'],
    [{ items: [], isInitialLoading: false }, 'list-empty'],
    [{ items: [], isInitialLoading: false, offline: true }, 'list-offline'],
  ])('shows exactly one first-load state (%#)', async (props, visible) => {
    await renderWithProviders(<CollectionList<Row> {...base} {...props} />);
    for (const id of ['list-loading', 'list-error', 'list-empty', 'list-offline']) {
      if (id === visible) expect(screen.getByTestId(id)).toBeTruthy();
      else expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it('renders rows with stable keys and an explicit load-more', async () => {
    const onLoadMore = jest.fn();
    await renderWithProviders(<CollectionList<Row> {...base} items={items} isInitialLoading={false} hasMore onLoadMore={onLoadMore} />);
    expect(screen.getByTestId('row-r1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('list-more'));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('disables load-more while loading and shows the end of the list', async () => {
    const onLoadMore = jest.fn();
    const { unmount } = await renderWithProviders(<CollectionList<Row> {...base} items={items} isInitialLoading={false} hasMore loadingMore onLoadMore={onLoadMore} />);
    await fireEvent.press(screen.getByTestId('list-more'));
    expect(onLoadMore).not.toHaveBeenCalled();
    await unmount();
    await renderWithProviders(<CollectionList<Row> {...base} items={items} isInitialLoading={false} />);
    expect(screen.getByTestId('list-end')).toHaveTextContent('All items are shown.');
  });

  it('keeps rows visible on refresh/load-more errors and when offline', async () => {
    await renderWithProviders(<CollectionList<Row> {...base} items={items} isInitialLoading={false} hasMore offline refreshError={new Error('r')} loadMoreError={new Error('m')} />);
    expect(screen.getByTestId('row-r2')).toBeTruthy();
    expect(screen.getByTestId('list-stale')).toBeTruthy();
    expect(screen.getByTestId('list-refresh-error')).toBeTruthy();
    expect(screen.getByTestId('list-more-error')).toBeTruthy();
    expect(screen.getByTestId('list-more')).toHaveTextContent('Try loading again');
    expect(screen.getByTestId('list-more').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('virtualised list only requests more at the end when allowed', async () => {
    const onLoadMore = jest.fn();
    const { unmount } = await renderWithProviders(<CollectionList<Row> {...base} virtualized items={items} isInitialLoading={false} hasMore loadingMore onLoadMore={onLoadMore} />);
    await fireEvent(screen.getByTestId('list'), 'endReached');
    expect(onLoadMore).not.toHaveBeenCalled();
    await unmount();
    await renderWithProviders(<CollectionList<Row> {...base} virtualized items={items} isInitialLoading={false} hasMore onLoadMore={onLoadMore} />);
    await fireEvent(screen.getByTestId('list'), 'endReached');
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});

describe('list controls', () => {
  it('a pressable row is one button with a 48 px target', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<ListRow title="Room 2.14" subtitle="Ward B" status={{ label: 'Ready', tone: 'success' }} onPress={onPress} testID="r" />);
    const row = screen.getByRole('button', { name: 'Room 2.14, Ward B, Status: Ready' });
    expect(flatStyle(row.props.style).minHeight).toBeGreaterThanOrEqual(48);
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalled();
  });

  it('filters are explicit toggles with a count and a clear action', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <FilterChips label="Status" options={[{ value: 'OPEN', label: 'Open' }, { value: 'COMPLETED', label: 'Completed' }]} selected={['OPEN']} onChange={onChange} testID="f" />,
    );
    expect(screen.getByText('1 active filter')).toBeTruthy();
    expect(screen.getByTestId('f-OPEN').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByTestId('f-COMPLETED'));
    expect(onChange).toHaveBeenLastCalledWith(['OPEN', 'COMPLETED']);
    await fireEvent.press(screen.getByTestId('f-clear'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('sort control announces the current order and picks another', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <SortControl label="Sort" options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }]} value="newest" onChange={onChange} testID="s" />,
    );
    expect(screen.getByRole('button', { name: 'Sorted by: Newest first' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s'));
    await fireEvent.press(screen.getByTestId('s-options-oldest'));
    expect(onChange).toHaveBeenCalledWith('oldest');
  });
});
