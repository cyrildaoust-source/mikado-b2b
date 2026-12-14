
export async function launchBrowser() {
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
