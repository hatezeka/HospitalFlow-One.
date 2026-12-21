import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { Butoni, Etiketa, njofto } from '../kujdesi/ui';
import type { Lokacioni } from '../lokacionet/api';
import {
  LLOJET_E_LIDHJEVE,
  LLOJET_E_NYJEVE,
  QASJET,
  ROLET_E_ZONES,
  kufizo,
  lexoDistancen,
  llojiISugjeruar,
  metrat,
  type Lidhja,
  type LlojiILidhjes,
  type LlojiINyjes,
  type Nyja,
  type Qasja,
  type TeDhenatENyjes,
} from './api';

type T = ReturnType<typeof useGjuha>['t'];

/** Emri qe shfaqet per nyjen: emri i dhene, emri i vendit ose lloji. */
export const emriINyjes = (n: Pick<Nyja, 'emri' | 'lloji'>, t: T) => n.emri ?? t(`m30_n_${n.lloji}`);

function Cipa({ aktiv, label, onPress, disabled }: { aktiv: boolean; label: string; onPress: () => void; disabled?: boolean }) {
  const { s } = useStiletEKarteles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: aktiv, disabled }}
      style={[s.chip, aktiv && s.chipOn, disabled && { opacity: 0.5 }]}
    >
      <Text style={[s.chipText, aktiv && s.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Hapat({ label, vlera, onNdrysho }: { label: string; vlera: number; onNdrysho: (v: number) => void }) {
  const { s } = useStiletEKarteles();
  return (
    <View style={[s.row, { gap: 6 }]}>
      <Text style={[s.body, s.flex]}>
        {label}: {vlera}
      </Text>
      {[-5, -1, 1, 5].map((h) => (
        <Pressable
          key={h}
          style={s.chip}
          accessibilityRole="button"
          accessibilityLabel={`${label} ${h > 0 ? '+' : ''}${h}`}
          onPress={() => onNdrysho(kufizo(vlera + h))}
        >
          <Text style={s.chipText}>{h > 0 ? `+${h}` : h}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Forma e nyjes: e re (me llojin dhe, per dhomen, vendin) ose ekzistuese. Pozicioni
 * ndryshohet me hapa ne te njejten hapesire 0–100 si skema e katit.
 */
export function FormaENyjes({
  nyja,
  dhomatELira,
  iHapur,
  onRuaj,
  onAnulo,
  onFshi,
}: {
  /** null: nyje e re. */
  nyja: Nyja | null;
  dhomatELira: readonly Lokacioni[];
  iHapur: boolean;
  onRuaj: (d: TeDhenatENyjes & { lloji: LlojiINyjes; lokacioni: string | null }) => Promise<void>;
  onAnulo: () => void;
  onFshi?: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lloji, setLloji] = useState<LlojiINyjes>(nyja?.lloji ?? 'KORRIDOR');
  const [lokacioni, setLokacioni] = useState<string | null>(nyja?.lokacioni_id ?? null);
  const [emri, setEmri] = useState(nyja?.emri ?? '');
  const [x, setX] = useState(nyja?.x ?? 50);
  const [y, setY] = useState(nyja?.y ?? 50);
  const [aksesueshme, setAksesueshme] = useState(nyja?.aksesueshme ?? true);
  const [qasja, setQasja] = useState<Qasja>(nyja?.qasja ?? 'TE_GJITHE');
  const [rolet, setRolet] = useState<string[]>(nyja?.rolet ?? []);
  const [duke, setDuke] = useState(false);
  const eRe = nyja === null;

  const ruaj = async () => {
    if (eRe && lloji === 'DHOME' && !lokacioni) {
      njofto(t('m30_pick_room'));
      return;
    }
    if (qasja === 'KUFIZUAR' && rolet.length === 0) {
      njofto(t('m30_pick_roles'));
      return;
    }
    setDuke(true);
    try {
      await onRuaj({
        lloji,
        lokacioni,
        x,
        y,
        emri: emri.trim() || null,
        aksesueshme: lloji === 'SHKALLE' ? false : aksesueshme,
        qasja,
        rolet: qasja === 'KUFIZUAR' ? rolet : null,
      });
    } finally {
      setDuke(false);
    }
  };

  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={s.title}>{eRe ? t('m30_new_node') : emriINyjes(nyja, t)}</Text>
      {eRe ? (
        <>
          <Text style={s.label}>{t('m30_node_type')}</Text>
          <View style={s.wrap}>
            {LLOJET_E_NYJEVE.map((l) => (
              <Cipa key={l} aktiv={l === lloji} label={t(`m30_n_${l}`)} onPress={() => setLloji(l)} />
            ))}
          </View>
          {lloji === 'DHOME' ? (
            <>
              <Text style={s.label}>{t('m30_room')}</Text>
              {dhomatELira.length === 0 ? <Text style={s.faint}>{t('m30_all_rooms_placed')}</Text> : null}
              <View style={s.wrap}>
                {dhomatELira.map((d) => (
                  <Cipa key={d.id} aktiv={d.id === lokacioni} label={d.kodi} onPress={() => setLokacioni(d.id)} />
                ))}
              </View>
            </>
          ) : null}
        </>
      ) : (
        <Text style={s.faint}>{t(`m30_n_${nyja.lloji}`)}</Text>
      )}
      {iHapur ? (
        <>
          <Text style={s.label}>{t('m30_node_name')}</Text>
          <TextInput value={emri} onChangeText={setEmri} placeholder={t('m30_node_name_ph')} maxLength={80} style={s.input} />
          <Hapat label="X" vlera={x} onNdrysho={setX} />
          <Hapat label="Y" vlera={y} onNdrysho={setY} />
          {lloji !== 'SHKALLE' ? (
            <View style={s.wrap}>
              <Cipa aktiv={aksesueshme} label={`♿ ${t('m30_step_free')}`} onPress={() => setAksesueshme(true)} />
              <Cipa aktiv={!aksesueshme} label={t('m30_not_step_free')} onPress={() => setAksesueshme(false)} />
            </View>
          ) : (
            <Text style={s.faint}>{t('m30_stairs_never_step_free')}</Text>
          )}
          <Text style={s.label}>{t('m30_access')}</Text>
          <View style={s.wrap}>
            {QASJET.map((q) => (
              <Cipa key={q} aktiv={q === qasja} label={t(`m30_q_${q}`)} onPress={() => setQasja(q)} />
            ))}
          </View>
          {qasja === 'KUFIZUAR' ? (
            <View style={s.wrap}>
              {ROLET_E_ZONES.map((r) => (
                <Cipa
                  key={r}
                  aktiv={rolet.includes(r)}
                  label={t(`m30_role_${r}`)}
                  onPress={() => setRolet((x) => (x.includes(r) ? x.filter((v) => v !== r) : [...x, r]))}
                />
              ))}
            </View>
          ) : null}
          <View style={s.actions}>
            <View style={s.flex}>
              <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={onAnulo} />
            </View>
            <View style={s.flex}>
              <Butoni titulli={t('m23_save')} duke={duke} onPress={() => void ruaj()} />
            </View>
          </View>
          {onFshi ? (
            <Pressable onPress={onFshi} accessibilityRole="button">
              <Text style={s.danger}>{t('m30_delete_node')}</Text>
            </Pressable>
          ) : null}
        </>
      ) : (
        <View style={s.wrap}>
          <Etiketa label={`${t('m30_access')}: ${t(`m30_q_${nyja!.qasja}`)}`} fg={c.textMuted} bg={c.surfaceAlt} />
          {nyja!.aksesueshme ? <Etiketa label={`♿ ${t('m30_step_free')}`} fg={c.success} bg={c.successSoft} /> : null}
        </View>
      )}
    </View>
  );
}

/** Forma e lidhjes se re mes dy nyjeve; distanca shkruhet ne metra. */
export function FormaELidhjes({
  nga,
  deri,
  onRuaj,
  onAnulo,
}: {
  nga: Nyja;
  deri: Nyja;
  onRuaj: (lloji: LlojiILidhjes, distanca: number, aksesueshme: boolean) => Promise<void>;
  onAnulo: () => void;
}) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lloji, setLloji] = useState<LlojiILidhjes>(() => llojiISugjeruar(nga, deri));
  const [distanca, setDistanca] = useState('');
  const [aksesueshme, setAksesueshme] = useState(true);
  const [duke, setDuke] = useState(false);

  const ruaj = async () => {
    const d = lexoDistancen(distanca);
    if (d === null) {
      njofto(t('m30_distance_invalid'));
      return;
    }
    setDuke(true);
    try {
      await onRuaj(lloji, d, lloji === 'SHKALLE' ? false : aksesueshme);
    } finally {
      setDuke(false);
    }
  };

  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={s.title}>{t('m30_new_edge', { nga: emriINyjes(nga, t), deri: emriINyjes(deri, t) })}</Text>
      <View style={s.wrap}>
        {LLOJET_E_LIDHJEVE.map((l) => (
          <Cipa key={l} aktiv={l === lloji} label={t(`m30_e_${l}`)} onPress={() => setLloji(l)} />
        ))}
      </View>
      <Text style={s.label}>{t('m30_distance')}</Text>
      <TextInput
        value={distanca}
        onChangeText={setDistanca}
        placeholder={t('m30_distance_ph')}
        keyboardType="decimal-pad"
        maxLength={8}
        style={s.input}
      />
      {lloji !== 'SHKALLE' ? (
        <View style={s.wrap}>
          <Cipa aktiv={aksesueshme} label={`♿ ${t('m30_step_free')}`} onPress={() => setAksesueshme(true)} />
          <Cipa aktiv={!aksesueshme} label={t('m30_not_step_free')} onPress={() => setAksesueshme(false)} />
        </View>
      ) : (
        <Text style={s.faint}>{t('m30_stairs_never_step_free')}</Text>
      )}
      <View style={s.actions}>
        <View style={s.flex}>
          <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={onAnulo} />
        </View>
        <View style={s.flex}>
          <Butoni titulli={t('m30_save_edge')} duke={duke} onPress={() => void ruaj()} />
        </View>
      </View>
    </View>
  );
}

/** Nje lidhje e nyjes se zgjedhur: lloji, distanca (DEMO kur eshte e supozuar), ndryshimi dhe fshirja. */
export function RreshtiILidhjes({
  lidhja,
  tjetra,
  iHapur,
  onNdrysho,
  onFshi,
}: {
  lidhja: Lidhja;
  tjetra: Nyja | undefined;
  iHapur: boolean;
  onNdrysho: (distanca: number, aksesueshme: boolean) => Promise<void>;
  onFshi: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [redakto, setRedakto] = useState(false);
  const [distanca, setDistanca] = useState(String(lidhja.distanca_m ?? ''));
  const [duke, setDuke] = useState(false);

  return (
    <View style={{ gap: 6, paddingVertical: 4, borderTopWidth: 1, borderTopColor: c.borderSoft }}>
      <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
        <Text style={[s.body, s.flex]}>
          → {tjetra ? emriINyjes(tjetra, t) : '?'} · {t(`m30_e_${lidhja.lloji}`)} · {metrat(lidhja.distanca_m ?? 0)} m
        </Text>
        {lidhja.demo ? <Etiketa label="DEMO" fg={c.warning} bg={c.warningSoft} /> : null}
        {!lidhja.aksesueshme ? <Etiketa label={t('m30_not_step_free')} fg={c.warning} bg={c.warningSoft} /> : null}
      </View>
      {iHapur && !redakto ? (
        <View style={[s.row, { gap: 16 }]}>
          <Pressable onPress={() => setRedakto(true)} accessibilityRole="button">
            <Text style={s.link}>{t('m30_measure')}</Text>
          </Pressable>
          <Pressable onPress={onFshi} accessibilityRole="button">
            <Text style={s.danger}>{t('m30_delete_edge')}</Text>
          </Pressable>
        </View>
      ) : null}
      {redakto ? (
        <View style={[s.row, { gap: 8 }]}>
          <TextInput
            value={distanca}
            onChangeText={setDistanca}
            keyboardType="decimal-pad"
            accessibilityLabel={t('m30_distance')}
            maxLength={8}
            style={[s.input, s.flex]}
          />
          <View style={{ minWidth: 110 }}>
            <Butoni
              titulli={t('m23_save')}
              duke={duke}
              onPress={async () => {
                const d = lexoDistancen(distanca);
                if (d === null) {
                  njofto(t('m30_distance_invalid'));
                  return;
                }
                setDuke(true);
                try {
                  await onNdrysho(d, lidhja.aksesueshme);
                  setRedakto(false);
                } finally {
                  setDuke(false);
                }
              }}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}
