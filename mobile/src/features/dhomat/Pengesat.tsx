import { useCallback, useEffect, useState } from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { useStiletEKarteles } from '../kartela/stilet';
import { useEtiketat } from '../kujdesi/etiketat';
import { Butoni, Etiketa, GabimIKartes, Zgjedhjet, njofto, useKontrolliILidhjes } from '../kujdesi/ui';
import { LLOJET_E_PENGESES, merrPengesat, raportoPengesen, zgjidhPengesen, type LlojiIPengeses, type Pengesa } from './api';

/**
 * M29: pengesat e dhomes. Lexohen vetem kur hapet seksioni (ose kur dhoma eshte "Me pengese"),
 * qe lista e dhomave te mos beje nje thirrje per cdo dhome.
 */
export function PengesatEDhomes({
  dhomaId,
  hapur: hapurFillimisht,
  raportues,
  menaxher,
  onNdryshim,
}: {
  dhomaId: string;
  hapur: boolean;
  raportues: boolean;
  menaxher: boolean;
  onNdryshim: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const kaLidhje = useKontrolliILidhjes();
  const [hapur, setHapur] = useState(hapurFillimisht);
  const [lista, setLista] = useState<Pengesa[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [forma, setForma] = useState(false);
  const [lloji, setLloji] = useState<LlojiIPengeses | null>(null);
  const [pershkrimi, setPershkrimi] = useState('');
  const [pengon, setPengon] = useState(true);
  const [zene, setZene] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    try {
      setLista(await merrPengesat(dhomaId));
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [dhomaId, t]);

  useEffect(() => {
    if (hapurFillimisht) setHapur(true);
  }, [hapurFillimisht]);
  useEffect(() => {
    if (hapur) void ngarko();
  }, [hapur, ngarko]);

  const kryej = async (emri: string, fn: () => Promise<unknown>, sukses: string) => {
    if (!kaLidhje()) return false;
    setZene(emri);
    try {
      await fn();
      njofto(sukses);
      return true;
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
      return false;
    } finally {
      setZene(null);
      await ngarko();
      onNdryshim();
    }
  };

  const dergo = () => {
    if (!lloji) return njofto(t('m29_issue_need_type'));
    if (pershkrimi.trim().length < 3) return njofto(t('m29_issue_need_text'));
    void kryej('raporto', () => raportoPengesen(dhomaId, lloji, pershkrimi, pengon), t('m29_issue_sent')).then((ok) => {
      if (ok) {
        setForma(false);
        setLloji(null);
        setPershkrimi('');
        setPengon(true);
      }
    });
  };

  if (!hapur) {
    return (
      <Pressable
        onPress={() => setHapur(true)}
        accessibilityRole="button"
        style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center' }, pressed && { opacity: 0.7 }]}
      >
        <Text style={s.link}>{t('m29_issues')}</Text>
      </Pressable>
    );
  }

  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 8 }}>
      <Text style={s.label}>{t('m29_issues')}</Text>
      {gabim ? <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} /> : null}
      {lista && lista.length === 0 ? <Text style={s.faint}>{t('m29_issues_none')}</Text> : null}
      {(lista ?? []).map((p) => (
        <View key={p.id} style={{ gap: 4 }}>
          <View style={s.wrap}>
            <Etiketa label={t(`m29_issue_${p.lloji}` as CelesiM5)} fg={c.textMuted} bg={c.background} />
            {p.pengon ? <Etiketa label={t('m29_issue_blocks')} fg={c.danger} bg={c.dangerSoft} /> : null}
          </View>
          <Text style={s.body}>{p.pershkrimi}</Text>
          <Text style={s.faint}>
            {p.raportuar_nga ? `${p.raportuar_nga} · ` : ''}
            {kohaMePare(p.raportuar_me)}
          </Text>
          {menaxher ? (
            <Butoni
              titulli={t('m29_issue_resolve')}
              lloji="dytesor"
              kerkonLidhje
              duke={zene === p.id}
              onPress={() => void kryej(p.id, () => zgjidhPengesen(p.id), t('m29_issue_resolved'))}
            />
          ) : null}
        </View>
      ))}
      {raportues && !forma ? (
        <Butoni titulli={t('m29_issue_report')} lloji="dytesor" kerkonLidhje={false} onPress={() => setForma(true)} />
      ) : null}
      {raportues && forma ? (
        <View style={{ gap: 8 }}>
          <Zgjedhjet
            vlera={lloji}
            opsionet={LLOJET_E_PENGESES.map((l) => ({ value: l, label: t(`m29_issue_${l}` as CelesiM5) }))}
            onNdrysho={setLloji}
          />
          <TextInput
            style={[s.input, s.textArea]}
            value={pershkrimi}
            onChangeText={setPershkrimi}
            placeholder={t('m29_issue_ph')}
            placeholderTextColor={c.placeholder}
            multiline
            maxLength={300}
            accessibilityLabel={t('m29_issue_ph')}
          />
          <View style={s.row}>
            <Text style={[s.body, s.flex]}>{t('m29_issue_blocks_q')}</Text>
            <Switch value={pengon} onValueChange={setPengon} accessibilityLabel={t('m29_issue_blocks_q')} trackColor={{ true: c.accent, false: c.border }} />
          </View>
          <View style={s.actions}>
            <View style={s.flex}>
              <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={() => setForma(false)} />
            </View>
            <View style={s.flex}>
              <Butoni titulli={t('m29_issue_send')} duke={zene === 'raporto'} onPress={dergo} />
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
