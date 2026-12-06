/**
 * Politique de scripts de l'outil autonome (audit, constat 98). Elle part en
 * observation (Report-Only) : rien n'est bloqué, les écarts sont signalés à
 * /csp-report. Elle sera imposée une fois les parcours vérifiés.
 */
export function cspReportOnly(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "report-uri /csp-report",
  ].join("; ");
}
