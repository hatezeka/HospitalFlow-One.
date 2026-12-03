import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTema } from '@/tema/tema';

import type { Roli } from './api';
import DetajetEEskalimit from './DetajetEEskalimit';
import DetajetEKerkeses from './DetajetEKerkeses';
import InfermieriHome from './InfermieriHome';
import KerkeseERe from './KerkeseERe';
import MjekuHome from './MjekuHome';
import PacientiHome from './PacientiHome';

/**
 * Rolet qe hapin modulin Mjek & Infermier.
 * PATIENT nuk eshte ketu: ne projektin e ekipit cdo llogari e re merr
 * automatikisht rolin PATIENT (trigger assign_default_role), keshtu qe
 * pacienti vazhdon me ekranin ekzistues. Ekrani PacientiHome eshte gati
 * dhe aktivizohet duke shtuar 'PATIENT' ketu, kur ekipi ta vendose.
 */
export const ROLET_E_KUJDESIT: readonly Roli[] = ['NURSE', 'HEAD_NURSE', 'DOCTOR'];

type Pamja =
  | { lloji: 'home' }
  | { lloji: 'kerkesa'; id: string }
  | { lloji: 'eskalimi'; id: string }
  | { lloji: 'e_re' };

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

  const emri = email.split('@')[0] ?? '';
  const home = () => {
    setRifresko((n) => n + 1);
    setPamja({ lloji: 'home' });
  };

  const ekrani = (() => {
    if (pamja.lloji === 'e_re') {
      return <KerkeseERe ngaStafi={roli !== 'PATIENT'} onAnulo={home} onSukses={home} />;
    }

    if (pamja.lloji === 'kerkesa') {
      return <DetajetEKerkeses kerkesaId={pamja.id} userId={userId} roli={roli} onKthehu={home} />;
    }

    if (pamja.lloji === 'eskalimi') {
      return <DetajetEEskalimit eskalimiId={pamja.id} onKthehu={home} />;
    }

    if (roli === 'DOCTOR') {
      return (
        <MjekuHome
          key={rifresko}
          userId={userId}
          emri={emri}
          onHap={(id) => setPamja({ lloji: 'eskalimi', id })}
          onDil={onDil}
        />
      );
    }

    if (roli === 'PATIENT') {
      return (
        <PacientiHome
          key={rifresko}
          userId={userId}
          emri={emri}
          onHap={(id) => setPamja({ lloji: 'kerkesa', id })}
          onKerkoNdihme={() => setPamja({ lloji: 'e_re' })}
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

  return mbeshtjell(ekrani);
}
