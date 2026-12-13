
/** Chromium local (Playwright) ou, sur Vercel, la version prévue pour les fonctions. */
export async function launchBrowser() {
  // Chargé à la demande : importé en tête, Playwright coûtait ~0,3 s à chaque
  // démarrage de serveur, même pour une page sans PDF.
  const { chromium } = await import("playwright");
  if (process.env.VERCEL) {
    const { default: serverless } = await import("@sparticuz/chromium");
    return chromium.launch({
      headless: true,
      executablePath: await serverless.executablePath(),
      args: serverless.args,
    });
  }
  return chromium.launch({
    headless: true,
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
}

/**
 * Contrôle du moteur PDF (audit, constat 83) : une page sans donnée, rendue
 * en PDF. Lève une erreur si Chromium ne démarre pas ou ne rend rien.
 */
export async function pdfSelfCheck(launch = launchBrowser) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<p>Contrôle du moteur PDF</p>");
    const bytes = await page.pdf({ format: "A4" });
    if (Buffer.from(bytes).subarray(0, 4).toString() !== "%PDF") throw new Error("PDF vide");
    return bytes.length;
  } finally {
    await browser.close();
  }
}
