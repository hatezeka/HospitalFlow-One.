import { Redirect, useLocalSearchParams } from 'expo-router';

import { kodiIVendit } from '../../features/lokacionet/api';

/**
 * Link-u `hospitalflow://vend/<kodi>`: QR-ja e deres e hapur me kameren e telefonit.
 * Mbart vetem kodin publik te rastesishem; arritja verifikohet nga serveri pas hyrjes.
 */
export default function LinkuIVendit() {
  const { kodi } = useLocalSearchParams<{ kodi?: string }>();
  const vend = kodiIVendit(kodi);
  return <Redirect href={vend ? { pathname: '/', params: { vend } } : '/'} />;
}
