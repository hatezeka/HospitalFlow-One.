import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { MESAZHET } from '@/errors/gabimiIServerit';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { useLeximi } from '../admin/perbashket';
import { htmlIDokumentit, printoDokumentin } from '../dokumentimi/printimi';
import {
  caktoViziten,
  dataLokale,
  euro,
  kerkoKliente,
  lexoDaten,
  lexoShumen,
  mbetja,
  MENYRAT_E_PAGESES,
  merrKlientin,
  merrOret,
  mjeketEHistorikut,
  oraLokale,
  paguajViziten,
  ruajKlientin,
  shfaqDaten,
  veprimiKryesor,
  zhvendosViziten,
  type DitaERecepsionit,
  type Klienti,
  type MenyraEPageses,
  type MjekuIRecepsionit,
  type VeprimiIVizites,
  type Vizita,
  type VizitaMePagesa,
} from './api';
import {
  Avatari,
  ButoniMeIkone,
  Cipi,
  Dritarja,
  Fusha,
  ShiritiIDiteve,
  StatusiIVizitesEtiketa,
  useEmriIDites,
  useStiletERecepsionit,
  useTani,
} from './pjeset';

const mesazhi = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function GabimiNeDritare({ teksti }: { teksti: string | null }) {
  const { c } = useStiletERecepsionit();
  if (!teksti) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: c.dangerSoft, borderWidth: 1, borderColor: c.dangerBorder }}
    >
      <Ikona emri="urgjent" ngjyra={c.danger} madhesia={16} />
      <Text style={{ flex: 1, color: c.text, fontSize: 14, lineHeight: 20 }}>{teksti}</Text>
    </View>
  );
}

// ---------------------------------------------------------------
// Ora e mjekut
// ---------------------------------------------------------------

function OretELira({ mjeku, data, vlera, onZgjidh }: { mjeku: string; data: string; vlera: string | null; onZgjidh: (iso: string) => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const { data: oret, gabim, dukeNgarkuar, rifresko } = useLeximi(() => merrOret(mjeku, data), `${mjeku}|${data}`);
  if (dukeNgarkuar) return <ActivityIndicator color={c.accent} />;
  if (gabim) {
    return (
      <View style={{ gap: 8 }}>
        <GabimiNeDritare teksti={gabim} />
        <ButoniMeIkone titulli={t('m5_retry_btn')} ikona="proces" onPress={rifresko} />
      </View>
    );
  }
  const teLira = (oret ?? []).filter((o) => o.e_lire);
  if (teLira.length === 0) return <Text style={s.muted}>{t(oret?.length ? 'm33_day_full' : 'm33_no_schedule')}</Text>;
  return (
    <View style={s.mbeshtjell}>
      {teLira.map((o) => (
        <Cipi key={o.fillon_me} label={oraLokale(o.fillon_me)} aktiv={vlera === o.fillon_me} onPress={() => onZgjidh(o.fillon_me)} />
      ))}
    </View>
  );
}

function ZgjedhesiIMjekut({ mjeket, vlera, onZgjidh }: { mjeket: MjekuIRecepsionit[]; vlera: string | null; onZgjidh: (id: string) => void }) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>{t('m33_doctor')}</Text>
      {mjeket.length === 0 ? <Text style={s.muted}>{t('m33_no_doctors')}</Text> : null}
      <View style={s.mbeshtjell}>
        {mjeket.map((m) => (
          <Cipi
            key={m.id}
            label={m.emri}
            nen={m.specialiteti ? t(`m6_sp_${m.specialiteti}` as CelesiM5) : undefined}
            aktiv={vlera === m.id}
            onPress={() => onZgjidh(m.id)}
          />
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------
// Pacienti: formulari dhe kerkimi
// ---------------------------------------------------------------

/** Fushat e regjistrimit. Ruhet vetem pasi serveri e kontrollon (edhe per dyfishim). */
export function FormulariIPacientit({
  fillimi,
  onRuajtur,
  onAnulo,
}: {
  fillimi?: Partial<Klienti>;
  onRuajtur: (k: Klienti) => void;
  onAnulo?: () => void;
}) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [emri, setEmri] = useState(fillimi?.emri ?? '');
  const [mbiemri, setMbiemri] = useState(fillimi?.mbiemri ?? '');
  const [telefoni, setTelefoni] = useState(fillimi?.telefoni ?? '');
  const [lindja, setLindja] = useState(fillimi?.datelindja ? shfaqDaten(fillimi.datelindja) : '');
  const [uProvua, setUProvua] = useState(false);
  const [gabim, setGabim] = useState<string | null>(null);

  const dataISO = lindja.trim() ? lexoDaten(lindja) : null;
  const gabimet = {
    emri: emri.trim() ? null : t('m33_required'),
    mbiemri: mbiemri.trim() ? null : t('m33_required'),
    telefoni: /^\+?[0-9]{6,15}$/.test(telefoni.replace(/[\s()./-]/g, '')) ? null : t('m33_phone_bad'),
    lindja: !lindja.trim() || dataISO ? null : t('m33_date_bad'),
  };

  const ruaj = async () => {
    setUProvua(true);
    if (Object.values(gabimet).some(Boolean)) return;
    setGabim(null);
    try {
      const id = await ruajKlientin({ id: fillimi?.id, emri, mbiemri, telefoni, datelindja: dataISO });
      onRuajtur({ id, emri: emri.trim(), mbiemri: mbiemri.trim(), telefoni: telefoni.trim(), datelindja: dataISO });
    } catch (e) {
      setGabim(mesazhi(e));
    }
  };

  return (
    <View style={s.blloku}>
      <View style={[s.mbeshtjell, { gap: 12, alignItems: 'flex-start' }]}>
        <Fusha label={t('m33_first_name')} value={emri} onChangeText={setEmri} autoCapitalize="words" maxLength={60} gabim={uProvua ? gabimet.emri : null} />
        <Fusha label={t('m33_last_name')} value={mbiemri} onChangeText={setMbiemri} autoCapitalize="words" maxLength={60} gabim={uProvua ? gabimet.mbiemri : null} />
        <Fusha label={t('m33_phone')} value={telefoni} onChangeText={setTelefoni} keyboardType="phone-pad" maxLength={22} placeholder="044 123 456" gabim={uProvua ? gabimet.telefoni : null} />
        <Fusha label={t('m33_birth')} value={lindja} onChangeText={setLindja} maxLength={10} placeholder="15.04.1990" gabim={uProvua ? gabimet.lindja : null} />
      </View>
      <GabimiNeDritare teksti={gabim} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {onAnulo ? <ButoniMeIkone shtrire titulli={t('cancel')} onPress={onAnulo} /> : null}
        <ButoniMeIkone shtrire lloji="kryesor" ikona="pranuar" titulli={t('m33_save')} onPress={ruaj} />
      </View>
    </View>
  );
}

export function RreshtiIPacientit({ k, onPress }: { k: Klienti; onPress: () => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${k.emri} ${k.mbiemri}`}
      style={({ pressed }) => [s.blloku, s.rreshti, { padding: 12 }, pressed && { opacity: 0.75 }]}
    >
      <Avatari emri={`${k.emri} ${k.mbiemri}`} />
      <View style={{ flex: 1 }}>
        <Text style={s.emri}>{`${k.emri} ${k.mbiemri}`}</Text>
        <Text style={s.muted}>
          {k.telefoni}
          {k.datelindja ? ` · ${shfaqDaten(k.datelindja)}` : ''}
        </Text>
        {k.vizita_e_fundit ? <Text style={s.metrika}>{t('m33_last_visit', { data: shfaqDaten(dataLokale(k.vizita_e_fundit)) })}</Text> : null}
      </View>
      <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={18} />
    </Pressable>
  );
}

/** Teksti i kerkimit me vonese te vogel, qe cdo shkronje te mos sjelle nje thirrje. */
export function useVonese(teksti: string, ms = 300): string {
  const [v, setV] = useState(teksti);
  useEffect(() => {
    const i = setTimeout(() => setV(teksti), ms);
    return () => clearTimeout(i);
  }, [teksti, ms]);
  return v;
}

function ZgjedhesiIPacientit({ onZgjidh }: { onZgjidh: (k: Klienti) => void }) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [teksti, setTeksti] = useState('');
  const [iRi, setIRi] = useState(false);
  const kerkimi = useVonese(teksti.trim());
  const { data, gabim } = useLeximi(() => kerkoKliente(kerkimi), kerkimi);
  if (iRi) {
    const [emri = '', ...mbiemri] = /\d/.test(teksti) ? [] : teksti.trim().split(/\s+/);
    return (
      <FormulariIPacientit
        fillimi={{ emri, mbiemri: mbiemri.join(' '), telefoni: /\d/.test(teksti) ? teksti.trim() : '' }}
        onAnulo={() => setIRi(false)}
        onRuajtur={onZgjidh}
      />
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <Fusha label={t('m33_patient')} value={teksti} onChangeText={setTeksti} placeholder={t('m33_search_ph')} autoCorrect={false} />
      <ButoniMeIkone ikona="pacientIRi" titulli={t('m33_new_patient')} onPress={() => setIRi(true)} />
      <GabimiNeDritare teksti={gabim} />
      {(data ?? []).slice(0, 6).map((k) => (
        <RreshtiIPacientit key={k.id} k={k} onPress={() => onZgjidh(k)} />
      ))}
      {data?.length === 0 && kerkimi ? <Text style={s.muted}>{t('m33_no_patient_found')}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------
// Caktimi: termin ose direkt ne pritore
// ---------------------------------------------------------------

export type FillimiICaktimit = { klienti?: Klienti; mjeku?: string; data?: string; fillon?: string; meTermin?: boolean };

export function DritarjaECaktimit({
  fillimi,
  dita,
  onMbyll,
  onKryer,
}: {
  fillimi: FillimiICaktimit;
  dita: DitaERecepsionit;
  onMbyll: () => void;
  onKryer: () => void;
}) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  const emriIDites = useEmriIDites();
  const [klienti, setKlienti] = useState<Klienti | null>(fillimi.klienti ?? null);
  const [meTermin, setMeTermin] = useState(fillimi.meTermin ?? !!fillimi.fillon);
  const [mjeku, setMjeku] = useState<string | null>(fillimi.mjeku ?? (dita.mjeket.length === 1 ? dita.mjeket[0].id : null));
  const [sherbimi, setSherbimi] = useState<string | null>(dita.sherbimet.length === 1 ? dita.sherbimet[0].id : null);
  const [data, setData] = useState(fillimi.data ?? dita.sot);
  const [ora, setOra] = useState<string | null>(fillimi.fillon ?? null);
  const [gabim, setGabim] = useState<string | null>(null);

  const gati = !!klienti && !!mjeku && !!sherbimi && (!meTermin || !!ora);

  const ruaj = async () => {
    if (!klienti || !mjeku || !sherbimi || (meTermin && !ora)) return;
    setGabim(null);
    try {
      await caktoViziten(klienti.id, mjeku, sherbimi, meTermin ? ora : null);
      onKryer();
    } catch (e) {
      setGabim(mesazhi(e));
    }
  };

  return (
    <Dritarja
      hapur
      titulli={t(meTermin ? 'm33_book' : 'm33_walk_in_add')}
      nentitulli={meTermin && ora ? `${emriIDites(data, dita.sot)}, ${oraLokale(ora)}` : undefined}
      onMbyll={onMbyll}
      fundi={
        <ButoniMeIkone
          shtrire
          lloji="kryesor"
          ikona={meTermin ? 'kalendar' : 'pranuar'}
          titulli={t(meTermin ? 'm33_book_confirm' : 'm33_walk_in_confirm')}
          joaktiv={!gati}
          onPress={ruaj}
        />
      }
    >
      <GabimiNeDritare teksti={gabim} />
      {klienti ? (
        <View style={[s.blloku, s.rreshti, { padding: 12 }]}>
          <Avatari emri={`${klienti.emri} ${klienti.mbiemri}`} />
          <View style={{ flex: 1 }}>
            <Text style={s.emri}>{`${klienti.emri} ${klienti.mbiemri}`}</Text>
            <Text style={s.muted}>{klienti.telefoni}</Text>
          </View>
          <ButoniMeIkone titulli={t('m33_change')} onPress={() => setKlienti(null)} />
        </View>
      ) : (
        <ZgjedhesiIPacientit onZgjidh={setKlienti} />
      )}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Cipi label={t('m33_now')} aktiv={!meTermin} onPress={() => setMeTermin(false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Cipi label={t('m33_with_time')} aktiv={meTermin} onPress={() => setMeTermin(true)} />
        </View>
      </View>

      <ZgjedhesiIMjekut
        mjeket={dita.mjeket}
        vlera={mjeku}
        onZgjidh={(id) => {
          setMjeku(id);
          if (id !== mjeku) setOra(null);
        }}
      />

      <View style={{ gap: 8 }}>
        <Text style={s.label}>{t('m33_service')}</Text>
        {dita.sherbimet.length === 0 ? <Text style={s.muted}>{t('m33_no_services')}</Text> : null}
        <View style={s.mbeshtjell}>
          {dita.sherbimet.map((x) => (
            <Cipi
              key={x.id}
              label={x.emri}
              nen={dita.publik ? undefined : `${euro(x.cmimi)}${x.demo ? ' · DEMO' : ''}`}
              aktiv={sherbimi === x.id}
              onPress={() => setSherbimi(x.id)}
            />
          ))}
        </View>
      </View>

      {meTermin ? (
        <View style={{ gap: 10 }}>
          <Text style={s.label}>{t('m33_time')}</Text>
          <ShiritiIDiteve
            nga={data < dita.sot ? data : dita.sot}
            sot={dita.sot}
            vlera={data}
            onNdrysho={(d) => {
              setData(d);
              setOra(null);
            }}
          />
          {mjeku ? (
            <OretELira key={`${mjeku}|${data}`} mjeku={mjeku} data={data} vlera={ora} onZgjidh={setOra} />
          ) : (
            <Text style={s.muted}>{t('m33_pick_doctor')}</Text>
          )}
        </View>
      ) : null}
    </Dritarja>
  );
}

// ---------------------------------------------------------------
// Pagesa
// ---------------------------------------------------------------

export type TeDhenatEVertetimit = { numri: number; shuma: number; menyra: MenyraEPageses; marre_me: string; vizita: Vizita; marre_nga: string };

/** Vertetim i brendshem i pageses; nuk eshte kupon fiskal dhe e thote vete. */
export function usePrintoVertetimin() {
  const { t } = useGjuha();
  return (p: TeDhenatEVertetimit) =>
    printoDokumentin(
      htmlIDokumentit({
        titulli: `${t('m33_receipt')} ${t('m33_receipt_no', { n: p.numri })}`,
        shenimi: t('m33_receipt_note'),
        fushat: [
          { emri: t('m33_patient'), vlera: p.vizita.klienti },
          { emri: t('m33_service'), vlera: p.vizita.sherbimi },
          { emri: t('m33_doctor'), vlera: p.vizita.mjeku },
          { emri: t('m33_amount'), vlera: `${euro(p.shuma)} · ${t(`m33_pm_${p.menyra}` as CelesiM5)}` },
          { emri: t('m33_time'), vlera: `${shfaqDaten(dataLokale(p.marre_me))} ${oraLokale(p.marre_me)}` },
        ],
        nenshkrimi: p.marre_nga,
      })
    );
}

export function DritarjaEPageses({
  vizita,
  emriIm,
  onMbyll,
  onNdryshim,
  onPaqarte,
}: {
  vizita: Vizita;
  emriIm: string;
  onMbyll: () => void;
  onNdryshim: () => void;
  /** Lidhja u nderpre gjate regjistrimit: nuk dihet nese pagesa u ruajt. */
  onPaqarte: () => void;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const printo = usePrintoVertetimin();
  const detyrimi = mbetja(vizita);
  const [shumaT, setShumaT] = useState(detyrimi.toFixed(2).replace('.', ','));
  const [menyra, setMenyra] = useState<MenyraEPageses>('KESH');
  const [marreT, setMarreT] = useState('');
  const [gabim, setGabim] = useState<string | null>(null);
  const [kryer, setKryer] = useState<TeDhenatEVertetimit | null>(null);

  const shuma = lexoShumen(shumaT);
  const marre = lexoShumen(marreT);
  const shumaMire = shuma !== null && shuma > 0 && shuma <= detyrimi;

  const paguaj = async () => {
    if (!shumaMire) return;
    setGabim(null);
    try {
      const p = await paguajViziten(vizita.id, shuma, menyra);
      setKryer({ numri: p.numri, shuma, menyra, marre_me: p.marre_me, vizita, marre_nga: emriIm });
      onNdryshim();
    } catch (e) {
      if (mesazhi(e) === MESAZHET.rrjeti) onPaqarte();
      else setGabim(mesazhi(e));
    }
  };

  if (kryer) {
    return (
      <Dritarja
        hapur
        titulli={t('m33_paid_title')}
        onMbyll={onMbyll}
        fundi={
          <>
            <ButoniMeIkone
              shtrire
              ikona="printo"
              titulli={t('m33_print')}
              onPress={() => printo(kryer).catch((e) => setGabim(mesazhi(e)))}
            />
            <ButoniMeIkone shtrire lloji="kryesor" titulli={t('m33_done')} onPress={onMbyll} />
          </>
        }
      >
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 8 }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ikona emri="pranuar" ngjyra={c.success} madhesia={30} />
          </View>
          <Text style={{ color: c.text, fontSize: 32, fontWeight: '800' }}>{euro(kryer.shuma)}</Text>
          <Text style={s.muted}>
            {vizita.klienti} · {t(`m33_pm_${kryer.menyra}` as CelesiM5)} · {t('m33_receipt_no', { n: kryer.numri })}
          </Text>
        </View>
        <GabimiNeDritare teksti={gabim} />
      </Dritarja>
    );
  }

  return (
    <Dritarja
      hapur
      titulli={t('m33_pay_title')}
      nentitulli={`${vizita.klienti} · ${vizita.sherbimi}`}
      onMbyll={onMbyll}
      fundi={
        <ButoniMeIkone
          shtrire
          lloji="sukses"
          ikona="arka"
          titulli={shumaMire ? t('m33_pay_confirm', { shuma: euro(shuma) }) : t('m33_do_PAGUAJ')}
          joaktiv={!shumaMire}
          onPress={paguaj}
        />
      }
    >
      <GabimiNeDritare teksti={gabim} />
      <View style={[s.blloku, { flexDirection: 'row', justifyContent: 'space-between' }]}>
        {(
          [
            ['m33_price', vizita.cmimi],
            ['m33_paid', vizita.paguar],
            ['m33_remaining', detyrimi],
          ] as const
        ).map(([k, v]) => (
          <View key={k} style={{ gap: 2 }}>
            <Text style={s.label}>{t(k)}</Text>
            <Text style={[s.titull, k === 'm33_remaining' && { color: c.danger }]}>{euro(v)}</Text>
          </View>
        ))}
      </View>
      <View style={s.mbeshtjell}>
        {MENYRAT_E_PAGESES.map((m) => (
          <Cipi key={m} label={t(`m33_pm_${m}` as CelesiM5)} aktiv={menyra === m} onPress={() => setMenyra(m)} />
        ))}
      </View>
      <View style={[s.mbeshtjell, { gap: 12, alignItems: 'flex-start' }]}>
        <Fusha
          label={`${t('m33_amount')} (€)`}
          value={shumaT}
          onChangeText={setShumaT}
          keyboardType="decimal-pad"
          gabim={shumaMire || !shumaT ? null : t('m33_amount_bad', { max: euro(detyrimi) })}
        />
        {menyra === 'KESH' ? (
          <Fusha label={`${t('m33_cash_given')} (€)`} value={marreT} onChangeText={setMarreT} keyboardType="decimal-pad" />
        ) : null}
      </View>
      {menyra === 'KESH' && marre !== null && shumaMire && marre >= shuma ? (
        <Text style={s.titull}>{t('m33_change_due', { shuma: euro(marre - shuma) })}</Text>
      ) : null}
    </Dritarja>
  );
}

// ---------------------------------------------------------------
// Detajet e vizites: te gjitha veprimet per nje pacient te dites
// ---------------------------------------------------------------

export function DritarjaEVizites({
  vizita: v,
  dita,
  onMbyll,
  onVeprim,
  onPaguaj,
  onNdryshim,
}: {
  vizita: Vizita;
  dita: DitaERecepsionit;
  onMbyll: () => void;
  onVeprim: (v: Vizita, veprimi: VeprimiIVizites, arsyeja?: string) => Promise<string | null>;
  onPaguaj: (v: Vizita) => void;
  onNdryshim: () => void;
}) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  const emriIDites = useEmriIDites();
  const [menyra, setMenyra] = useState<'detaje' | 'zhvendos' | 'anulo'>('detaje');
  const [arsyeja, setArsyeja] = useState('');
  const tani = useTani();
  const [mjeku, setMjeku] = useState(v.mjeku_id);
  const [data, setData] = useState(() => {
    const d = dataLokale(v.fillon_me);
    return d < dita.sot ? dita.sot : d;
  });
  const [ora, setOra] = useState<string | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  const bej = async (veprimi: VeprimiIVizites, a?: string) => {
    setGabim(null);
    const g = await onVeprim(v, veprimi, a);
    if (g) setGabim(g);
    else onMbyll();
  };
  const zhvendos = async () => {
    if (!ora) return;
    setGabim(null);
    try {
      await zhvendosViziten(v.id, mjeku, ora);
      onNdryshim();
      onMbyll();
    } catch (e) {
      setGabim(mesazhi(e));
    }
  };

  const kryesor = veprimiKryesor(v, dita.sot);
  const detyrimi = mbetja(v);
  const pagueshme = !dita.publik && detyrimi > 0 && v.statusi !== 'ANULUAR' && v.statusi !== 'NUK_ERDHI';
  const kaluar = new Date(v.fillon_me).getTime() < tani;

  if (menyra === 'zhvendos') {
    return (
      <Dritarja
        hapur
        titulli={t('m33_move')}
        nentitulli={v.klienti}
        onMbyll={onMbyll}
        fundi={
          <>
            <ButoniMeIkone shtrire titulli={t('m33_back')} onPress={() => setMenyra('detaje')} />
            <ButoniMeIkone
              shtrire
              lloji="kryesor"
              ikona="kalendar"
              titulli={ora ? `${emriIDites(data, dita.sot)}, ${oraLokale(ora)}` : t('m33_move')}
              joaktiv={!ora}
              onPress={zhvendos}
            />
          </>
        }
      >
        <GabimiNeDritare teksti={gabim} />
        <ZgjedhesiIMjekut
          mjeket={dita.mjeket}
          vlera={mjeku}
          onZgjidh={(id) => {
            setMjeku(id);
            setOra(null);
          }}
        />
        <ShiritiIDiteve
          nga={dita.sot}
          sot={dita.sot}
          vlera={data}
          onNdrysho={(d) => {
            setData(d);
            setOra(null);
          }}
        />
        <OretELira key={`${mjeku}|${data}`} mjeku={mjeku} data={data} vlera={ora} onZgjidh={setOra} />
      </Dritarja>
    );
  }

  if (menyra === 'anulo') {
    return (
      <Dritarja
        hapur
        titulli={t('m33_cancel_visit')}
        nentitulli={v.klienti}
        onMbyll={onMbyll}
        fundi={
          <>
            <ButoniMeIkone shtrire titulli={t('m33_back')} onPress={() => setMenyra('detaje')} />
            <ButoniMeIkone
              shtrire
              lloji="rrezik"
              ikona="anuluar"
              titulli={t('m33_cancel_visit')}
              joaktiv={arsyeja.trim().length < 3}
              onPress={() => bej('ANULO', arsyeja)}
            />
          </>
        }
      >
        <GabimiNeDritare teksti={gabim} />
        <ZgjedhjaEArsyes
          opsionet={['m33_why_patient', 'm33_why_doctor', 'm33_why_mistake']}
          vlera={arsyeja}
          onNdrysho={setArsyeja}
        />
      </Dritarja>
    );
  }

  const rreshti = (label: string, vlera: string) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={s.muted}>{label}</Text>
      <Text style={[s.muted, { fontWeight: '700', flexShrink: 1, textAlign: 'right' }]}>{vlera}</Text>
    </View>
  );

  return (
    <Dritarja
      hapur
      titulli={v.klienti}
      nentitulli={`${emriIDites(dataLokale(v.fillon_me), dita.sot)}, ${oraLokale(v.fillon_me)}`}
      onMbyll={onMbyll}
      fundi={
        kryesor && kryesor !== 'PAGUAJ' ? (
          <ButoniMeIkone
            shtrire
            lloji="kryesor"
            ikona="pranuar"
            titulli={t(`m33_do_${kryesor}` as CelesiM5)}
            onPress={() => bej(kryesor)}
          />
        ) : pagueshme ? (
          <ButoniMeIkone shtrire lloji="kryesor" ikona="arka" titulli={t('m33_do_PAGUAJ')} onPress={() => onPaguaj(v)} />
        ) : undefined
      }
    >
      <GabimiNeDritare teksti={gabim} />
      <View style={[s.mbeshtjell, { justifyContent: 'space-between' }]}>
        <StatusiIVizitesEtiketa statusi={v.statusi} />
        <ButoniMeIkone ikona="telefoni" titulli={v.telefoni} onPress={() => void Linking.openURL(`tel:${v.telefoni}`).catch(() => undefined)} />
      </View>
      <View style={[s.blloku, { gap: 8 }]}>
        {rreshti(t('m33_doctor'), v.mjeku)}
        {rreshti(t('m33_service'), v.sherbimi)}
        {v.radha_nr ? rreshti(t('m33_queue_no'), `#${v.radha_nr}`) : null}
        {v.mberriti_me ? rreshti(t('m33_arrived_at'), oraLokale(v.mberriti_me)) : null}
        {v.nisi_me ? rreshti(t('m33_started_at'), oraLokale(v.nisi_me)) : null}
        {v.perfundoi_me ? rreshti(t('m33_finished_at'), oraLokale(v.perfundoi_me)) : null}
        {v.arsyeja ? rreshti(t('m33_reason'), v.arsyeja) : null}
        {dita.publik ? null : rreshti(t('m33_paid'), `${euro(v.paguar)} / ${euro(v.cmimi)}`)}
      </View>
      <View style={[s.mbeshtjell, { gap: 10 }]}>
        {pagueshme && kryesor && kryesor !== 'PAGUAJ' ? (
          <ButoniMeIkone ikona="arka" titulli={t('m33_do_PAGUAJ')} onPress={() => onPaguaj(v)} />
        ) : null}
        {v.statusi === 'E_CAKTUAR' ? (
          <ButoniMeIkone ikona="kalendar" titulli={t('m33_move')} onPress={() => setMenyra('zhvendos')} />
        ) : null}
        {v.statusi === 'E_CAKTUAR' && kaluar ? (
          <ButoniMeIkone ikona="pritje" titulli={t('m33_do_NUK_ERDHI')} onPress={() => bej('NUK_ERDHI')} />
        ) : null}
        {v.statusi === 'E_CAKTUAR' || v.statusi === 'NE_PRITJE' ? (
          <ButoniMeIkone lloji="rrezik" ikona="anuluar" titulli={t('m33_cancel_visit')} onPress={() => setMenyra('anulo')} />
        ) : null}
      </View>
    </Dritarja>
  );
}

export function ZgjedhjaEArsyes({ opsionet, vlera, onNdrysho }: { opsionet: CelesiM5[]; vlera: string; onNdrysho: (v: string) => void }) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  return (
    <View style={{ gap: 12 }}>
      <View style={s.mbeshtjell}>
        {opsionet.map((o) => (
          <Cipi key={o} label={t(o)} aktiv={vlera === t(o)} onPress={() => onNdrysho(t(o))} />
        ))}
      </View>
      <Fusha label={t('m33_reason')} value={vlera} onChangeText={onNdrysho} maxLength={200} />
    </View>
  );
}

// ---------------------------------------------------------------
// Profili administrativ i pacientit
// ---------------------------------------------------------------

export function DritarjaEPacientit({
  id,
  onMbyll,
  onCakto,
  onHapViziten,
  onNdryshim,
}: {
  id: string;
  onMbyll: () => void;
  onCakto: (k: Klienti, meTermin: boolean) => void;
  onHapViziten: (v: Vizita) => void;
  onNdryshim: () => void;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const { data: k, gabim, rifresko } = useLeximi(() => merrKlientin(id), id);
  const [ndrysho, setNdrysho] = useState(false);
  const [mjeku, setMjeku] = useState<string | null>(null);
  const mjeket = mjeketEHistorikut(k?.vizitat ?? []);
  const vizitat = (k?.vizitat ?? []).filter((v) => !mjeku || v.mjeku_id === mjeku);
  const borxhi = (k?.vizitat ?? []).filter((v) => v.statusi === 'PERFUNDUAR').reduce((a, v) => a + mbetja(v), 0);

  return (
    <Dritarja
      hapur
      titulli={k ? `${k.emri} ${k.mbiemri}` : t('m33_patient')}
      nentitulli={k?.datelindja ? shfaqDaten(k.datelindja) : undefined}
      onMbyll={onMbyll}
      fundi={
        k && !ndrysho ? (
          <>
            <ButoniMeIkone shtrire ikona="pranuar" titulli={t('m33_walk_in_confirm')} onPress={() => onCakto(k, false)} />
            <ButoniMeIkone shtrire lloji="kryesor" ikona="kalendar" titulli={t('m33_book')} onPress={() => onCakto(k, true)} />
          </>
        ) : undefined
      }
    >
      <GabimiNeDritare teksti={gabim} />
      {!k && !gabim ? <ActivityIndicator color={c.accent} /> : null}
      {k && ndrysho ? (
        <FormulariIPacientit
          fillimi={k}
          onAnulo={() => setNdrysho(false)}
          onRuajtur={() => {
            setNdrysho(false);
            rifresko();
            onNdryshim();
          }}
        />
      ) : null}
      {k && !ndrysho ? (
        <>
          <View style={[s.mbeshtjell, { gap: 10 }]}>
            <ButoniMeIkone ikona="telefoni" titulli={k.telefoni} onPress={() => void Linking.openURL(`tel:${k.telefoni}`).catch(() => undefined)} />
            <ButoniMeIkone ikona="ndrysho" titulli={t('m33_edit')} onPress={() => setNdrysho(true)} />
          </View>
          {borxhi > 0 && !k.publik ? (
            <Text style={{ color: c.danger, fontWeight: '700', fontSize: 15 }}>{t('m33_debt', { shuma: euro(borxhi) })}</Text>
          ) : null}
          <Text style={s.titull}>{t('m34_history')}</Text>
          {k.vizitat.length === 0 ? <Text style={s.muted}>{t('m33_no_visits')}</Text> : null}
          {mjeket.length > 1 ? (
            <View style={s.mbeshtjell}>
              <Cipi label={t('m34_all_doctors')} nen={t('m34_visits_n', { n: k.vizitat.length })} aktiv={!mjeku} onPress={() => setMjeku(null)} />
              {mjeket.map((m) => (
                <Cipi key={m.id} label={m.emri} nen={t('m34_visits_n', { n: m.n })} aktiv={mjeku === m.id} onPress={() => setMjeku(m.id)} />
              ))}
            </View>
          ) : null}
          {vizitat.length > 0 && !k.publik ? (
            <Text style={s.metrika}>
              {`${t('m34_visits_n', { n: vizitat.length })} · ${t('m34_paid_total', { shuma: euro(vizitat.reduce((x, v) => x + v.paguar, 0)) })}`}
            </Text>
          ) : null}
          {vizitat.map((v) => (
            <Pressable
              key={v.id}
              onPress={() => onHapViziten(v)}
              accessibilityRole="button"
              style={({ pressed }) => [s.blloku, { padding: 14, gap: 8 }, pressed && { opacity: 0.75 }]}
            >
              <View style={[s.mbeshtjell, { justifyContent: 'space-between' }]}>
                <Text style={s.emri}>{`${shfaqDaten(dataLokale(v.fillon_me))} · ${oraLokale(v.fillon_me)}`}</Text>
                <StatusiIVizitesEtiketa statusi={v.statusi} />
              </View>
              <Text style={s.muted}>{`${v.mjeku} · ${v.sherbimi}`}</Text>
              {k.publik ? null : <PagesatEVizites v={v} />}
            </Pressable>
          ))}
        </>
      ) : null}
    </Dritarja>
  );
}

/** M34: pagesat e nje vizite: data, menyra, numri i vertetimit dhe shuma; e anuluara mbetet e shenuar. */
function PagesatEVizites({ v }: { v: VizitaMePagesa }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const pret = v.statusi === 'PERFUNDUAR' ? mbetja(v) : 0;
  if (!v.pagesat) return <Text style={s.muted}>{`${euro(v.paguar)} / ${euro(v.cmimi)}`}</Text>;
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.borderSoft, paddingTop: 8 }}>
      {v.pagesat.length === 0 && pret === 0 ? <Text style={s.muted}>{t('m34_no_payment')}</Text> : null}
      {v.pagesat.map((p) => (
        <View key={p.id} style={[s.rreshti, { justifyContent: 'space-between' }]}>
          <Text style={[s.muted, { flexShrink: 1 }]}>
            {[
              `${shfaqDaten(dataLokale(p.marre_me))} ${oraLokale(p.marre_me)}`,
              t(`m33_pm_${p.menyra}` as CelesiM5),
              t('m34_receipt_no', { n: p.numri }),
              p.anuluar_me ? t('m34_voided') : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <Text style={[s.emri, { fontSize: 15 }, !!p.anuluar_me && { color: c.textFaint, textDecorationLine: 'line-through' }]}>{euro(p.shuma)}</Text>
        </View>
      ))}
      {pret > 0 ? <Text style={{ color: c.danger, fontWeight: '700', fontSize: 14 }}>{t('m33_debt', { shuma: euro(pret) })}</Text> : null}
    </View>
  );
}
