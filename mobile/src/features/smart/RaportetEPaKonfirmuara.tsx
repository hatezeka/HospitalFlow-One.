import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { merrRaportet } from '../dokumentimi/api';
import { useStiletEKarteles } from '../kartela/stilet';
import { useEtiketat } from '../kujdesi/etiketat';
import { GabimIKartes } from '../kujdesi/ui';
import { merrPacientetEShtruar } from '../pacienti/api';

type Drafti = { hospitalizimi: string; etiketa: string; ndryshuar: string };

/**
 * UX04: "Vazhdo raportin". Tregon raportet e mjekut qe jane ende DRAFT, vetem per
 * pacientet e ekipit te tij. Lexon te njejtat RPC qe perdor kartela
 * (`raportet_e_hospitalizimit` kthen draftin vetem per autorin), pa tabela ose leje te reja.
 * Kur s'ka draft, karta nuk shfaqet.
 */
export function RaportetEPaKonfirmuara({ onHap }: { onHap: (hospitalizimiId: string) => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const [draftet, setDraftet] = useState<Drafti[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    try {
      const pacientet = (await merrPacientetEShtruar()).filter((p) => p.ne_ekip);
      const raportet = await Promise.all(pacientet.map((p) => merrRaportet(p.hospitalizimi_id)));
      const lista: Drafti[] = [];
      pacientet.forEach((p, i) => {
        for (const r of raportet[i]) {
          if (r.eshte_imi && r.statusi === 'DRAFT') {
            lista.push({
              hospitalizimi: p.hospitalizimi_id,
              etiketa: `${p.kodi} · ${t('m10_room_n', { n: p.dhoma })}`,
              ndryshuar: r.perditesuar_me,
            });
          }
        }
      });
      lista.sort((a, b) => b.ndryshuar.localeCompare(a.ndryshuar));
      setDraftet(lista);
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : null);
    }
  }, [t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  if (gabim && !draftet) {
    return (
      <View style={{ marginHorizontal: 16, marginTop: 10 }}>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  if (!draftet || draftet.length === 0) return null;

  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 10 }]}>
      <View style={s.row}>
        <Ikona emri="pergjigje" ngjyra={c.warning} madhesia={18} />
        <Text style={[s.title, s.flex]}>{t('m25_drafts_title', { n: draftet.length })}</Text>
      </View>
      {draftet.map((d) => (
        <Pressable
          key={d.hospitalizimi + d.ndryshuar}
          onPress={() => onHap(d.hospitalizimi)}
          accessibilityRole="button"
          accessibilityLabel={`${t('m25_continue_report')}: ${d.etiketa}`}
          style={({ pressed }) => [s.row, { minHeight: 44 }, pressed && { opacity: 0.7 }]}
        >
          <View style={s.flex}>
            <Text style={s.body}>{d.etiketa}</Text>
            <Text style={s.faint}>{t('m25_draft_meta', { koha: kohaMePare(d.ndryshuar) })}</Text>
          </View>
          <Text style={{ color: c.accent, fontWeight: '700' }}>{t('m25_continue_report')}</Text>
          <Ikona emri="perpara" ngjyra={c.accent} madhesia={14} />
        </Pressable>
      ))}
    </View>
  );
}
