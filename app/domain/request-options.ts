export const REQUEST_KINDS = [
  { key: "delai", label: "Délai ferme" },
  { key: "prix", label: "Prix ou finition" },
  { key: "models3d", label: "Fichiers 3D" },
  { key: "marque", label: "Marque manquante" },
  { key: "autre", label: "Autre question" },
] as const;

export type RequestKind = (typeof REQUEST_KINDS)[number]["key"];

export const REQUEST_STATUSES = [
  { key: "open", label: "Envoyée" },
  { key: "progress", label: "En cours" },
  { key: "answered", label: "Répondue" },
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number]["key"];

export const isRequestKind = (k: unknown): k is RequestKind =>
  REQUEST_KINDS.some((x) => x.key === k);
export const requestKindLabel = (k: string) =>
  REQUEST_KINDS.find((x) => x.key === k)?.label ?? "Autre question";
export const requestStatusLabel = (k: string) =>
  REQUEST_STATUSES.find((x) => x.key === k)?.label ?? "Envoyée";

export const MODEL_REQUEST_FORMATS = [
  { id: "dwg2d", label: "DWG 2D" },
  { id: "dwg3d", label: "DWG 3D" },
  { id: "revit", label: "Revit" },
  { id: "skp", label: "SketchUp" },
  { id: "ifc", label: "IFC" },
  { id: "fbx", label: "FBX" },
] as const;
