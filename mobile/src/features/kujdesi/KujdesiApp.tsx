import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { TemaERolit, useTema } from '@/tema/tema';

import { merrProfilin, type Roli } from './api';
import DetajetEEskalimit from './DetajetEEskalimit';
import DetajetEKerkeses from './DetajetEKerkeses';
import InfermieriHome from './InfermieriHome';
import KerkeseERe from './KerkeseERe';
import MjekuHome from './MjekuHome';
import { inicialetE } from './Pasqyra';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import {
  FaqjaEProfilit,
  ShiritiPoshte,
  type SkedaEShiritit,
} from './FaqetEPasqyres';
import { AgjendaESotme, OrariIMjekut, TerminIRi } from './Terminet';
import PacientetEShtruar from '../pacienti/PacientetEShtruar';
import { DetyratEDerguara } from '../kartela/DetyratEDerguara';
import DorezimiINderrimit from '../kartela/DorezimiINderrimit';
import { KerkesatEVonuara, RregullatEEskalimit } from '../kartela/Eskalimi';
import KartelaEPacientit from '../kartela/KartelaEPacientit';
import RadhaEDetyrave from '../kartela/RadhaEDetyrave';
import FtesaERe, { type TerminiIZyres } from '../lokacionet/FtesaERe';
import FtesatEStafit, { KartaEFtesave } from '../lokacionet/FtesatEStafit';
import EkraniISkanerit from '../lokacionet/SkaneriIVendit';
import EtiketatQR from '../lokacionet/EtiketatQR';
import DhomatMeStatus, { KartaEDhomave } from '../dhomat/DhomatMeStatus';
import StafiDheRepartet, { KartaEStafit } from '../stafi/StafiDheRepartet';
import type { Hapja } from '../njoftimet/push';
import type { FiltriIRadhes } from '../smart/api';
import { OrientimiDemo } from '../lokacionet/OrientimiDemo';
import { KreuIMjekutSmart } from '../smart/KreuIMjekut';
import { VeprimetEShpejta } from '../smart/perbashket';
import { RadhaEInfermieres } from '../smart/RadhaEInfermieres';
import { RaportetEPaKonfirmuara } from '../smart/RaportetEPaKonfirmuara';
import { KartaEKonsultimeve, KartaERezultateve, Konsultimet, RaundiIMjekut } from '../smart/Mjeku';
import { KartaETurnit } from '../smart/PasqyraETurnit';
import { ZgjedhPacientin } from '../smart/ZgjedhPacientin';
import { KartaEPacienteveTeKlinikes } from '../recepsioni/KartaEMjekut';
import { KartaEKerkesaveTePacienteve } from '../smart/KerkesatEPacienteve';
import { KokaEDetajit } from './ui';

/**
 * Rolet qe hapin modulin Mjek & Infermier. Pacienti (M10) ka aplikacionin e
 * vet (`features/pacienti`) dhe njihet vetem me kod regjistri, pa emer.
 * Ekrani i pastrimit (kerkesat_pastrimit) mbetet per personelin e pastrimit.
 */
export const ROLET_E_KUJDESIT: readonly Roli[] = ['NURSE', 'HEAD_NURSE', 'DOCTOR'];

export type SherbimiIZgjedhur = { kategoria: string; pershkrimi: string; titulli: string };

type Pamja =
  | { lloji: 'home' }
  | { lloji: 'kerkesa'; id: string; ngaRadha?: FiltriIRadhes }
  | { lloji: 'eskalimi'; id: string }
  | { lloji: 'e_re'; sherbimi?: SherbimiIZgjedhur }
  | {
      lloji: 'kartela';
      id: string;
      ngaRadha?: FiltriIRadhes;
      seksioni?: 'dokumentimi';
      ngaEskalimi?: string;
      /** M27: "prapa" kthehet te raundi ose te konsultimet, jo te Kreu. */
      ngaEkrani?: 'raundi' | 'konsultimet';
      /** UX04: detyra qe hapet e para dhe e theksuar. */
      detyra?: string;
    }
  | { lloji: 'dorezimi' }
  | { lloji: 'rregullat' }
  | { lloji: 'ftesat'; hap?: string }
  | { lloji: 'skaneri'; kodi?: string; kthehuNeKreu?: boolean }
  | { lloji: 'radha'; filtri: FiltriIRadhes }
  | { lloji: 'detyrat_derguara' }
  | { lloji: 'etiketat' }
  | { lloji: 'dhomat' }
  // M30: harta me dhomen si destinacion; "prapa" kthehet te ekrani nga u hap (kerkesa, eskalimi, kartela).
  | { lloji: 'harta'; kodi: string; kthehu: Pamja }
  | { lloji: 'stafi' }
  | { lloji: 'ftese_e_re'; hospitalizimi?: string; etiketa?: string; termini?: TerminiIZyres; ngaKreu?: boolean }
  | { lloji: 'zgjidh_pacientin' }
  | { lloji: 'raundi' }
  | { lloji: 'konsultimet' };

/**
 * Hyrja e modulit Mjek & Infermier (M5). Zgjedh panelin sipas rolit
 * te lexuar nga `user_roles`. Navigimi mbahet me gjendje, njesoj si
 * ne pjesen ekzistuese te aplikacionit.
 */
export default function KujdesiApp({
  roli,
  userId,
  email,
  onDil,
  ftesaId,
  vendKodi,
  hapja,
}: {
  roli: Roli;
  userId: string;
  email: string;
  onDil: () => void;
  /** Ftesa e hapur nga link-u `hospitalflow://ftesa/<id>` (vetem id opake). */
  ftesaId?: string;
  /** Kodi i vendit nga link-u `hospitalflow://vend/<kodi>` (N2). */
  vendKodi?: string;
  /** Ekrani nga njoftimi push (A2); te dhenat i lexon ekrani me RLS. */
  hapja?: Hapja;
}) {
  const { c } = useTema();
  // Ne laptop ekranet qendrojne ne mes me gjeresi maksimale.
  const mbeshtjell = (permbajtja: ReactNode) => (
    <View style={{ flex: 1, backgroundColor: c.background, alignItems: 'center' }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 980 }}>{permbajtja}</View>
    </View>
  );
  const [pamja, setPamja] = useState<Pamja>(() =>
    vendKodi
      ? { lloji: 'skaneri', kodi: vendKodi }
      : ftesaId
        ? { lloji: 'ftesat', hap: ftesaId }
        : hapja?.lloji === 'kerkese'
          ? { lloji: 'kerkesa', id: hapja.id }
          : hapja?.lloji === 'eskalim'
            ? { lloji: 'eskalimi', id: hapja.id }
            : hapja?.lloji === 'dhomat'
              ? { lloji: 'dhomat' }
              : { lloji: 'home' }
  );
  // Kthimi nga ftesa e re: te kartela nese erdhi prej saj.
  const [kartelaEFundit, setKartelaEFundit] = useState<string | null>(null);
  // Rritet pas cdo kthimi ne home, qe lista te lexohet perseri.
  const [rifresko, setRifresko] = useState(0);

  // Emri i plote nga profili (M6); pa profil perdoret pjesa e email-it.
  const [emri, setEmri] = useState(email.split('@')[0] ?? '');
  const [specialiteti, setSpecialiteti] = useState<string | null>(null);
  useEffect(() => {
    let aktiv = true;
    void merrProfilin().then((p) => {
      if (aktiv && p) {
        setEmri(`${roli === 'DOCTOR' ? 'Dr. ' : ''}${p.emri} ${p.mbiemri}`);
        setSpecialiteti(p.specialiteti);
      }
    });
    return () => {
      aktiv = false;
    };
  }, [roli]);
  // Faqja e zgjedhur ne shiritin poshte.
  const [skeda, setSkeda] = useState(() => (hapja?.lloji === 'detyrat' && roli !== 'DOCTOR' ? 'detyrat' : 'kreu'));
  const [terminePritje, setTerminePritje] = useState(0);
  const { t } = useGjuha();
  const skedat: SkedaEShiritit[] =
    roli === 'DOCTOR'
      ? [
          { celesi: 'kreu', label: t('m6_tab_home'), ikona: 'shtepi' },
          { celesi: 'orari', label: t('m6_tab_schedule'), ikona: 'kalendar', numri: terminePritje },
          { celesi: 'pacientet', label: t('m10_tab_patients'), ikona: 'carcafe' },
          // Faza 8 (harta): mjeku gjen dhomat e pacienteve dhe rrugen deri aty.
          { celesi: 'harta', label: t('m29_map_tab'), ikona: 'harta' },
          { celesi: 'profili', label: t('m6_tab_profile'), ikona: 'pacient' },
        ]
      : [
          { celesi: 'kreu', label: t('m6_tab_home'), ikona: 'shtepi' },
          { celesi: 'pacientet', label: t('m10_tab_patients'), ikona: 'carcafe' },
          { celesi: 'detyrat', label: t('m11_tab_tasks'), ikona: 'kryer' },
          { celesi: 'termin', label: t('m6_tab_book'), ikona: 'kalendar' },
          { celesi: 'ndihma', label: t('m29_map_tab'), ikona: 'harta' },
          { celesi: 'profili', label: t('m6_tab_profile'), ikona: 'pacient' },
        ];

  const home = () => {
    setRifresko((n) => n + 1);
    setPamja({ lloji: 'home' });
  };

  const ekrani = (() => {
    if (pamja.lloji === 'e_re') {
      return (
        <KerkeseERe
          sherbimi={pamja.sherbimi}
          onAnulo={home}
          onSukses={home}
        />
      );
    }

    if (pamja.lloji === 'kerkesa') {
      const ngaRadha = pamja.ngaRadha;
      return (
        <DetajetEKerkeses
          kerkesaId={pamja.id}
          userId={userId}
          roli={roli}
          onKthehu={ngaRadha ? () => setPamja({ lloji: 'radha', filtri: ngaRadha }) : home}
          onHarta={(kodi) => setPamja({ lloji: 'harta', kodi, kthehu: pamja })}
        />
      );
    }

    if (pamja.lloji === 'harta') {
      const kthehu = pamja.kthehu;
      return <OrientimiDemo kodiFillestar={pamja.kodi} onKthehu={() => setPamja(kthehu)} />;
    }

    if (pamja.lloji === 'kartela') {
      const ngaRadha = pamja.ngaRadha;
      return (
        <KartelaEPacientit
          // UX-S0 (R-08): pacient tjeter = ekran i ri; asnje formular ose e dhene nuk kalon nga pacienti i meparshem.
          key={pamja.id}
          hospitalizimiId={pamja.id}
          userId={userId}
          eshteMjek={roli === 'DOCTOR'}
          seksioniFillestar={pamja.seksioni}
          detyraFokus={pamja.detyra}
          onKthehu={
            ngaRadha
              ? () => setPamja({ lloji: 'radha', filtri: ngaRadha })
              : pamja.ngaEskalimi
                ? () => setPamja({ lloji: 'eskalimi', id: pamja.ngaEskalimi as string })
                : pamja.ngaEkrani
                  ? () => setPamja({ lloji: pamja.ngaEkrani as 'raundi' | 'konsultimet' })
                  : home
          }
          onHarta={(kodi) => setPamja({ lloji: 'harta', kodi, kthehu: pamja })}
          onFto={(etiketa) => {
            setKartelaEFundit(pamja.id);
            setPamja({ lloji: 'ftese_e_re', hospitalizimi: pamja.id, etiketa });
          }}
        />
      );
    }

    if (pamja.lloji === 'ftesat') {
      return (
        <FtesatEStafit
          hapId={pamja.hap}
          onKthehu={home}
          onFtesaERe={() => {
            setKartelaEFundit(null);
            setPamja({ lloji: 'ftese_e_re' });
          }}
          onSkano={() => setPamja({ lloji: 'skaneri' })}
          onEtiketat={roli === 'HEAD_NURSE' ? () => setPamja({ lloji: 'etiketat' }) : undefined}
        />
      );
    }

    if (pamja.lloji === 'etiketat') {
      return <EtiketatQR onKthehu={() => setPamja({ lloji: 'ftesat' })} />;
    }

    if (pamja.lloji === 'skaneri') {
      return (
        <EkraniISkanerit
          kodiFillestar={pamja.kodi}
          onKthehu={pamja.kthehuNeKreu ? home : () => setPamja({ lloji: 'ftesat' })}
        />
      );
    }

    if (pamja.lloji === 'ftese_e_re') {
      const kthehu = () =>
        pamja.termini || pamja.ngaKreu
          ? home()
          : kartelaEFundit && pamja.hospitalizimi
            ? setPamja({ lloji: 'kartela', id: kartelaEFundit })
            : setPamja({ lloji: 'ftesat' });
      return (
        <FtesaERe hospitalizimiId={pamja.hospitalizimi} etiketa={pamja.etiketa} termini={pamja.termini} onKthehu={kthehu} />
      );
    }

    if (pamja.lloji === 'raundi') {
      return <RaundiIMjekut onKthehu={home} onHapKartelen={(id) => setPamja({ lloji: 'kartela', id, ngaEkrani: 'raundi' })} />;
    }
    if (pamja.lloji === 'konsultimet') {
      return <Konsultimet userId={userId} onKthehu={home} onHapKartelen={(id) => setPamja({ lloji: 'kartela', id, ngaEkrani: 'konsultimet' })} />;
    }

    if (pamja.lloji === 'zgjidh_pacientin') {
      return (
        <ZgjedhPacientin
          onKthehu={home}
          onZgjidh={(hospitalizimi, etiketa) => setPamja({ lloji: 'ftese_e_re', hospitalizimi, etiketa, ngaKreu: true })}
        />
      );
    }

    if (pamja.lloji === 'radha') {
      const filtri = pamja.filtri;
      return (
        <RadhaEInfermieres
          filtriFillestar={filtri}
          onHapKerkesen={(id) => setPamja({ lloji: 'kerkesa', id, ngaRadha: filtri })}
          onHapKartelen={(id, detyra) => setPamja({ lloji: 'kartela', id, ngaRadha: filtri, detyra })}
          onKthehu={home}
        />
      );
    }
    if (pamja.lloji === 'detyrat_derguara') {
      return (
        <View style={{ flex: 1 }}>
          <KokaEDetajit titulli={t('m12_sent_tasks')} onKthehu={home} />
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
            <DetyratEDerguara teGjithaFillimisht onHap={(id) => setPamja({ lloji: 'kartela', id })} />
          </ScrollView>
        </View>
      );
    }
    if (pamja.lloji === 'dorezimi') return <DorezimiINderrimit onKthehu={home} />;
    if (pamja.lloji === 'dhomat') {
      return (
        <DhomatMeStatus
          onKthehu={home}
          inspektues={roli === 'NURSE' || roli === 'HEAD_NURSE'}
          menaxher={roli === 'HEAD_NURSE'}
        />
      );
    }
    if (pamja.lloji === 'stafi') return <StafiDheRepartet onKthehu={home} />;
    if (pamja.lloji === 'rregullat') return <RregullatEEskalimit onKthehu={home} />;

    if (pamja.lloji === 'eskalimi') {
      const eskalimiId = pamja.id;
      return (
        <DetajetEEskalimit
          eskalimiId={eskalimiId}
          onKthehu={home}
          onHapPacientin={(id) => setPamja({ lloji: 'kartela', id, ngaEskalimi: eskalimiId })}
          onHarta={(kodi) => setPamja({ lloji: 'harta', kodi, kthehu: pamja })}
        />
      );
    }

    if (skeda === 'profili') {
      return (
        <FaqjaEProfilit
          emri={emri}
          roli={t(roli === 'DOCTOR' ? 'm5_rl_doctor' : roli === 'HEAD_NURSE' ? 'm17_role_head_nurse' : 'm5_rl_nurse')}
          inicialet={inicialetE(emri, roli === 'DOCTOR' ? 'MJ' : 'IN')}
          specialiteti={specialiteti ? t(`m6_sp_${specialiteti}` as CelesiM5) : null}
          onDil={onDil}
        />
      );
    }
    if (skeda === 'pacientet') {
      return (
        <PacientetEShtruar
          key={rifresko}
          eshteMjek={roli === 'DOCTOR'}
          onHap={(id) => setPamja({ lloji: 'kartela', id })}
          onFtesat={() => setPamja({ lloji: 'ftesat' })}
          onHarta={(kodi) => setPamja({ lloji: 'harta', kodi, kthehu: pamja })}
        />
      );
    }
    if (roli !== 'DOCTOR' && skeda === 'detyrat') {
      return (
        <RadhaEDetyrave
          key={rifresko}
          userId={userId}
          onHapKartelen={(id, detyra) => setPamja({ lloji: 'kartela', id, detyra })}
          onDorezimi={() => setPamja({ lloji: 'dorezimi' })}
          kryeinfermiere={roli === 'HEAD_NURSE'}
        />
      );
    }
    if (roli === 'DOCTOR' && skeda === 'orari')
      return (
        <OrariIMjekut
          key={rifresko}
          userId={userId}
          onTerminePritje={setTerminePritje}
          onFtoNeZyre={(x, emri) =>
            setPamja({
              lloji: 'ftese_e_re',
              termini: { id: x.id, marresi: x.infermieri_id, emri, fillon: x.fillon_me, mbaron: x.mbaron_me },
            })
          }
        />
      );
    if (roli !== 'DOCTOR' && skeda === 'termin') return <TerminIRi key={rifresko} userId={userId} />;
    // Skeda e katert e infermieres: skema DEMO e spitalit dhe orientimi deri te dhoma.
    if (roli !== 'DOCTOR' && skeda === 'ndihma') return <OrientimiDemo key={rifresko} />;
    if (roli === 'DOCTOR' && skeda === 'harta') return <OrientimiDemo key={rifresko} />;

    if (roli === 'DOCTOR') {
      return (
        <MjekuHome
          key={rifresko}
          userId={userId}
          emri={emri}
          onHap={(id) => setPamja({ lloji: 'eskalimi', id })}
          onTerminePritje={setTerminePritje}
          vemendja={(zgjidhSkeden) => (
            <>
              <KartaEPacienteveTeKlinikes userId={userId} />
              <KartaEKerkesaveTePacienteve onHapKartelen={(id) => setPamja({ lloji: 'kartela', id })} />
              <KreuIMjekutSmart
                userId={userId}
                onDestinacioni={(d) => {
                  if (d === 'eskalimet') zgjidhSkeden('te_reja');
                  else if (d === 'eskalimet_ne_rishikim') zgjidhSkeden('ne_rishikim');
                  else if (d === 'detyrat') setPamja({ lloji: 'detyrat_derguara' });
                  else setSkeda(d);
                }}
              />
              <KartaEKonsultimeve onHap={() => setPamja({ lloji: 'konsultimet' })} />
              <KartaERezultateve onHap={(id, detyra) => setPamja({ lloji: 'kartela', id, detyra })} />
              <RaportetEPaKonfirmuara
                onHap={(id) => setPamja({ lloji: 'kartela', id, seksioni: 'dokumentimi' })}
              />
            </>
          )}
          siper={
            <>
              <VeprimetEShpejta
                veprimet={[
                  { celesi: 'raundi', label: t('m27_qa_round'), ikona: 'carcafe', onPress: () => setPamja({ lloji: 'raundi' }) },
                  { celesi: 'konsultimet', label: t('m27_qa_consults'), ikona: 'mjeku', onPress: () => setPamja({ lloji: 'konsultimet' }) },
                  { celesi: 'skano', label: t('m24_qa_scan'), ikona: 'qr', onPress: () => setPamja({ lloji: 'skaneri', kthehuNeKreu: true }) },
                  { celesi: 'vendi', label: t('m24_qa_invite'), ikona: 'dergo', onPress: () => setPamja({ lloji: 'zgjidh_pacientin' }) },
                  { celesi: 'pacientet', label: t('m10_tab_patients'), ikona: 'carcafe', onPress: () => setSkeda('pacientet') },
                  { celesi: 'orari', label: t('m6_tab_schedule'), ikona: 'kalendar', onPress: () => setSkeda('orari') },
                ]}
              />
              <AgjendaESotme userId={userId} roli="mjek" onHap={() => setSkeda('orari')} />
              <KartaEFtesave onHap={() => setPamja({ lloji: 'ftesat' })} />
              <DetyratEDerguara onHap={(id) => setPamja({ lloji: 'kartela', id })} />
            </>
          }
          onDil={onDil}
        />
      );
    }

    return (
      <InfermieriHome
        key={rifresko}
        userId={userId}
        emri={emri}
        kryeinfermiere={roli === 'HEAD_NURSE'}
        onHap={(id) => setPamja({ lloji: 'kerkesa', id })}
        onHapDetyren={(id, detyra) => setPamja({ lloji: 'kartela', id, detyra })}
        onKerkeseERe={() => setPamja({ lloji: 'e_re' })}
        siper={
          <>
            <VeprimetEShpejta
              veprimet={[
                { celesi: 'skano', label: t('m24_qa_scan'), ikona: 'qr', onPress: () => setPamja({ lloji: 'skaneri', kthehuNeKreu: true }) },
                { celesi: 'dhomat', label: t('m24_qa_rooms'), ikona: 'pastrim', onPress: () => setPamja({ lloji: 'dhomat' }) },
                { celesi: 'dorezimi', label: t('m24_qa_handover'), ikona: 'historia', onPress: () => setPamja({ lloji: 'dorezimi' }) },
                { celesi: 'detyrat', label: t('m11_tab_tasks'), ikona: 'kryer', onPress: () => setSkeda('detyrat') },
              ]}
            />
            <AgjendaESotme userId={userId} roli="infermiere" onHap={() => setSkeda('termin')} />
            <KartaEFtesave onHap={() => setPamja({ lloji: 'ftesat' })} />
            <KartaEDhomave onHap={() => setPamja({ lloji: 'dhomat' })} />
            {roli === 'HEAD_NURSE' ? (
              <KartaETurnit
                onRadha={(filtri) => setPamja({ lloji: 'radha', filtri })}
                onDhomat={() => setPamja({ lloji: 'dhomat' })}
                onDorezimi={() => setPamja({ lloji: 'dorezimi' })}
              />
            ) : null}
            {roli === 'HEAD_NURSE' ? (
              <KerkesatEVonuara
                onHap={(id) => setPamja({ lloji: 'kerkesa', id })}
                onRregullat={() => setPamja({ lloji: 'rregullat' })}
              />
            ) : null}
            {roli === 'HEAD_NURSE' ? <KartaEStafit onHap={() => setPamja({ lloji: 'stafi' })} /> : null}
          </>
        }
        onDil={onDil}
      />
    );
  })();

  return (
    <TemaERolit roli={roli === 'DOCTOR' ? 'mjek' : 'infermiere'}>
      {mbeshtjell(
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1 }}>{ekrani}</View>
          {pamja.lloji === 'home' ? (
            <ShiritiPoshte skedat={skedat} aktive={skeda} onZgjidh={setSkeda} />
          ) : null}
        </View>
      )}
    </TemaERolit>
  );
}
