import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { ZONA_E_PREKJES, useTema } from '@/tema/tema';

import { useStiletEKarteles } from '../kartela/stilet';
import { oraEData } from '../kujdesi/etiketat';
import { DukeNgarkuar, Etiketa, GabimIKartes } from '../kujdesi/ui';
import { merrAdministrimet, type Administrimi } from './api';

/**
 * M26 (SN-03): historia e administrimeve te nje urdhri. Vetem lexim:
 * administrimi shenohet te detyra ("U krye" / "Nuk u krye"), urdhri nuk ndryshon.
 */
export function AdministrimetEUrdhrit({ urdhriId, numri }: { urdhriId: string; numri: number }) {
  const { s } = useStiletEKarteles();
  const { c } = useTema();
  const { t } = useGjuha();
  const [hapur, setHapur] = useState(false);
  const [lista, setLista] = useState<Administrimi[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = async () => {
    setGabim(null);
    setLista(null);
    try {
      setLista(await merrAdministrimet(urdhriId));
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  };

  const nderro = () => {
    const tani = !hapur;
    setHapur(tani);
    if (tani) void ngarko();
  };

  const pamja = (a: Administrimi) => {
    switch (a.statusi) {
      case 'KRYER':
        return { label: t('m26_admin_given', { ora: a.mbyllur_me ? oraEData(a.mbyllur_me) : '—' }), fg: c.success, bg: c.successSoft };
      case 'NUK_U_KRYE':
        return { label: t('m26_admin_not_given', { ora: a.mbyllur_me ? oraEData(a.mbyllur_me) : '—' }), fg: c.danger, bg: c.dangerSoft };
      case 'ANULUAR':
        return { label: t('m26_admin_cancelled'), fg: c.textMuted, bg: c.background };
      case 'PRANUAR':
        return { label: t('m26_admin_accepted', { emri: a.pranuar_nga ?? '—' }), fg: c.accent, bg: c.accentSoft };
      default:
        return { label: t('m26_admin_waiting'), fg: c.textMuted, bg: c.background };
    }
  };

  return (
    <View>
      <Pressable onPress={nderro} style={ZONA_E_PREKJES} accessibilityRole="button" accessibilityState={{ expanded: hapur }}>
        <Text style={s.link}>{hapur ? t('m26_admins_hide') : t('m26_admins_show', { n: numri })}</Text>
      </Pressable>
      {hapur ? (
        gabim ? (
          <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
        ) : lista === null ? (
          <DukeNgarkuar />
        ) : lista.length === 0 ? (
          <Text style={s.muted}>{t('m26_admins_none')}</Text>
        ) : (
          lista.map((a) => {
            const p = pamja(a);
            return (
              <View key={a.detyra_id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: c.border, gap: 4 }}>
                <View style={s.wrap}>
                  <Etiketa label={p.label} fg={p.fg} bg={p.bg} />
                </View>
                <Text style={s.faint}>
                  {a.planifikuar_me ? t('m26_admin_planned', { ora: oraEData(a.planifikuar_me) }) : ''}
                  {a.mbyllur_nga ? ` · ${t('m26_admin_by', { emri: a.mbyllur_nga })}` : ''}
                </Text>
                {a.arsyeja ? <Text style={s.muted}>{a.arsyeja}</Text> : null}
              </View>
            );
          })
        )
      ) : null}
    </View>
  );
}
