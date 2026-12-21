import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import { useLidhja } from '@/providers/lidhja';

import { useStiletEKarteles } from '../kartela/stilet';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { Butoni, Etiketa, njofto } from '../kujdesi/ui';
import { gjejDhomen, type Lokacioni } from '../lokacionet/api';
import {
  MENYRAT,
  celesiIGjendjes,
  katetERruges,
  konfirmoVendndodhjen,
  llogaritRrugen,
  metrat,
  type BurimiIVendit,
  type MenyraERruges,
  type Rruga,
  type RrugaOK,
} from './api';

type T = ReturnType<typeof useGjuha>['t'];
type Nisja = { id: string; emri: string; burimi: BurimiIVendit; ora: string };
type Rezultati = { r: Rruga; ora: string; deri: string; menyra: MenyraERruges };

// Mbetet gjate sesionit kur ekrani rihapet: pikenisja e fundit dhe rruga e fundit.
// Nuk ruhet ne pajisje; pikenisja me QR skadon ne server pas 30 minutash.
let nisjaEFundit: Nisja | null = null;
let rrugaEFundit: Rezultati | null = null;

const ora = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Hapat e rruges si tekst: ecja ne cdo kat, kalimet me ashensor/shkalle/ndertese, mberritja. */
export function hapatETekstit(r: RrugaOK, t: T): string[] {
  const hapat: string[] = [];
  for (const s of r.segmentet) {
    if (s.lloji === 'ECI') {
      if (s.distanca_m > 0) hapat.push(t('m30_s_ECI', { m: metrat(s.distanca_m), kati: s.kati }));
    } else if (s.lloji === 'KALIM_NDERTESE') {
      hapat.push(t('m30_s_KALIM_NDERTESE', { ndertesa: s.deri_ndertesa ?? '', deri: s.deri_kati, m: metrat(s.distanca_m) }));
    } else {
      hapat.push(t(`m30_s_${s.lloji}`, { nga: s.nga_kati, deri: s.deri_kati }));
    }
  }
  hapat.push(t('m30_s_arrive', { emri: r.destinacioni.emri }));
  return hapat;
}

/** Lista e numeruar e hapave (pa gjeometri): e perdor edhe pacienti. */
export function HapatERruges({ rruga }: { rruga: RrugaOK }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <View style={{ gap: 6 }}>
      {hapatETekstit(rruga, t).map((h, i) => (
        <View key={i} style={[s.row, { alignItems: 'flex-start', gap: 10 }]}>
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>{i + 1}</Text>
          </View>
          <Text style={[s.body, s.flex]}>{h}</Text>
        </View>
      ))}
      {rruga.destinacioni.udhezimet ? <Text style={s.faint}>{rruga.destinacioni.udhezimet}</Text> : null}
      <Text style={s.faint}>{t('m30_total', { m: metrat(rruga.distanca_m), numri: rruga.versioni.numri })}</Text>
      {rruga.demo ? <Etiketa label={`DEMO · ${t('m30_demo_dist')}`} fg={c.warning} bg={c.warningSoft} /> : null}
    </View>
  );
}

/**
 * M30 (S4/S6): rruga e llogaritur ne server deri te dhoma e zgjedhur. Pikenisja zgjidhet
 * me dore (e shenuar "jo pozicion i verifikuar") ose konfirmohet me kodin QR te deres.
 * Kur harta ose mbylljet ndryshojne, rruga shenohet e vjeteruar; pa lidhje, shfaqet
 * si e llogaritur ne oren e saj, jo si gjendje live.
 */
export function RrugaNeHarte({
  deri,
  vendet,
  onRruga,
  onShfaqKatin,
}: {
  deri: Lokacioni;
  vendet: readonly Lokacioni[];
  onRruga: (r: RrugaOK | null) => void;
  onShfaqKatin: (kati: string) => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { neLinje } = useLidhja();
  const [nisja, setNisja] = useState<Nisja | null>(nisjaEFundit);
  const [kodiDhomes, setKodiDhomes] = useState('');
  const [kodiQR, setKodiQR] = useState('');
  const [menyra, setMenyra] = useState<MenyraERruges>(rrugaEFundit?.menyra ?? 'MESHE');
  const [rezultati, setRezultati] = useState<Rezultati | null>(rrugaEFundit?.deri === deri.id ? rrugaEFundit : null);
  const [eVjeteruar, setEVjeteruar] = useState(false);
  const [duke, setDuke] = useState(false);

  const vendosNisjen = (n: Nisja | null) => {
    nisjaEFundit = n;
    setNisja(n);
  };

  // Rruga e meparshme i perket destinacionit te meparshem.
  useEffect(() => {
    setRezultati(rrugaEFundit?.deri === deri.id ? rrugaEFundit : null);
    setEVjeteruar(false);
  }, [deri.id]);

  useEffect(() => {
    onRruga(rezultati?.r.gjendja === 'OK' ? rezultati.r : null);
  }, [rezultati, onRruga]);

  useNdryshimeLive(
    [{ tabela: 'harta_versionet' }, { tabela: 'harta_mbylljet' }],
    useCallback(() => setEVjeteruar(true), []),
    rezultati !== null
  );

  const gjej = async () => {
    setDuke(true);
    try {
      // QR: serveri perdor vendin e konfirmuar (me skadim); me dore: pikenisja dergohet.
      const r = await llogaritRrugen(deri.id, menyra, nisja?.burimi === 'MANUALE' ? nisja.id : null);
      if (r.gjendja === 'KERKOHET_PIKENISJA') vendosNisjen(null);
      const rez = { r, ora: ora(), deri: deri.id, menyra };
      rrugaEFundit = rez;
      setRezultati(rez);
      setEVjeteruar(false);
      if (r.gjendja === 'OK') onShfaqKatin(katetERruges(r)[0]?.id ?? '');
    } catch (e) {
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  };

  const nisjaMeDore = () => {
    const d = gjejDhomen(vendet, kodiDhomes);
    if (!d) {
      njofto(t('m29_map_not_found'));
      return;
    }
    vendosNisjen({ id: d.id, emri: d.emri, burimi: 'MANUALE', ora: ora() });
    setKodiDhomes('');
  };

  const nisjaMeQR = async () => {
    if (!kodiQR.trim()) return;
    try {
      const v = await konfirmoVendndodhjen('QR', { kodi: kodiQR.trim() });
      vendosNisjen({ id: v.lokacioni_id, emri: v.emri, burimi: 'QR', ora: ora() });
      setKodiQR('');
    } catch (e) {
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
    }
  };

  const r = rezultati?.r;
  const fusha = [s.body, s.flex, { borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, color: c.text }];

  return (
    <View style={[s.card, { gap: 10 }]}>
      <View style={s.row}>
        <Ikona emri="harta" ngjyra={c.accent} madhesia={18} />
        <Text style={[s.title, s.flex]}>{t('m30_route_title')}</Text>
      </View>

      <Text style={s.label}>{t('m30_start')}</Text>
      {nisja ? (
        <View style={[s.row, { gap: 8, flexWrap: 'wrap' }]}>
          <Text style={[s.body, { fontWeight: '700' }]}>{nisja.emri}</Text>
          <Text style={[s.faint, s.flex]}>{t(`m30_src_${nisja.burimi}`, { ora: nisja.ora })}</Text>
          <Pressable onPress={() => vendosNisjen(null)} accessibilityRole="button">
            <Text style={s.link}>✕</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={s.faint}>{t('m30_start_none')}</Text>
      )}
      <View style={[s.row, { gap: 8 }]}>
        <TextInput
          value={kodiDhomes}
          onChangeText={setKodiDhomes}
          onSubmitEditing={nisjaMeDore}
          placeholder={t('m30_start_room_ph')}
          placeholderTextColor={c.textFaint}
          accessibilityLabel={t('m30_start_room_ph')}
          autoCapitalize="none"
          style={fusha}
        />
        <Pressable onPress={nisjaMeDore} accessibilityRole="button" style={[s.chip, { minHeight: 44, justifyContent: 'center' }]}>
          <Text style={s.chipText}>{t('m30_start_set')}</Text>
        </Pressable>
      </View>
      <View style={[s.row, { gap: 8 }]}>
        <TextInput
          value={kodiQR}
          onChangeText={setKodiQR}
          onSubmitEditing={() => void nisjaMeQR()}
          placeholder={t('m30_qr_ph')}
          placeholderTextColor={c.textFaint}
          accessibilityLabel={t('m30_qr_ph')}
          autoCapitalize="characters"
          style={fusha}
        />
        <Pressable onPress={() => void nisjaMeQR()} accessibilityRole="button" style={[s.chip, { minHeight: 44, justifyContent: 'center' }]}>
          <Text style={s.chipText}>{t('m30_qr_confirm')}</Text>
        </Pressable>
      </View>

      <Text style={s.label}>{t('m30_mode')}</Text>
      <View style={s.wrap}>
        {MENYRAT.map((m) => (
          <Pressable
            key={m}
            onPress={() => setMenyra(m)}
            accessibilityRole="button"
            accessibilityState={{ selected: m === menyra }}
            style={[s.chip, m === menyra && s.chipOn]}
          >
            <Text style={[s.chipText, m === menyra && s.chipTextOn]}>{t(`m30_m_${m}`)}</Text>
          </Pressable>
        ))}
      </View>
      <Butoni titulli={t('m30_find_route')} duke={duke} onPress={() => void gjej()} />

      {rezultati && !neLinje ? <Text style={[s.body, { color: c.warning }]}>{t('m30_offline_route', { ora: rezultati.ora })}</Text> : null}
      {rezultati && eVjeteruar ? (
        <View style={[s.row, { gap: 8, flexWrap: 'wrap' }]}>
          <Text style={[s.body, s.flex, { color: c.warning }]}>{t('m30_stale')}</Text>
          <Pressable onPress={() => void gjej()} accessibilityRole="button">
            <Text style={s.link}>{t('m30_recalc')}</Text>
          </Pressable>
        </View>
      ) : null}

      {r && r.gjendja !== 'OK' ? <Text style={s.body}>{t(celesiIGjendjes(r.gjendja))}</Text> : null}
      {r && r.gjendja === 'OK' ? (
        <>
          <Text style={s.faint}>
            {t('m30_start')}: {r.pikenisja.emri} ({t(`m30_src_${r.pikenisja.burimi}`, { ora: nisja?.ora ?? rezultati!.ora })}) ·{' '}
            {t('m30_calc_at', { ora: rezultati!.ora })}
          </Text>
          <HapatERruges rruga={r} />
          {katetERruges(r).length > 1 ? (
            <View style={[s.wrap, { alignItems: 'center' }]}>
              <Text style={s.faint}>{t('m30_route_floors')}</Text>
              {katetERruges(r).map((k, i) => (
                <Pressable key={`${k.id}${i}`} onPress={() => onShfaqKatin(k.id)} accessibilityRole="button" style={s.chip}>
                  <Text style={s.chipText}>
                    {i + 1}. {k.emri}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      <Text style={s.faint}>{t('m30_route_note')}</Text>
    </View>
  );
}
