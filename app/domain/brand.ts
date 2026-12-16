export const APP_NAME = "Mikado Pro";
export const STUDIO_NAME = "Mikado Studio";

export const pageTitle = (page?: string) =>
  page ? `${page} · ${APP_NAME}` : APP_NAME;
