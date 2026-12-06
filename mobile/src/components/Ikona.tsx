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
  // Rolet
  infermiere: ik('cross.case', 'medical_information'),
  pacient: ik('person', 'person'),
  staf: ik('sparkles', 'cleaning_services'),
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
