import type { Roli } from '@/features/kujdesi/api';
import type { EmriIkones } from '@/components/Ikona';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import type { RoliINgjyres } from '@/tema/tema';

/**
 * Roli qe perdoruesi zgjedh ne ekranin e pare. Roli i vertete lexohet
 * nga `user_roles`; zgjedhja perdoret vetem per te kontrolluar qe llogaria
 * perputhet me rolin e zgjedhur.
 */
export type RoliIHyrjes = 'mjek' | 'infermiere' | 'recepsion' | 'barnatore' | 'staf' | 'admin' | 'pacient';

/** Ngjyra e butonit dhe e ekranit te hyrjes per cdo rol. */
export const NGJYRA_E_HYRJES: Record<RoliIHyrjes, RoliINgjyres> = {
  infermiere: 'infermiere',
  mjek: 'mjek',
  recepsion: 'recepsion',
  barnatore: 'barnatore',
  staf: 'pastrim',
  admin: 'infermiere',
  pacient: 'infermiere',
};

export const ROLET_E_HYRJES: {
  value: RoliIHyrjes;
  emri: CelesiM5;
  ikona: EmriIkones;
  rolet: (Roli | null)[];
}[] = [
  { value: 'infermiere', emri: 'm5_rl_nurse', ikona: 'infermiere', rolet: ['NURSE', 'HEAD_NURSE'] },
  { value: 'mjek', emri: 'm5_rl_doctor', ikona: 'mjeku', rolet: ['DOCTOR'] },
  // M33: recepsioni i klinikes (regjistrimi, terminet, pritorja, arka).
  { value: 'recepsion', emri: 'm33_role', ikona: 'recepsioni', rolet: ['RECEPTIONIST'] },
  // M35: barnatorja e spitalit (urdhrat e terapise, stoku DEMO); licence nga Oda e Farmacisteve.
  { value: 'barnatore', emri: 'm35_role', ikona: 'barnatorja', rolet: ['PHARMACIST'] },
  { value: 'staf', emri: 'm5_rl_staff', ikona: 'staf', rolet: ['CLEANER'] },
  // M22: administratori ka hyrjen e vet (licencat nga Oda, stafi, etiketat QR, dhomat).
  { value: 'admin', emri: 'm22_rl_admin', ikona: 'rregullime', rolet: ['ADMIN'] },
  // M10: pacienti hyn pa email (llogari anonime) dhe lidhet me kodin e infermieres.
  { value: 'pacient', emri: 'm10_im_patient', ikona: 'pacient', rolet: ['PATIENT'] },
];

const CELESI = 'hf_roli_zgjedhur';

export function ruajRolinEZgjedhur(r: RoliIHyrjes) {
  try {
    localStorage.setItem(CELESI, r);
  } catch {
    // Pa ruajtje: kontrolli i rolit thjesht anashkalohet.
  }
}

/** Kthen rolin e zgjedhur (nese ka) dhe e fshin, qe kontrolli te behet vetem nje here. */
export function merrDhePastroRolin(): RoliIHyrjes | null {
  try {
    const v = localStorage.getItem(CELESI) as RoliIHyrjes | null;
    localStorage.removeItem(CELESI);
    return v && ROLET_E_HYRJES.some((r) => r.value === v) ? v : null;
  } catch {
    return null;
  }
}

export function perputhet(zgjedhur: RoliIHyrjes, roli: Roli | null): boolean {
  return ROLET_E_HYRJES.find((r) => r.value === zgjedhur)?.rolet.includes(roli) ?? true;
}
