import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Faqja HTML e versionit web (vetem web, ne server gjate eksportit).
 * Manifesti dhe etiketat Apple lejojne "Shto ne ekranin kryesor": aplikacioni hapet
 * ne ekran te plote, me ikonen e vet, pa shiritin e shfletuesit.
 */
export default function Root({ children }: PropsWithChildren) {
  // SDK 58: pa keto, skriptet dhe CSS-ja e aplikacionit nuk futen ne faqe.
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();

  return (
    <html lang="sq" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="theme-color" content="#0B2540" />
        <meta name="description" content="HospitalFlow One: kërkesat e pastrimit dhe të kujdesit në spital. Demo me të dhëna sintetike." />
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="HospitalFlow" />
        {/* "black" (jo "black-translucent"): iOS e mban shiritin e ores dhe baterise vec, keshtu permbajtja nuk futet poshte tij. */}
        <meta name="apple-mobile-web-app-status-bar-style" content="black" />
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
