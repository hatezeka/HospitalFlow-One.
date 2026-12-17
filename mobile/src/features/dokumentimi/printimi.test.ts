import { htmlIDokumentit, ikoHtml } from './printimi';

jest.mock('expo-print', () => ({ printAsync: jest.fn() }));

describe('printimi i raportit (K3)', () => {
  it('iken HTML-ne qe teksti i shkruar te mos behet kod', () => {
    expect(ikoHtml(`<script>alert("x")</script> & 'a'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;a&#39;',
    );
  });

  it('perfshin shenimin DEMO, kalon rreshtat dhe heq fushat bosh', () => {
    const html = htmlIDokumentit({
      titulli: 'Raporti',
      fushat: [
        { emri: 'Diagnoza', vlera: 'rresht 1\nrresht 2' },
        { emri: 'Plani', vlera: '   ' },
      ],
      nenshkrimi: 'Dr. Test',
      shenimi: 'DEMO, pa validim klinik',
    });
    expect(html).toContain('DEMO, pa validim klinik');
    expect(html).toContain('rresht 1<br/>rresht 2');
    expect(html).not.toContain('<h2>Plani</h2>');
  });
});
