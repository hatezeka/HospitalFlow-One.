import { useRouter } from 'expo-router';

import { PrimaryButton } from '@/design-system/components/Button';
import { Screen } from '@/design-system/components/Screen';
import { useI18n } from '@/localization/LocalizationProvider';
import { ScreenTitle } from '@/navigation/screens/shared';

export default function NotFound() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <Screen testID="screen-not-found">
      <ScreenTitle title={t('notFound.title')} subtitle={t('notFound.body')} />
      <PrimaryButton label={t('nav.home')} onPress={() => router.replace('/')} />
    </Screen>
  );
}
