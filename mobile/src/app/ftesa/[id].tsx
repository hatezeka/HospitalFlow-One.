import { Redirect, useLocalSearchParams } from 'expo-router';

import { eshteUuid } from '../../features/lokacionet/api';

/**
 * Link-u `hospitalflow://ftesa/<id>`: mbart vetem id-ne opake te ftesës.
 * Kalon te ekrani kryesor; aty kerkohet sesioni dhe serveri vendos nese
 * perdoruesi eshte marresi. Cdo vlere tjeter injorohet.
 */
export default function LinkuIFteses() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <Redirect href={eshteUuid(id) ? { pathname: '/', params: { ftesa: id.toLowerCase() } } : '/'} />;
}
