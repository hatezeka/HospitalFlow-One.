import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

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
  AktivitetiIMjekut,
  FaqjaEProfilit,
  NdihmaEInfermieres,
  PasqyraEMjekut,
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

/**
 * Rolet qe hapin modulin Mjek & Infermier. Pacienti (M10) ka aplikacionin e
 * vet (`features/pacienti`) dhe njihet vetem me kod regjistri, pa emer.
 * Ekrani i pastrimit (kerkesat_pastrimit) mbetet per personelin e pastrimit.
 */
export const ROLET_E_KUJDESIT: readonly Roli[] = ['NURSE', 'HEAD_NURSE', 'DOCTOR'];

export type SherbimiIZgjedhur = { kategoria: string; pershkrimi: string; titulli: string };

type Pamja =
  | { lloji: 'home' }
  | { lloji: 'kerkesa'; id: string }
  | { lloji: 'eskalimi'; id: string }
  | { lloji: 'e_re'; sherbimi?: SherbimiIZgjedhur }
  | { lloji: 'kartela'; id: string }
  | { lloji: 'dorezimi' }
  | { lloji: 'rregullat' }
  | { lloji: 'ftesat'; hap?: string }
  | { lloji: 'skaneri'; kodi?: string }
  | { lloji: 'etiketat' }
  | { lloji: 'dhomat' }
  | { lloji: 'stafi' }
  | { lloji: 'ftese_e_re'; hospitalizimi?: string; etiketa?: string; termini?: TerminiIZyres };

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
          { celesi: 'pasqyra', label: t('m6_tab_overview'), ikona: 'grafik' },
          { celesi: 'aktiviteti', label: t('m6_tab_activity'), ikona: 'historia' },
          { celesi: 'profili', label: t('m6_tab_profile'), ikona: 'pacient' },
        ]
      : [
          { celesi: 'kreu', label: t('m6_tab_home'), ikona: 'shtepi' },
          { celesi: 'pacientet', label: t('m10_tab_patients'), ikona: 'carcafe' },
          { celesi: 'detyrat', label: t('m11_tab_tasks'), ikona: 'kryer' },
          { celesi: 'termin', label: t('m6_tab_book'), ikona: 'kalendar' },
          { celesi: 'ndihma', label: t('m6_tab_help'), ikona: 'info' },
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
      return <DetajetEKerkeses kerkesaId={pamja.id} userId={userId} roli={roli} onKthehu={home} />;
    }

    if (pamja.lloji === 'kartela') {
      return (
        <KartelaEPacientit
          hospitalizimiId={pamja.id}
          userId={userId}
          eshteMjek={roli === 'DOCTOR'}
          onKthehu={home}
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
      return <EkraniISkanerit kodiFillestar={pamja.kodi} onKthehu={() => setPamja({ lloji: 'ftesat' })} />;
    }

    if (pamja.lloji === 'ftese_e_re') {
      const kthehu = () =>
        pamja.termini
          ? home()
          : kartelaEFundit && pamja.hospitalizimi
            ? setPamja({ lloji: 'kartela', id: kartelaEFundit })
            : setPamja({ lloji: 'ftesat' });
      return (
        <FtesaERe hospitalizimiId={pamja.hospitalizimi} etiketa={pamja.etiketa} termini={pamja.termini} onKthehu={kthehu} />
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
      return <DetajetEEskalimit eskalimiId={pamja.id} onKthehu={home} />;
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
        />
      );
    }
    if (roli !== 'DOCTOR' && skeda === 'detyrat') {
      return (
        <RadhaEDetyrave
          key={rifresko}
          userId={userId}
          onHapKartelen={(id) => setPamja({ lloji: 'kartela', id })}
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
    if (roli === 'DOCTOR' && skeda === 'pasqyra') return <PasqyraEMjekut key={rifresko} userId={userId} />;
    if (roli === 'DOCTOR' && skeda === 'aktiviteti') {
      return (
        <AktivitetiIMjekut key={rifresko} userId={userId} onHap={(id) => setPamja({ lloji: 'eskalimi', id })} />
      );
    }
    if (roli !== 'DOCTOR' && skeda === 'termin') return <TerminIRi key={rifresko} userId={userId} />;
    if (roli !== 'DOCTOR' && skeda === 'ndihma') return <NdihmaEInfermieres />;

    if (roli === 'DOCTOR') {
      return (
        <MjekuHome
          key={rifresko}
          userId={userId}
          emri={emri}
          onHap={(id) => setPamja({ lloji: 'eskalimi', id })}
          onTerminePritje={setTerminePritje}
          siper={
            <>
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
        onKerkeseERe={() => setPamja({ lloji: 'e_re' })}
        siper={
          <>
            <AgjendaESotme userId={userId} roli="infermiere" onHap={() => setSkeda('termin')} />
            <KartaEFtesave onHap={() => setPamja({ lloji: 'ftesat' })} />
            <KartaEDhomave onHap={() => setPamja({ lloji: 'dhomat' })} />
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
