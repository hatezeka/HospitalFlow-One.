/**
 * Location and ETA presentation shared by the emergency areas (P16.07-B;
 * reused by Dispatch, P16.07-C, and the Emergency Team, P16.07-D). Attributed TEXT only: no map,
 * no routing, no geofencing, no external service. Rules in `em-location.ts`
 * and docs/p16-07/LOCATION_AND_ETA_SEMANTICS.md.
 */
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { useI18n } from '@/localization/LocalizationProvider';

import { Caption, useExactTimeText } from './EmergencyShared';
import { accuracyMetres, coordinateText, etaView, positionState, receiptDelaySeconds, type EtaFacts, type PositionFacts } from './em-location';

/**
 * The effective position as the server returned it: missing, stale or
 * current (the server's `stale`), with source, measurement time, receipt
 * time and GPS accuracy (measurement uncertainty, not a distance).
 */
export function PositionStateCard({ position, sourceLabel, testID }: { readonly position: PositionFacts | null; readonly sourceLabel: string; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const state = positionState(position);
  if (state.kind === 'missing') {
    return (
      <View style={{ gap: 8 }} testID={testID}>
        <InlineMessage tone="info" message={t('em.position.missing')} testID={`${testID}-missing`} />
      </View>
    );
  }
  const p = state.position;
  const delay = p.receivedAt ? receiptDelaySeconds(p.measuredAt, p.receivedAt) : null;
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <InfoCard
        title={t('em.position.title')}
        status={state.kind === 'stale' ? { label: t('em.position.stale'), tone: 'warning' } : { label: t('em.position.current'), tone: 'info' }}
        icon="ambulance"
        testID={`${testID}-${state.kind}`}>
        <DetailList
          items={[
            { label: t('em.position.reported'), value: coordinateText(p.latitude, p.longitude) },
            { label: t('em.position.source'), value: sourceLabel },
            { label: t('em.position.measuredAt'), value: exact(p.measuredAt) },
            { label: t('em.position.receivedAt'), value: p.receivedAt ? exact(p.receivedAt) : t('em.position.receivedNotPublished') },
            ...(p.receivedAt ? [{ label: t('em.position.delay'), value: delay === null ? t('em.position.delayUnknown') : t('em.position.delayValue', { seconds: delay }) }] : []),
            { label: t('em.position.accuracy'), value: t('em.position.accuracyValue', { metres: accuracyMetres(p.accuracyMeters) }) },
          ]}
        />
      </InfoCard>
      {state.kind === 'stale' ? <InlineMessage tone="warning" message={t('em.position.staleHint')} testID={`${testID}-stale-hint`} /> : null}
      <Caption>{t('em.position.accuracyNote')}</Caption>
    </View>
  );
}

/** One trajectory observation: coordinates, measurement and receipt time, accuracy. */
export function ObservationRow({
  latitude,
  longitude,
  accuracyMeters,
  measuredAt,
  receivedAt,
  testID,
}: {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracyMeters: number;
  readonly measuredAt: Instant;
  readonly receivedAt: Instant;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('em.trajectory.rowTitle', { measured: exact(measuredAt) })}
      subtitle={t('em.trajectory.rowSubtitle', { coordinates: coordinateText(latitude, longitude), received: exact(receivedAt), metres: accuracyMetres(accuracyMeters) })}
      icon="history"
      testID={testID}
    />
  );
}

/**
 * The ETA exactly as the server holds it: always with its source, the time
 * the estimate was made and its uncertainty ("not reported" when absent),
 * and always marked as an estimate, never a guarantee.
 */
export function EtaSummary({ facts, testID }: { readonly facts: EtaFacts | null; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const view = etaView(facts);
  if (view.kind === 'unavailable') {
    return (
      <View style={{ gap: 8 }} testID={testID}>
        <InlineMessage tone="info" message={t('em.eta.unavailable')} testID={`${testID}-unavailable`} />
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <InfoCard
        title={t('em.eta.title')}
        status={view.kind === 'stale' ? { label: t('em.eta.stale'), tone: 'warning' } : { label: t('em.eta.current'), tone: 'info' }}
        icon="clock"
        testID={`${testID}-${view.kind}`}>
        <DetailList
          items={[
            { label: t('em.eta.estimate'), value: exact(view.arrivalEstimate) },
            { label: t('em.eta.source'), value: t(`em.eta.source.${view.source}`) },
            { label: t('em.eta.estimatedAt'), value: exact(view.estimatedAt) },
            { label: t('em.eta.uncertainty'), value: view.uncertaintyMinutes === null ? t('em.eta.uncertaintyNone') : t('em.eta.uncertaintyValue', { minutes: view.uncertaintyMinutes }) },
          ]}
        />
      </InfoCard>
      {view.kind === 'stale' ? <InlineMessage tone="warning" message={t('em.eta.staleHint')} testID={`${testID}-stale-hint`} /> : null}
      <Caption testID={`${testID}-not-guarantee`}>{t('em.eta.notGuarantee')}</Caption>
    </View>
  );
}

/**
 * The receiving tracking ETA (P16.07-D) exactly as returned: estimate, its
 * source AS RETURNED and its uncertainty. That read publishes neither the
 * time the estimate was made nor a freshness verdict, so none is shown or
 * derived; it is always an estimate, never a guarantee.
 */
export function TrackingEtaSummary({
  eta,
  testID,
}: {
  readonly eta: { readonly estimatedArrival: Instant; readonly source: string; readonly uncertaintySeconds: number | null } | null;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  if (!eta) {
    return (
      <View style={{ gap: 8 }} testID={testID}>
        <InlineMessage tone="info" message={t('em.eta.unavailable')} testID={`${testID}-unavailable`} />
      </View>
    );
  }
  const minutes = eta.uncertaintySeconds === null ? null : Math.max(1, Math.round(eta.uncertaintySeconds / 60));
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <InfoCard title={t('em.eta.title')} status={{ label: t('em.eta.reported'), tone: 'info' }} icon="clock" testID={`${testID}-reported`}>
        <DetailList
          items={[
            { label: t('em.eta.estimate'), value: exact(eta.estimatedArrival) },
            { label: t('em.eta.source'), value: eta.source === 'CREW_ESTIMATE' ? t('em.eta.source.CREW_ESTIMATE') : eta.source },
            { label: t('em.eta.estimatedAt'), value: t('em.eta.estimatedAtNotPublished') },
            { label: t('em.eta.uncertainty'), value: minutes === null ? t('em.eta.uncertaintyNone') : t('em.eta.uncertaintyValue', { minutes }) },
          ]}
        />
      </InfoCard>
      <Caption testID={`${testID}-not-guarantee`}>{t('em.eta.notGuarantee')}</Caption>
    </View>
  );
}
