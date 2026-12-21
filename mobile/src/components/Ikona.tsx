import { SymbolView, type SymbolViewProps } from 'expo-symbols';

/**
 * Ikonat e aplikacionit ne nje vend. Vijne nga `expo-symbols`
 * (tashme ne projekt): SF Symbols ne iPhone, Material Symbols ne Android dhe web.
 */
const ik = (ios: string, android: string) =>
  ({ ios, android, web: android }) as SymbolViewProps['name'];

export const IKONAT = {
  // Llojet e pastrimit
  pastrim: ik('sparkles', 'cleaning_services'),
  carcafe: ik('bed.double', 'bed'),
  derdhje: ik('drop', 'water_drop'),
  mbeturina: ik('trash', 'delete'),
  // Statuset
  pritje: ik('clock', 'schedule'),
  pranuar: ik('checkmark', 'check'),
  proces: ik('arrow.triangle.2.circlepath', 'autorenew'),
  mjeku: ik('stethoscope', 'medical_services'),
  pergjigje: ik('envelope', 'mail'),
  vazhdim: ik('arrow.uturn.left', 'replay'),
  kryer: ik('checkmark.circle', 'check_circle'),
  anuluar: ik('xmark', 'close'),
  urgjent: ik('exclamationmark', 'priority_high'),
  // Navigimi dhe cilesimet
  prapa: ik('chevron.left', 'arrow_back'),
  diell: ik('sun.max', 'light_mode'),
  hena: ik('moon', 'dark_mode'),
  pajisja: ik('iphone', 'smartphone'),
  gjuha: ik('globe', 'language'),
  kerko: ik('magnifyingglass', 'search'),
  rregullime: ik('gearshape', 'settings'),
  dil: ik('rectangle.portrait.and.arrow.right', 'logout'),
  perpara: ik('chevron.right', 'chevron_right'),
  shto: ik('plus', 'add'),
  info: ik('info.circle', 'info'),
  grafik: ik('chart.bar', 'bar_chart'),
  historia: ik('clock.arrow.circlepath', 'history'),
  kohe: ik('timer', 'timer'),
  kalendar: ik('calendar', 'calendar_month'),
  qr: ik('qrcode.viewfinder', 'qr_code_scanner'),
  harta: ik('map', 'map'),
  shtepi: ik('house', 'home'),
  dergo: ik('paperplane', 'send'),
  sp_kirurgji: ik('scissors', 'content_cut'),
  sp_dermatologji: ik('hand.raised', 'back_hand'),
  sp_kardiologji: ik('heart', 'favorite'),
  sp_neurologji: ik('brain', 'psychology'),
  sp_pediatri: ik('figure.and.child.holdinghands', 'child_care'),
  sp_ortopedi: ik('figure.walk', 'accessibility_new'),
  sp_interne: ik('stethoscope', 'medical_services'),
  sp_gjinekologji: ik('figure.dress.line.vertical.figure', 'pregnant_woman'),
  sp_orl: ik('ear', 'hearing'),
  sp_gastroenterologji: ik('fork.knife', 'restaurant'),
  sp_oftalmologji: ik('eye', 'visibility'),
  // Rolet
  infermiere: ik('cross.case', 'medical_information'),
  pacient: ik('person', 'person'),
  staf: ik('sparkles', 'cleaning_services'),
  // M33: recepsioni
  recepsioni: ik('person.text.rectangle', 'badge'),
  arka: ik('creditcard', 'payments'),
  telefoni: ik('phone', 'call'),
  pacientIRi: ik('person.badge.plus', 'person_add'),
  printo: ik('printer', 'print'),
  ndrysho: ik('pencil', 'edit'),
  grup: ik('person.2', 'groups'),
  // M35: barnatorja
  barnatorja: ik('pills', 'medication'),
  stoku: ik('shippingbox', 'inventory_2'),
} as const;

export type EmriIkones = keyof typeof IKONAT;

export function Ikona({
  emri,
  madhesia = 18,
  ngjyra,
}: {
  emri: EmriIkones;
  madhesia?: number;
  ngjyra: string;
}) {
  return <SymbolView name={IKONAT[emri]} size={madhesia} tintColor={ngjyra} weight="medium" />;
}
