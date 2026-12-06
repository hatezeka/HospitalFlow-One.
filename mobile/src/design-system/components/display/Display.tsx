import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../../theme/ThemeProvider';
import type { FeedbackTone } from '../../tokens/semantic-colors';
import { AppText } from '../AppText';
import { Card } from '../Card';
import { Icon, type IconName } from '../Icon';
import { StatusBadge } from '../StatusBadge';
import { formatInstant, type Instant } from '../forms/date-time-values';

/** A status that a feature has already mapped from a backend value to presentation. */
export type PresentedStatus = { readonly label: string; readonly tone: FeedbackTone };

// ---------------------------------------------------------------- InfoCard

export function InfoCard({ title, subtitle, status, icon, children, footer, testID }: {
  readonly title: string;
  readonly subtitle?: string;
  readonly status?: PresentedStatus;
  readonly icon?: IconName;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  return (
    <Card testID={testID}>
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start' }}>
        {icon ? (
          <View style={{ paddingTop: 2 }}>
            <Icon name={icon} size="lg" color={theme.colors.brand.primary} />
          </View>
        ) : null}
        <View style={{ flex: 1, gap: theme.spacing.xxs }}>
          <AppText variant="heading" accessibilityRole="header">
            {title}
          </AppText>
          {subtitle ? <AppText tone="secondary">{subtitle}</AppText> : null}
        </View>
      </View>
      {status ? <StatusBadge kind="feedback" tone={status.tone} label={status.label} /> : null}
      {children}
      {footer}
    </Card>
  );
}

// ---------------------------------------------------------------- SummaryMetric

/**
 * One figure with its label, read as one phrase ("Open requests: 12").
 * The value is shown exactly as provided: the component computes nothing.
 */
export function SummaryMetric({ label, value, unit, caption, tone = 'neutral', testID }: {
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly caption?: string;
  readonly tone?: FeedbackTone;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const colors = theme.colors.feedback[tone];
  const spoken = [`${label}: ${value}${unit ? ` ${unit}` : ''}`, caption].filter(Boolean).join('. ');
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={spoken}
      style={{
        flexGrow: 1,
        flexBasis: 140,
        gap: theme.spacing.xxs,
        padding: theme.spacing.md,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderTopWidth: 4,
        borderColor: theme.colors.border.subtle,
        borderTopColor: colors.border,
        backgroundColor: theme.colors.background.surfaceRaised,
      }}>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
      <AppText variant="title">
        {value}
        {unit ? <AppText variant="body" tone="secondary">{` ${unit}`}</AppText> : null}
      </AppText>
      {caption ? (
        <AppText variant="caption" tone="tertiary">
          {caption}
        </AppText>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- Key/value

export function DetailRow({ label, value, testID }: { readonly label: string; readonly value: string | null | undefined; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const shown = value === null || value === undefined || value === '' ? t('display.notProvided') : value;
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${label}: ${shown}`}
      style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: theme.spacing.md, rowGap: theme.spacing.xxs, paddingVertical: theme.spacing.xs }}>
      <AppText variant="label" tone="secondary" style={{ flexShrink: 1 }}>
        {label}
      </AppText>
      <AppText style={{ flex: 1 }} tone={shown === value ? 'primary' : 'tertiary'}>
        {shown}
      </AppText>
    </View>
  );
}

export function DetailList({ items, testID }: { readonly items: readonly { readonly label: string; readonly value: string | null | undefined }[]; readonly testID?: string }) {
  const theme = useAppTheme();
  return (
    <View testID={testID} style={{ borderTopWidth: 1, borderColor: theme.colors.border.subtle }}>
      {items.map((item) => (
        <View key={item.label} style={{ borderBottomWidth: 1, borderColor: theme.colors.border.subtle }}>
          <DetailRow label={item.label} value={item.value} />
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- Profile

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length === 0 ? '?' : parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

/**
 * Person summary: initials (no photograph), name and role lines. Contact
 * details are intentionally not part of this component.
 */
export function ProfileSummary({ name, roleLabel, detail, badge, testID }: {
  readonly name: string;
  readonly roleLabel?: string;
  readonly detail?: string;
  readonly badge?: PresentedStatus;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', gap: theme.spacing.md, alignItems: 'center' }}>
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.action.secondaryBg }}>
        <AppText variant="label" tone="primary">
          {initialsOf(name)}
        </AppText>
      </View>
      <View style={{ flex: 1, gap: theme.spacing.xxs }}>
        <AppText variant="bodyStrong">{name}</AppText>
        {roleLabel ? <AppText tone="secondary">{roleLabel}</AppText> : null}
        {detail ? (
          <AppText variant="caption" tone="tertiary">
            {detail}
          </AppText>
        ) : null}
        {badge ? <StatusBadge kind="feedback" tone={badge.tone} label={badge.label} /> : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Timeline / activity

export type TimelineEntry = {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  /** Authoritative event time (timezone-aware). Omitted for entries that have not happened. */
  readonly at?: Instant;
  readonly tone?: FeedbackTone;
  /** `done` = recorded by the server; `current` = in progress; `upcoming` = expected, not happened. */
  readonly state: 'done' | 'current' | 'upcoming';
};

const TIMELINE_ICON: Readonly<Record<TimelineEntry['state'], IconName>> = { done: 'success', current: 'pending', upcoming: 'neutral' };

/**
 * Vertical history/progress timeline. Each entry is announced with its state
 * word, so state is not conveyed by colour or icon alone. Times are shown in
 * the given IANA zone (the hospital's), or the device zone.
 */
export function Timeline({ entries, timeZone, testID }: { readonly entries: readonly TimelineEntry[]; readonly timeZone?: string; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t, locale } = useI18n();
  return (
    <View testID={testID} accessibilityRole="list">
      {entries.map((entry, index) => {
        const tone = entry.tone ?? (entry.state === 'done' ? 'success' : entry.state === 'current' ? 'info' : 'neutral');
        const color = theme.colors.feedback[tone].fg;
        const time = entry.at ? formatInstant(entry.at, locale, { timeZone }) : undefined;
        const stateWord = t(`timeline.${entry.state}`);
        const spoken = [stateWord, entry.title, entry.description, time].filter(Boolean).join(', ');
        return (
          <View key={entry.id} accessible accessibilityLabel={spoken} testID={testID ? `${testID}-${entry.id}` : undefined} style={{ flexDirection: 'row', gap: theme.spacing.md }}>
            <View style={{ alignItems: 'center', width: 24 }}>
              <Icon name={TIMELINE_ICON[entry.state]} size="lg" color={color} />
              {index < entries.length - 1 ? (
                <View style={{ flex: 1, width: 2, minHeight: theme.spacing.lg, backgroundColor: entry.state === 'done' ? color : theme.colors.border.default }} />
              ) : null}
            </View>
            <View style={{ flex: 1, paddingBottom: theme.spacing.lg, gap: theme.spacing.xxs }}>
              <AppText variant="overline" tone="secondary">
                {stateWord.toUpperCase()}
              </AppText>
              <AppText variant="bodyStrong" tone={entry.state === 'upcoming' ? 'secondary' : 'primary'}>
                {entry.title}
              </AppText>
              {entry.description ? <AppText tone="secondary">{entry.description}</AppText> : null}
              {time ? (
                <AppText variant="caption" tone="tertiary">
                  {time}
                </AppText>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** One entry of an activity/audit history ("who did what, when"). */
export function ActivityItem({ actor, action, at, timeZone, tone = 'neutral', testID }: {
  readonly actor: string;
  readonly action: string;
  readonly at: Instant;
  readonly timeZone?: string;
  readonly tone?: FeedbackTone;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { locale } = useI18n();
  const time = formatInstant(at, locale, { timeZone });
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${actor}, ${action}, ${time}`}
      style={{ flexDirection: 'row', gap: theme.spacing.md, paddingVertical: theme.spacing.sm }}>
      <Icon name="history" size="md" color={theme.colors.feedback[tone].fg} />
      <View style={{ flex: 1, gap: theme.spacing.xxs }}>
        <AppText>
          <AppText variant="bodyStrong">{actor}</AppText>
          {` ${action}`}
        </AppText>
        <AppText variant="caption" tone="tertiary">
          {time}
        </AppText>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Progress / checklist

/**
 * Determinate progress of countable work ("3 of 5 tasks"). Both numbers come
 * from the authoritative source; the component only presents them.
 */
export function ProgressIndicator({ label, completed, total, testID }: {
  readonly label: string;
  readonly completed: number;
  readonly total: number;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const safeTotal = Math.max(0, Math.floor(total));
  const safeDone = Math.min(Math.max(0, Math.floor(completed)), safeTotal);
  const ratio = safeTotal === 0 ? 0 : safeDone / safeTotal;
  const text = t('display.progress', { completed: safeDone, total: safeTotal });
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: safeTotal, now: safeDone, text }}
      style={{ gap: theme.spacing.xs }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        <AppText variant="label">{label}</AppText>
        <AppText variant="label" tone="secondary">
          {text}
        </AppText>
      </View>
      <View style={{ height: 8, borderRadius: theme.radius.pill, backgroundColor: theme.colors.background.surfaceSunken, borderWidth: 1, borderColor: theme.colors.border.default, overflow: 'hidden' }}>
        <View testID={testID ? `${testID}-bar` : undefined} style={{ width: `${Math.round(ratio * 100)}%`, height: '100%', backgroundColor: theme.colors.brand.primary }} />
      </View>
    </View>
  );
}

export type ChecklistItem = { readonly id: string; readonly label: string; readonly done: boolean; readonly detail?: string };

/** Read-only checklist presentation. Completion is shown by icon AND text ("Done"/"Not done"). */
export function Checklist({ title, items, testID }: { readonly title?: string; readonly items: readonly ChecklistItem[]; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <View testID={testID} style={{ gap: theme.spacing.xs }}>
      {title ? (
        <AppText variant="label" accessibilityRole="header">
          {title}
        </AppText>
      ) : null}
      <View accessibilityRole="list">
        {items.map((item) => {
          const state = item.done ? t('display.done') : t('display.notDone');
          return (
            <View
              key={item.id}
              accessible
              accessibilityLabel={`${item.label}, ${state}`}
              style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start', paddingVertical: theme.spacing.xs }}>
              <Icon name={item.done ? 'checkboxOn' : 'checkboxOff'} size="md" color={item.done ? theme.colors.feedback.success.fg : theme.colors.text.secondary} />
              <View style={{ flex: 1 }}>
                <AppText tone={item.done ? 'primary' : 'secondary'}>{item.label}</AppText>
                {item.detail ? (
                  <AppText variant="caption" tone="tertiary">
                    {item.detail}
                  </AppText>
                ) : null}
              </View>
              <AppText variant="caption" tone={item.done ? 'success' : 'tertiary'} importantForAccessibility="no" accessibilityElementsHidden>
                {state}
              </AppText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Expandable

/** Disclosure section with `expanded` state for assistive technology. */
export function ExpandableSection({ title, summary, children, initiallyExpanded = false, testID }: {
  readonly title: string;
  readonly summary?: string;
  readonly children: ReactNode;
  readonly initiallyExpanded?: boolean;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const [expanded, setExpanded] = useState(initiallyExpanded);
  return (
    <View testID={testID} style={{ borderWidth: 1, borderColor: theme.colors.border.subtle, borderRadius: theme.radius.md }}>
      <Pressable
        testID={testID ? `${testID}-toggle` : undefined}
        onPress={() => setExpanded((e) => !e)}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={summary}
        accessibilityState={{ expanded }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: theme.touchTarget.minimum, paddingHorizontal: theme.spacing.md }}>
        <View style={{ flex: 1, paddingVertical: theme.spacing.sm }}>
          <AppText variant="bodyStrong">{title}</AppText>
          {summary ? (
            <AppText variant="caption" tone="secondary">
              {summary}
            </AppText>
          ) : null}
        </View>
        <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size="md" />
      </Pressable>
      {expanded ? <View style={{ paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.md, gap: theme.spacing.sm }}>{children}</View> : null}
    </View>
  );
}
