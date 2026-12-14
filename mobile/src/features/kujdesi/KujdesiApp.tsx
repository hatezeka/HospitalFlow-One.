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
import {
  AktivitetiIMjekut,
  NdihmaEInfermieres,
  PasqyraEMjekut,
  ShiritiPoshte,
  type SkedaEShiritit,
} from './FaqetEPasqyres';
import { OrariIMjekut, TerminIRi } from './Terminet';

/**
 * Rolet qe hapin modulin Mjek & Infermier. Vetem stafi: aplikacioni nuk ka
 * llogari pacientesh dhe nuk ruan te dhena pacienti. Ekrani i pastrimit
 * (kerkesat_pastrimit) mbetet per personelin e pastrimit.
 */
export const ROLET_E_KUJDESIT: readonly Roli[] = ['NURSE', 'HEAD_NURSE', 'DOCTOR'];

export type SherbimiIZgjedhur = { kategoria: string; pershkrimi: string; titulli: string };

type Pamja =
  | { lloji: 'home' }
  | { lloji: 'kerkesa'; id: string }
  | { lloji: 'eskalimi'; id: string }
  | { lloji: 'e_re'; sherbimi?: SherbimiIZgjedhur };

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
}: {
  roli: Roli;
  userId: string;
  email: string;
  onDil: () => void;
}) {
  const { c } = useTema();
  // Ne laptop ekranet qendrojne ne mes me gjeresi maksimale.
  const mbeshtjell = (permbajtja: ReactNode) => (
    <View style={{ flex: 1, backgroundColor: c.background, alignItems: 'center' }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 980 }}>{permbajtja}</View>
    </View>
  );
  const [pamja, setPamja] = useState<Pamja>({ lloji: 'home' });
  // Rritet pas cdo kthimi ne home, qe lista te lexohet perseri.
  const [rifresko, setRifresko] = useState(0);

  // Emri i plote nga profili (M6); pa profil perdoret pjesa e email-it.
  const [emri, setEmri] = useState(email.split('@')[0] ?? '');
  useEffect(() => {
    let aktiv = true;
    void merrProfilin().then((p) => {
      if (aktiv && p) setEmri(`${roli === 'DOCTOR' ? 'Dr. ' : ''}${p.emri} ${p.mbiemri}`);
    });
    return () => {
      aktiv = false;
    };
  }, [roli]);
  // Faqja e zgjedhur ne shiritin poshte.
  const [skeda, setSkeda] = useState('kreu');
  const [terminePritje, setTerminePritje] = useState(0);
  const { t } = useGjuha();
  const skedat: SkedaEShiritit[] =
    roli === 'DOCTOR'
      ? [
          { celesi: 'kreu', label: t('m6_tab_home'), ikona: 'shtepi' },
          { celesi: 'orari', label: t('m6_tab_schedule'), ikona: 'kalendar', numri: terminePritje },
          { celesi: 'pasqyra', label: t('m6_tab_overview'), ikona: 'grafik' },
          { celesi: 'aktiviteti', label: t('m6_tab_activity'), ikona: 'historia' },
        ]
      : [
          { celesi: 'kreu', label: t('m6_tab_home'), ikona: 'shtepi' },
          { celesi: 'termin', label: t('m6_tab_book'), ikona: 'kalendar' },
          { celesi: 'ndihma', label: t('m6_tab_help'), ikona: 'info' },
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

    if (pamja.lloji === 'eskalimi') {
      return <DetajetEEskalimit eskalimiId={pamja.id} onKthehu={home} />;
    }

    if (roli === 'DOCTOR' && skeda === 'orari') return <OrariIMjekut key={rifresko} userId={userId} />;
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
          onDil={onDil}
        />
      );
    }

    return (
      <InfermieriHome
        key={rifresko}
        userId={userId}
        emri={emri}
        onHap={(id) => setPamja({ lloji: 'kerkesa', id })}
        onKerkeseERe={() => setPamja({ lloji: 'e_re' })}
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
