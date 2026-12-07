import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';

import { renderWithProviders } from '@/test-utils/render';

import { MultilineField, TextField } from '../TextField';
import {
  compareLocal,
  formatInstant,
  formatLocalDate,
  formatLocalDateInput,
  isInstant,
  isLocalDate,
  isLocalTime,
  parseLocalDateInput,
  parseLocalTimeInput,
  type Instant,
  type LocalDate,
  type LocalTime,
} from './date-time-values';
import { DateField, NumericField, parseNumberInput, TimeField } from './ParsedFields';
import { SearchField, SelectField } from './SearchAndSelect';
import { Checkbox, RadioGroup, SwitchField } from './SelectionControls';

const d = (v: string) => v as LocalDate;

describe('calendar dates, wall-clock times and instants are distinct', () => {
  it('parses locale and ISO date input with a real calendar check', () => {
    expect(parseLocalDateInput('06.12.2026')).toEqual({ ok: true, value: '2026-12-06' });
    expect(parseLocalDateInput('6/12/2026')).toEqual({ ok: true, value: '2026-12-06' });
    expect(parseLocalDateInput('2026-12-06')).toEqual({ ok: true, value: '2026-12-06' });
    expect(parseLocalDateInput('29.02.2028').ok).toBe(true);
    expect(parseLocalDateInput('29.02.2027')).toEqual({ ok: false, error: 'invalid' });
    expect(parseLocalDateInput('31.04.2026')).toEqual({ ok: false, error: 'invalid' });
    expect(parseLocalDateInput('tomorrow')).toEqual({ ok: false, error: 'format' });
  });

  it('parses 24-hour times only', () => {
    expect(parseLocalTimeInput('7:05')).toEqual({ ok: true, value: '07:05' });
    expect(parseLocalTimeInput('23:59').ok).toBe(true);
    expect(parseLocalTimeInput('24:00').ok).toBe(false);
    expect(parseLocalTimeInput('12:60').ok).toBe(false);
  });

  it('guards the branded types', () => {
    expect(isLocalDate('2026-12-06')).toBe(true);
    expect(isLocalDate('2026-02-30')).toBe(false);
    expect(isLocalTime('14:30')).toBe(true);
    expect(isInstant('2026-12-06T14:30:00Z')).toBe(true);
    expect(isInstant('2026-12-06T14:30:00+01:00')).toBe(true);
    // An instant without a zone is ambiguous and rejected.
    expect(isInstant('2026-12-06T14:30:00')).toBe(false);
  });

  it('never shifts a calendar date across time zones', () => {
    expect(formatLocalDate(d('2026-12-06'), 'en')).toMatch(/6/);
    expect(formatLocalDate(d('2026-12-06'), 'en')).toMatch(/2026/);
    expect(formatLocalDateInput(d('2026-01-09'), 'sq')).toBe('09.01.2026');
    expect(formatLocalDateInput(d('2026-01-09'), 'en')).toBe('09/01/2026');
    expect(compareLocal(d('2026-01-09'), d('2026-01-10'))).toBeLessThan(0);
    expect(compareLocal('09:00' as LocalTime, '09:00' as LocalTime)).toBe(0);
  });

  it('formats Albanian calendar dates without engine locale data (F-WEB-01) and equal to full ICU output', () => {
    expect(formatLocalDate(d('2026-12-08'), 'sq', 'full')).toBe('e martë, 8 dhjetor 2026');
    expect(formatLocalDate(d('2026-12-08'), 'sq', 'long')).toBe('8 dhjetor 2026');
    expect(formatLocalDate(d('2026-12-08'), 'sq')).toBe('8 dhj 2026');
    expect(formatLocalDate(d('2005-01-09'), 'sq', 'short')).toBe('9.1.05');
    // Every month and weekday matches Node's full ICU `sq-AL` data, which this Jest runtime ships.
    for (const style of ['full', 'long', 'medium', 'short'] as const) {
      for (let month = 1; month <= 12; month++) {
        for (const day of [1, 9, 17, 28]) {
          const value = d(`2027-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
          const icu = new Intl.DateTimeFormat('sq-AL', { dateStyle: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2027, month - 1, day)));
          expect(formatLocalDate(value, 'sq', style)).toBe(icu);
        }
      }
    }
    // An engine without Albanian data falls back to English; the Albanian text must not depend on it.
    const spy = jest.spyOn(Intl, 'DateTimeFormat');
    try {
      formatLocalDate(d('2026-12-08'), 'sq', 'full');
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  describe('formatInstant portability (P16.07 stabilization S-B)', () => {
    const at = (v: string) => v as Instant;

    it('formats Albanian on a 24-hour clock with the app month names, never "p.d."/"m.d."', () => {
      expect(formatInstant(at('2026-12-06T13:30:00Z'), 'sq', { timeZone: 'Europe/Tirane' })).toBe('6 dhj 2026, 14:30');
      expect(formatInstant(at('2026-12-06T13:30:00Z'), 'sq', { timeZone: 'Europe/Tirane', dateStyle: 'short' })).toBe('6.12.26, 14:30');
      expect(formatInstant(at('2026-12-06T13:30:00Z'), 'sq', { timeZone: 'UTC' })).toBe('6 dhj 2026, 13:30');
      expect(formatInstant(at('2026-12-06T13:30:00Z'), 'sq', { timeZone: 'Europe/Tirane' })).not.toMatch(/p\.d\.|m\.d\./);
    });

    it('keeps English identical to full ICU en-GB output', () => {
      const instants = ['2026-01-01T00:00:00Z', '2026-03-29T00:59:00Z', '2026-07-15T23:45:00+02:00', '2026-12-31T22:59:00Z'];
      for (const v of instants) {
        for (const timeZone of ['UTC', 'Europe/Tirane', 'Europe/Berlin', 'Asia/Tokyo', 'America/New_York']) {
          for (const dateStyle of ['medium', 'short'] as const) {
            const icu = new Intl.DateTimeFormat('en-GB', { dateStyle, timeStyle: 'short', timeZone }).format(new Date(v));
            expect(formatInstant(at(v), 'en', { timeZone, dateStyle })).toBe(icu);
          }
        }
      }
    });

    it('applies DST transitions in the given zone (spring gap and autumn repeat)', () => {
      const tz = { timeZone: 'Europe/Tirane' };
      expect(formatInstant(at('2026-03-29T00:59:00Z'), 'en', tz)).toBe('29 Mar 2026, 01:59');
      expect(formatInstant(at('2026-03-29T01:00:00Z'), 'en', tz)).toBe('29 Mar 2026, 03:00');
      expect(formatInstant(at('2026-10-25T00:30:00Z'), 'sq', tz)).toBe('25 tet 2026, 02:30');
      expect(formatInstant(at('2026-10-25T01:30:00Z'), 'sq', tz)).toBe('25 tet 2026, 02:30');
      // An explicit offset in the input is the same instant as its UTC form.
      expect(formatInstant(at('2026-10-25T02:30:00+01:00'), 'en', tz)).toBe(formatInstant(at('2026-10-25T01:30:00Z'), 'en', tz));
    });

    it('fails closed on invalid input instead of throwing or substituting another zone', () => {
      expect(formatInstant(at('not-a-date'), 'sq', { timeZone: 'UTC' })).toBe('');
      expect(formatInstant(at('2026-12-06T13:30:00Z'), 'en', { timeZone: 'Mars/Olympus' })).toBe('');
      expect(formatInstant(at('not-a-date'), 'en')).toBe('');
    });

    it('never needs Albanian Intl data: only the established en-US zone conversion is used', () => {
      const RealFormat = Intl.DateTimeFormat;
      const locales: unknown[] = [];
      const spy = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((locale?: unknown, opts?: Intl.DateTimeFormatOptions) => {
        locales.push(locale);
        return new RealFormat(locale as string, opts);
      }) as unknown as typeof Intl.DateTimeFormat);
      try {
        expect(formatInstant(at('2026-12-06T13:30:00Z'), 'sq', { timeZone: 'Europe/Tirane' })).toBe('6 dhj 2026, 14:30');
        expect(formatInstant(at('2026-12-06T13:30:00Z'), 'sq', { timeZone: 'UTC', dateStyle: 'short' })).toBe('6.12.26, 13:30');
        expect(locales.every((l) => l === 'en-US')).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });

    it('uses the device zone only when no zone is given', () => {
      const d = new Date('2026-12-06T13:30:00Z');
      const expected = `${d.getDate()} Dec ${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      expect(formatInstant(at('2026-12-06T13:30:00Z'), 'en')).toBe(expected);
    });
  });

  it('formats an instant in an explicit time zone', () => {
    const at = '2026-12-06T23:30:00Z' as Instant;
    expect(formatInstant(at, 'en', { timeZone: 'UTC', timeStyle: 'short' })).toMatch(/23:30|11:30/);
    expect(formatInstant(at, 'en', { timeZone: 'Europe/Tirane', dateStyle: 'short' })).toMatch(/07\/12\/2026|7\/12\/2026/);
  });
});

describe('parseNumberInput', () => {
  it('accepts plain decimals with either separator and applies only given constraints', () => {
    expect(parseNumberInput('12,5')).toEqual({ ok: true, value: 12.5 });
    expect(parseNumberInput('-3')).toEqual({ ok: true, value: -3 });
    expect(parseNumberInput('1.000.000')).toEqual({ ok: false, error: 'number' });
    expect(parseNumberInput('abc')).toEqual({ ok: false, error: 'number' });
    expect(parseNumberInput('2.5', { integer: true })).toEqual({ ok: false, error: 'integer' });
    expect(parseNumberInput('0', { min: 1 })).toEqual({ ok: false, error: 'min' });
    expect(parseNumberInput('101', { max: 100 })).toEqual({ ok: false, error: 'max' });
    expect(parseNumberInput('100000')).toEqual({ ok: true, value: 100000 });
  });
});

function ControlledNumber({ onValue }: { onValue: (v: number | null) => void }) {
  const [value, setValue] = useState<number | null>(null);
  return (
    <>
      <NumericField
        label="Count"
        unit="pcs"
        value={value}
        min={1}
        max={10}
        integer
        onChange={(v) => {
          setValue(v);
          onValue(v);
        }}
        testID="num"
      />
      <TextField label="Reset" value="" onChangeText={() => setValue(5)} testID="reset" />
    </>
  );
}

describe('form fields', () => {
  it('names text fields with their requirement and exposes errors in the hint', async () => {
    await renderWithProviders(
      <>
        <TextField label="Room" value="" onChangeText={() => undefined} required errorText="Enter the room." testID="room" />
        <TextField label="Note" value="" onChangeText={() => undefined} optional testID="note" />
      </>,
    );
    expect(screen.getByTestId('room').props.accessibilityLabel).toBe('Room, required');
    expect(screen.getByTestId('room').props.accessibilityHint).toBe('Error: Enter the room.');
    expect(screen.getByTestId('room-error')).toHaveTextContent('Enter the room.');
    expect(screen.getByTestId('note').props.accessibilityLabel).toBe('Note, optional');
  });

  it('shows disabled and loading states without losing the value', async () => {
    await renderWithProviders(<TextField label="Ward" value="B" onChangeText={() => undefined} disabled loading testID="ward" />);
    expect(screen.getByTestId('ward').props.editable).toBe(false);
    expect(screen.getByTestId('ward').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(screen.getByTestId('ward-loading')).toBeTruthy();
    expect(screen.getByTestId('ward').props.value).toBe('B');
  });

  it('counts characters for multi-line text with a contract maximum and accepts very long text', async () => {
    const long = 'Synthetic note '.repeat(30).trim();
    await renderWithProviders(<MultilineField label="Note" value={long} onChangeText={() => undefined} maxLength={500} testID="m" />);
    expect(screen.getByTestId('m').props.multiline).toBe(true);
    expect(screen.getByTestId('m-count')).toHaveTextContent(`${long.length} of 500 characters`);
  });

  it('emits numbers only when valid and shows the reason after blur', async () => {
    const onValue = jest.fn();
    await renderWithProviders(<ControlledNumber onValue={onValue} />);
    expect(screen.getByTestId('num').props.accessibilityLabel).toBe('Count (pcs)');
    await fireEvent.changeText(screen.getByTestId('num'), '12');
    expect(onValue).not.toHaveBeenCalled();
    expect(screen.queryByTestId('num-error')).toBeNull();
    await fireEvent(screen.getByTestId('num'), 'blur');
    expect(screen.getByTestId('num-error')).toHaveTextContent('The value must be at most 10.');
    await fireEvent.changeText(screen.getByTestId('num'), '7');
    expect(onValue).toHaveBeenLastCalledWith(7);
    expect(screen.queryByTestId('num-error')).toBeNull();
    // A genuine external change replaces the text.
    await fireEvent.changeText(screen.getByTestId('reset'), 'x');
    expect(screen.getByTestId('num').props.value).toBe('5');
  });

  it('enforces date bounds and localises the pattern', async () => {
    const onChange = jest.fn();
    await renderWithProviders(<DateField label="Date" value={null} onChange={onChange} min={d('2026-12-01')} testID="date" />, { locale: 'sq' });
    expect(screen.getByTestId('date').props.placeholder).toBe('DD.MM.YYYY');
    await fireEvent.changeText(screen.getByTestId('date'), '30.11.2026');
    await fireEvent(screen.getByTestId('date'), 'blur');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('date-error')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('date'), '06.12.2026');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-06');
  });

  it('accepts wall-clock time and reports invalid input', async () => {
    const onChange = jest.fn();
    await renderWithProviders(<TimeField label="Start" value={null} onChange={onChange} testID="time" />);
    await fireEvent.changeText(screen.getByTestId('time'), '25:00');
    await fireEvent(screen.getByTestId('time'), 'blur');
    expect(screen.getByTestId('time-error')).toHaveTextContent('Enter a valid time (HH:MM).');
    await fireEvent.changeText(screen.getByTestId('time'), '08:15');
    expect(onChange).toHaveBeenLastCalledWith('08:15');
  });
});

describe('search and select interactions', () => {
  it('submits the current search text explicitly', async () => {
    const onSubmit = jest.fn();
    await renderWithProviders(<SearchField label="Search" value="2.1" onChangeText={jest.fn()} onSubmit={onSubmit} testID="s" />);
    expect(screen.getByTestId('s').props.accessibilityRole).toBe('search');
    await fireEvent(screen.getByTestId('s'), 'submitEditing');
    expect(onSubmit).toHaveBeenCalledWith('2.1');
  });

  it('closing the select sheet changes nothing; a loading select stays closed', async () => {
    const onChange = jest.fn();
    const options = [{ value: 'a', label: 'Ward A' }] as const;
    await renderWithProviders(
      <>
        <SelectField label="Ward" options={options} value={null} onChange={onChange} testID="sel" />
        <SelectField label="Ward" options={options} value={null} onChange={onChange} loading testID="busy" />
      </>,
    );
    await fireEvent.press(screen.getByTestId('sel'));
    await fireEvent.press(screen.getByTestId('sel-sheet-close'));
    expect(screen.queryByTestId('sel-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('busy'));
    expect(screen.queryByTestId('busy-sheet')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('selection controls', () => {
  it('checkbox and switch expose role and state', async () => {
    const onCheck = jest.fn();
    const onSwitch = jest.fn();
    await renderWithProviders(
      <>
        <Checkbox label="I understand" checked={false} onChange={onCheck} testID="cb" />
        <SwitchField label="Notifications" value onChange={onSwitch} testID="sw" />
        <Checkbox label="Locked" checked onChange={onCheck} disabled testID="cb2" />
      </>,
    );
    expect(screen.getByRole('checkbox', { name: /I understand/ }).props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(screen.getByTestId('cb'));
    expect(onCheck).toHaveBeenCalledWith(true);
    expect(screen.getByRole('switch', { name: /Notifications/ })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sw'));
    expect(onSwitch).toHaveBeenCalledWith(false);
    await fireEvent.press(screen.getByTestId('cb2'));
    expect(onCheck).toHaveBeenCalledTimes(1);
  });

  it('radio group has no silent default and reports the choice', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <RadioGroup label="Shift" value={null} onChange={onChange} layout="chips" options={[{ value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }]} testID="shift" />,
    );
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    radios.forEach((r) => expect(r.props.accessibilityState).toMatchObject({ checked: false }));
    await fireEvent.press(screen.getByTestId('shift-night'));
    expect(onChange).toHaveBeenCalledWith('night');
  });

  it('search field clears its text with a labelled button', async () => {
    function Search() {
      const [q, setQ] = useState('ward');
      return <SearchField label="Search" value={q} onChangeText={setQ} testID="search" />;
    }
    await renderWithProviders(<Search />);
    await fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByTestId('search').props.value).toBe('');
    expect(screen.queryByTestId('search-clear')).toBeNull();
  });

  it('select shows the chosen label, flags unknown values and picks from a sheet', async () => {
    const onChange = jest.fn();
    const options = [{ value: 'a', label: 'Ward A' }, { value: 'b', label: 'Ward B' }] as const;
    await renderWithProviders(
      <>
        <SelectField label="Ward" options={options} value={'zz' as 'a'} onChange={onChange} testID="unknown" />
        <SelectField label="Ward" options={options} value={null} onChange={onChange} testID="sel" />
      </>,
    );
    expect(screen.getByTestId('unknown').props.accessibilityValue).toMatchObject({ text: 'Unknown value' });
    await fireEvent.press(screen.getByTestId('sel'));
    await fireEvent.press(screen.getByTestId('sel-options-b'));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
