import * as Print from 'expo-print';
import { Platform } from 'react-native';

/**
 * K3: raporti si dokument per printim ose PDF (expo-print). Ne telefon hapet dialogu i
 * sistemit (printo ose ruaj si PDF); ne web, dritarja e printimit te shfletuesit.
 * Dokumenti mban shenimin DEMO: nuk eshte dokument mjekesor zyrtar.
 */
export type FushaEDokumentit = { emri: string; vlera: string };

export function ikoHtml(teksti: string): string {
  return teksti
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function htmlIDokumentit({
  titulli,
  fushat,
  nenshkrimi,
  shenimi,
}: {
  titulli: string;
  fushat: readonly FushaEDokumentit[];
  nenshkrimi: string;
  /** P.sh. "DEMO, pa validim klinik". */
  shenimi: string;
}): string {
  const trupi = fushat
    .filter((f) => f.vlera.trim())
    .map(
      (f) =>
        `<h2>${ikoHtml(f.emri)}</h2><p>${ikoHtml(f.vlera).replace(/\r?\n/g, '<br/>')}</p>`,
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${ikoHtml(titulli)}</title>
<style>
body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111;margin:32px;line-height:1.45}
h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 4px;color:#113855}
p{font-size:13px;margin:0;white-space:normal}.demo{border:2px solid #B54708;color:#B54708;padding:6px 10px;font-weight:700;font-size:12px;margin:10px 0 16px}
.fund{margin-top:28px;font-size:12px;color:#444;border-top:1px solid #ccc;padding-top:8px}
</style></head><body>
<h1>${ikoHtml(titulli)}</h1>
<div class="demo">${ikoHtml(shenimi)}</div>
${trupi}
<div class="fund">${ikoHtml(nenshkrimi)}</div>
</body></html>`;
}

export async function printoDokumentin(html: string): Promise<void> {
  if (Platform.OS === 'web') {
    const w = window.open('', '_blank');
    if (!w) throw new Error('Shfletuesi e bllokoi dritaren e printimit.');
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
    return;
  }
  await Print.printAsync({ html });
}
