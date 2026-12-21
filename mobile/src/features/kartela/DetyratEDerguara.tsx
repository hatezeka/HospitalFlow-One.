import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { oraEData } from '../kujdesi/etiketat';
import { Etiketa, GabimIKartes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { eshteVonuar, merrDetyratEDerguara, type DetyraEDerguar } from './api';
import { useStiletEKarteles } from './stilet';
import { ZONA_E_PREKJES } from '@/tema/tema';

const TE_DUKSHME = 3;

/**
 * Karta e mjekut: detyrat qe ka derguar te infermieret (te hapura dhe te
 * mbyllura ne 7 ditet e fundit), me statusin dhe arsyen kur nuk u kryen.
 */
export function DetyratEDerguara({
  onHap,
  teGjithaFillimisht = false,
}: {
  onHap: (hospitalizimiId: string) => void;
  /** Ne ekranin e vet (SMART-02) lista shfaqet e plote qe ne fillim. */
  teGjithaFillimisht?: boolean;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lista, setLista] = useState<DetyraEDerguar[] | null>(null);
  const [teGjitha, setTeGjitha] = useState(teGjithaFillimisht);
  const [koha, setKoha] = useState(() => Date.now());
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    try {
      setLista(await merrDetyratEDerguara());
      setKoha(Date.now());
      setGabim(null);
    } catch (e) {
      // UX-S0 (R-01): gabimi nuk shfaqet si "asnje detyre e derguar".
      setGabim(e instanceof Error ? e.message : "");
    }
  }, []);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);
  useNdryshimeLive([{ tabela: 'detyrat_e_kujdesit' }], () => void ngarko());

  if (gabim !== null) {
    return (
      <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
        <View style={s.row}>
          <Ikona emri="kryer" ngjyra={c.accent} madhesia={18} />
          <Text style={[s.title, s.flex]}>{t("m12_sent_tasks")}</Text>
        </View>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  if (lista === null) return null;
  const hapura = lista.filter((d) => d.statusi === 'KRIJUAR' || d.statusi === 'PRANUAR').length;
  const dukshme = teGjitha ? lista : lista.slice(0, TE_DUKSHME);

  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
      <View style={s.row}>
        <Ikona emri="kryer" ngjyra={c.accent} madhesia={18} />
        <Text style={[s.title, s.flex]}>{t('m12_sent_tasks')}</Text>
        {hapura > 0 ? <Etiketa label={t('m12_sent_open', { n: hapura })} fg={c.accent} bg={c.accentSoft} /> : null}
      </View>
      {lista.length === 0 ? <Text style={s.faint}>{t('m12_sent_none')}</Text> : null}
      {dukshme.map((d) => {
        const vonuar = eshteVonuar(d, koha);
        const ngjyra = d.statusi === 'NUK_U_KRYE' || vonuar ? c.danger : d.statusi === 'KRYER' ? c.success : c.accent;
        const sfondi = d.statusi === 'NUK_U_KRYE' || vonuar ? c.dangerSoft : d.statusi === 'KRYER' ? c.successSoft : c.accentSoft;
        return (
          <Pressable key={d.id} onPress={() => onHap(d.hospitalizimi_id)} accessibilityRole="button" style={{ gap: 3 }}>
            <View style={s.row}>
              <Text style={[s.body, s.flex]} numberOfLines={2}>
                {d.pershkrimi}
              </Text>
              <Etiketa label={vonuar ? t('m11_overdue') : t(`m11_ts_${d.statusi}`)} fg={ngjyra} bg={sfondi} />
            </View>
            <Text style={s.faint}>
              {t('m10_room_n', { n: d.dhoma })}
              {d.shtrati ? ` · ${t('m10_bed_n', { n: d.shtrati })}` : ''} · {oraEData(d.krijuar_me)}
              {d.pranuar_nga_emri ? ` · ${t('m12_sent_by', { emri: d.pranuar_nga_emri })}` : ''}
            </Text>
            {d.shenimi_i_mbylljes ? <Text style={s.muted}>{d.shenimi_i_mbylljes}</Text> : null}
          </Pressable>
        );
      })}
      {lista.length > TE_DUKSHME ? (
        <Pressable onPress={() => setTeGjitha((v) => !v)} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
          <Text style={s.link}>{t(teGjitha ? 'm12_show_less' : 'm12_show_all')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
