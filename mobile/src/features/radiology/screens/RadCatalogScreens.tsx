/**
 * Radiology catalog administration and the immutable revision (P16.08-D).
 *
 *  - Configure: one type per (department, code). The command carries the
 *    TYPE version: a listed type's version is the returned catalog value;
 *    a new code is configured with version 0 (no type exists yet). The
 *    contract has no read of an INACTIVE type or of a type without a
 *    published revision, so those are never listed and their version is not
 *    readable (RADIOLOGY_LIFECYCLE.md § Open questions / contract gaps).
 *  - Publish: an immutable revision (label, modality, duration, the
 *    canonical equipment category–capability pair, specialization, study
 *    requirement and up to 32 preparation requirements). Nothing is
 *    pre-selected; the backend checks the equipment catalog and the
 *    specialization.
 *  - The revision screen shows the published definition exactly as returned.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Button } from '@/design-system/components/Button';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { radiologyScreens } from '../radiology-access';
import { useRadiologyApi, type RadiologyAction, type RequirementDraft, type RevisionDraft } from '../radiology-api';
import {
  CODE_PATTERN,
  DURATION_MAX,
  DURATION_MIN,
  EQUIPMENT_CAPABILITIES,
  EQUIPMENT_CATEGORIES,
  LABEL_MAX,
  MODALITIES,
  REQUIREMENTS_MAX,
  VALIDITY_MAX,
  VALIDITY_MIN,
  type CatalogEntry,
  type EquipmentCapability,
  type EquipmentCategory,
  type Modality,
  type Revision,
} from '../radiology-contracts';
import { radRef, wholeNumber } from '../radiology-presentation';
import { CatalogRowView } from './RadHomeScreens';
import { confirmOf, RadFrame, RadRunner, RadScreen, Rules, trimmedUuid, uuidError, type RadiologyNav } from './RadShared';

type Choice = CommandChoice<RadiologyAction>;
type Props = { readonly nav: RadiologyNav };
type YesNo = 'yes' | 'no';
const yesNo = (t: (k: TranslationKey) => string) => [
  { value: 'yes' as const, label: t('em.yes') },
  { value: 'no' as const, label: t('em.no') },
];
/** The type a revision is published for, with the TYPE version as last known. */
type TypeTarget = { readonly typeId: string; readonly code: string; readonly version: number; readonly listed: boolean };

// ---------------------------------------------------------------- administration

export function RadCatalogAdminScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = radiologyScreens(p).catalogAdmin;
  return (
    <RadScreen nav={nav} allowed={allowed} title={t('rad.admin.title')} subtitle={t('rad.admin.scope')} testID="screen-rad-admin">
      {allowed ? <AdminBody nav={nav} /> : null}
    </RadScreen>
  );
}

function AdminBody({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  const [department, setDepartment] = useState('');
  const [token, setToken] = useState(0);
  const [target, setTarget] = useState<TypeTarget | null>(null);
  const departmentId = trimmedUuid(department);
  const refresh = () => {
    setToken((x) => x + 1);
    setTarget(null);
  };
  return (
    <View style={{ gap: 16 }}>
      <TextField
        label={t('rad.form.radiologyDepartmentId')}
        value={department}
        onChangeText={(x) => {
          setDepartment(x);
          setTarget(null);
        }}
        maxLength={36}
        errorText={uuidError(t, department)}
        testID="rad-admin-department"
      />
      <Caption testID="rad-admin-no-discovery">{t('rad.catalog.noDiscovery')}</Caption>
      <Rules keys={['rad.rule.catalogUnique', 'rad.rule.catalogInactiveUnreadable', 'rad.rule.revisionImmutable']} testID="rad-admin-rules" />
      {departmentId ? (
        <View style={{ gap: 16 }}>
          {canOp(p, 'configureExaminationRadiology') ? <ConfigureNew departmentId={departmentId} onConfigured={(typeId, code) => setTarget({ typeId, code, version: 0, listed: false })} /> : null}
          {target && canOp(p, 'publishExaminationRadiology') ? <PublishForm key={`${target.typeId}|${target.version}`} target={target} onChanged={refresh} /> : null}
          <SectionHeader title={t('rad.admin.activeTitle')} description={t('rad.admin.activeHint')} />
          <EmPagedList<CatalogEntry>
            fetchPage={api.catalogPage(departmentId)}
            getKey={(c) => c.typeId}
            queryKey={`rad-admin-catalog|${departmentId}|${token}`}
            renderItem={(c) => <AdminRow nav={nav} c={c} departmentId={departmentId} onPublish={() => setTarget({ typeId: c.typeId, code: c.code, version: c.version, listed: true })} onChanged={refresh} />}
            emptyTitle={t('rad.catalog.emptyTitle')}
            emptyBody={t('rad.catalog.emptyBody')}
            testID="rad-admin-catalog"
          />
        </View>
      ) : null}
    </View>
  );
}

function AdminRow({ nav, c, departmentId, onPublish, onChanged }: { readonly nav: RadiologyNav; readonly c: CatalogEntry; readonly departmentId: string; readonly onPublish: () => void; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const choices: Choice[] = canOp(p, 'configureExaminationRadiology')
    ? [{ action: { kind: 'configureType', departmentId, version: c.version, code: c.code, active: false }, labelKey: 'rad.cmd.deactivate', primary: false, confirm: confirmOf('deactivate'), testID: `rad-cmd-deactivate-${c.typeId}` }]
    : [];
  return (
    <View style={{ gap: 8 }} testID={`rad-admin-row-${c.typeId}`}>
      <CatalogRowView c={c} onPress={radiologyScreens(p).revision ? () => nav.revision(c.revisionId) : undefined} />
      <Caption testID={`rad-admin-version-${c.typeId}`}>{t('rad.admin.typeVersion', { version: String(c.version) })}</Caption>
      {canOp(p, 'publishExaminationRadiology') ? <Button label={t('rad.admin.publishFor', { code: c.code })} variant="secondary" onPress={onPublish} testID={`rad-admin-publish-${c.typeId}`} /> : null}
      {choices.length > 0 ? <RadRunner runnerKey={`${c.typeId}|${c.version}`} choices={choices} onChanged={onChanged} testID={`rad-admin-actions-${c.typeId}`} /> : null}
    </View>
  );
}

function ConfigureNew({ departmentId, onConfigured }: { readonly departmentId: string; readonly onConfigured: (typeId: string, code: string) => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [active, setActive] = useState<YesNo | null>(null);
  const c = code.trim();
  const codeOk = CODE_PATTERN.test(c);
  const choices: Choice[] =
    codeOk && active !== null
      ? [{ action: { kind: 'configureType', departmentId, version: 0, code: c, active: active === 'yes' }, labelKey: 'rad.cmd.configureType', primary: true, confirm: null, testID: 'rad-cmd-configure' }]
      : [];
  return (
    <View style={{ gap: 8 }} testID="rad-configure-form">
      <SectionHeader title={t('rad.admin.configureTitle')} description={t('rad.admin.configureHint')} />
      <TextField label={t('rad.form.typeCode')} value={code} onChangeText={(x) => setCode(x.toUpperCase())} maxLength={24} errorText={c === '' || codeOk ? undefined : t('rad.form.codeInvalid')} testID="rad-configure-code" />
      <RadioGroup<YesNo> label={t('rad.form.active')} layout="chips" options={yesNo(t)} value={active} onChange={setActive} requirement="required" testID="rad-configure-active" />
      <Caption testID="rad-configure-version-zero">{t('rad.admin.newVersionZero')}</Caption>
      {choices.length > 0 ? <RadRunner runnerKey={`${departmentId}|${c}|${active ?? ''}`} choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => onConfigured(r.id, c)} testID="rad-configure-actions" /> : null}
    </View>
  );
}

function PublishForm({ target, onChanged }: { readonly target: TypeTarget; readonly onChanged: () => void }) {
  const { t } = useI18n();
  // Nothing is pre-selected: every published field is an explicit entry.
  const [label, setLabel] = useState('');
  const [modality, setModality] = useState<Modality | null>(null);
  const [duration, setDuration] = useState('');
  const [category, setCategory] = useState<EquipmentCategory | null>(null);
  const [capability, setCapability] = useState<EquipmentCapability | null>(null);
  const [specialization, setSpecialization] = useState('');
  const [study, setStudy] = useState<YesNo | null>(null);
  const [requirements, setRequirements] = useState<RequirementDraft[]>([]);
  const [rCode, setRCode] = useState('');
  const [rLabel, setRLabel] = useState('');
  const [rRequired, setRRequired] = useState<YesNo | null>(null);
  const [rValidity, setRValidity] = useState('');
  const l = label.trim();
  const labelOk = l !== '' && [...l].length <= LABEL_MAX;
  const durationSeconds = wholeNumber(duration, DURATION_MIN, DURATION_MAX);
  const specializationId = trimmedUuid(specialization);
  const rc = rCode.trim();
  const rl = rLabel.trim();
  const validity = rValidity.trim() === '' ? null : wholeNumber(rValidity, VALIDITY_MIN, VALIDITY_MAX);
  const rCodeOk = CODE_PATTERN.test(rc) && !requirements.some((x) => x.code === rc);
  const rLabelOk = rl !== '' && [...rl].length <= LABEL_MAX;
  const rValidityOk = rValidity.trim() === '' || validity !== null;
  const addRequirement = () => {
    setRequirements([...requirements, { code: rc, label: rl, required: rRequired === 'yes', validityMinutes: validity }]);
    setRCode('');
    setRLabel('');
    setRRequired(null);
    setRValidity('');
  };
  const draft: RevisionDraft | null =
    labelOk && modality && durationSeconds !== null && category && capability && specializationId && study
      ? { label: l, modality, durationSeconds, equipmentCategory: category, equipmentCapability: capability, specializationId, requiresStudy: study === 'yes', requirements }
      : null;
  const choices: Choice[] = draft
    ? [{ action: { kind: 'publishRevision', typeId: target.typeId, version: target.version, draft }, labelKey: 'rad.cmd.publishRevision', primary: true, confirm: confirmOf('publishRevision'), testID: 'rad-cmd-publish' }]
    : [];
  return (
    <View style={{ gap: 8 }} testID="rad-publish-form">
      <SectionHeader title={t('rad.admin.publishTitle', { code: target.code })} description={t('rad.admin.publishHint', { version: String(target.version) })} />
      {!target.listed ? <InlineMessage tone="info" message={t('rad.admin.newTypeVersion')} testID="rad-publish-new-type" /> : null}
      <TextField label={t('rad.form.label')} value={label} onChangeText={setLabel} maxLength={LABEL_MAX} testID="rad-publish-label" />
      <RadioGroup<Modality> label={t('rad.form.modality')} layout="chips" options={MODALITIES.map((x) => ({ value: x, label: t(`rad.modality.${x}` as TranslationKey) }))} value={modality} onChange={setModality} requirement="required" testID="rad-publish-modality" />
      <TextField
        label={t('rad.form.durationSeconds')}
        value={duration}
        onChangeText={setDuration}
        maxLength={5}
        keyboardType="number-pad"
        errorText={duration.trim() === '' || durationSeconds !== null ? undefined : t('rad.form.durationInvalid', { max: String(DURATION_MAX) })}
        testID="rad-publish-duration"
      />
      <RadioGroup<EquipmentCategory> label={t('rad.form.equipmentCategory')} layout="chips" options={EQUIPMENT_CATEGORIES.map((x) => ({ value: x, label: x }))} value={category} onChange={setCategory} requirement="required" testID="rad-publish-category" />
      <RadioGroup<EquipmentCapability> label={t('rad.form.equipmentCapability')} layout="chips" options={EQUIPMENT_CAPABILITIES.map((x) => ({ value: x, label: x }))} value={capability} onChange={setCapability} requirement="required" testID="rad-publish-capability" />
      <TextField label={t('rad.form.specializationId')} value={specialization} onChangeText={setSpecialization} maxLength={36} errorText={uuidError(t, specialization)} testID="rad-publish-specialization" />
      <RadioGroup<YesNo> label={t('rad.form.requiresStudy')} layout="chips" options={yesNo(t)} value={study} onChange={setStudy} requirement="required" testID="rad-publish-study" />
      <SectionHeader title={t('rad.admin.requirementsTitle')} description={t('rad.admin.requirementsHint', { max: String(REQUIREMENTS_MAX) })} />
      {requirements.map((x) => (
        <Caption key={x.code} testID={`rad-publish-requirement-${x.code}`}>
          {t(x.required ? 'rad.admin.requirementRequired' : 'rad.admin.requirementOptional', {
            code: x.code,
            label: x.label,
            validity: x.validityMinutes === null ? t('rad.requirement.noValidity') : t('rad.requirement.validity', { minutes: String(x.validityMinutes) }),
          })}
        </Caption>
      ))}
      <TextField label={t('rad.form.requirementCode')} value={rCode} onChangeText={(x) => setRCode(x.toUpperCase())} maxLength={24} errorText={rc === '' || rCodeOk ? undefined : t('rad.form.codeInvalid')} testID="rad-publish-req-code" />
      <TextField label={t('rad.form.requirementLabel')} value={rLabel} onChangeText={setRLabel} maxLength={LABEL_MAX} testID="rad-publish-req-label" />
      <RadioGroup<YesNo> label={t('rad.form.requirementRequired')} layout="chips" options={yesNo(t)} value={rRequired} onChange={setRRequired} testID="rad-publish-req-required" />
      <TextField
        label={t('rad.form.validityMinutes')}
        value={rValidity}
        onChangeText={setRValidity}
        optional
        maxLength={5}
        keyboardType="number-pad"
        errorText={rValidityOk ? undefined : t('rad.form.validityInvalid', { max: String(VALIDITY_MAX) })}
        testID="rad-publish-req-validity"
      />
      <Button
        label={t('rad.admin.addRequirement')}
        variant="secondary"
        disabled={!rCodeOk || !rLabelOk || rRequired === null || !rValidityOk || requirements.length >= REQUIREMENTS_MAX}
        onPress={addRequirement}
        testID="rad-publish-req-add"
      />
      <Rules keys={['rad.rule.equipmentPair', 'rad.rule.specializationRevision']} testID="rad-publish-rules" />
      {choices.length > 0 ? <RadRunner runnerKey={`${target.typeId}|${target.version}|${JSON.stringify(draft)}`} choices={choices} onChanged={onChanged} testID="rad-publish-actions" /> : <Caption testID="rad-publish-incomplete">{t('rad.admin.publishIncomplete')}</Caption>}
    </View>
  );
}

// ---------------------------------------------------------------- one revision

export function RadRevisionScreen({ nav, revisionId }: Props & { readonly revisionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[revisionId]} screen="revision" title={t('rad.revision.title')} subtitle={t('rad.revision.scope')} testID="screen-rad-revision">
      {([id]) => <RevisionBody key={id} revisionId={id} />}
    </RadFrame>
  );
}

function RevisionBody({ revisionId }: { readonly revisionId: string }) {
  const { t } = useI18n();
  const api = useRadiologyApi();
  const view = useApiResource<Revision>(`rad-revision|${revisionId}`, () => api.revision(revisionId));
  return (
    <ResourceStates view={view} testID="rad-revision" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('rad.revision.notFound')} testID="rad-revision-not-found" />}>
      {(r) => <RevisionCard r={r} testID="rad-revision-card" />}
    </ResourceStates>
  );
}

export function RevisionCard({ r, testID }: { readonly r: Revision; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('rad.catalog.rowTitle', { code: r.code, label: r.label })} icon="filter" testID={testID}>
      <View style={{ gap: 8 }}>
        <DetailList
          items={[
            { label: t('rad.revision.number'), value: String(r.revision) },
            { label: t('rad.revision.modality'), value: t(`rad.modality.${r.modality}` as TranslationKey) },
            { label: t('rad.revision.duration'), value: t('rad.duration.seconds', { seconds: String(r.durationSeconds) }) },
            { label: t('rad.revision.equipment'), value: t('rad.revision.equipmentValue', { category: r.equipmentCategory, capability: r.equipmentCapability }) },
            { label: t('rad.revision.specialization'), value: radRef(r.specializationId) },
            { label: t('rad.revision.study'), value: t(r.requiresStudy ? 'rad.catalog.studyRequired' : 'rad.catalog.studyNotRequired') },
            { label: t('rad.revision.department'), value: radRef(r.departmentId) },
            { label: t('rad.revision.published'), value: exact(r.publishedAt) },
          ]}
        />
        <SectionHeader title={t('rad.revision.requirementsTitle')} />
        {r.requirements.length === 0 ? <Caption testID={`${testID}-no-requirements`}>{t('rad.revision.noRequirements')}</Caption> : null}
        {r.requirements.length > 0 ? (
          <View testID={`${testID}-requirements`}>
            <DetailList
              items={r.requirements.map((q) => ({
                label: t('rad.requirement.label', { code: q.code, label: q.label }),
                value: t(q.required ? 'rad.requirement.requiredValue' : 'rad.requirement.optionalValue', {
                  validity: q.validityMinutes === null ? t('rad.requirement.noValidity') : t('rad.requirement.validity', { minutes: String(q.validityMinutes) }),
                }),
              }))}
            />
          </View>
        ) : null}
      </View>
    </InfoCard>
  );
}
