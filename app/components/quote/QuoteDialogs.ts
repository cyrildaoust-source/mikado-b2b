import { deferredDialog } from "../ui/LazyDialogs";

// La fenêtre et ses contrôles arrivent ensemble, y compris l’aperçu du
// document à relire avant de figer une version.
export const ArchiveDialog = deferredDialog(() => import("./ArchiveDialog").then((m) => m.ArchiveDialog));
export const ClientConditionsDialog = deferredDialog(() => import("./ClientConditionsDialog").then((m) => m.ClientConditionsDialog));
export const CustomerDialog = deferredDialog(() => import("./CustomerDialog").then((m) => m.CustomerDialog));
export const DirectOrderDialog = deferredDialog(() => import("./DirectOrderDialog").then((m) => m.DirectOrderDialog));
export const FirmFields = deferredDialog(() => import("./FirmFields").then((m) => m.FirmFields));
export const PrepareDialog = deferredDialog(() => import("./PrepareDialog").then((m) => m.PrepareDialog));
export const PresentationsModal = deferredDialog(() => import("./PresentationsModal").then((m) => m.PresentationsModal));
export const ProductInfo = deferredDialog(() => import("./ProductInfo").then((m) => m.ProductInfo));
export const ProductPicker = deferredDialog(() => import("./ProductPicker").then((m) => m.ProductPicker));
export const QuoteCheckDialog = deferredDialog(() => import("./QuoteCheckDialog").then((m) => m.QuoteCheckDialog));
export const ManualLineDialog = deferredDialog(() => import("./ManualLineDialog").then((m) => m.ManualLineDialog));
export const ShareDialog = deferredDialog(() => import("./SharePanel").then((m) => m.ShareDialog));
export const UnshareConfirm = deferredDialog(() => import("./SharePanel").then((m) => m.UnshareConfirm));
