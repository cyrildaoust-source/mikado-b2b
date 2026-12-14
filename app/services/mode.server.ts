export function isStandalone() {
  return process.env.APP_MODE === "standalone";
}
