/// <reference types="vite/client" />
/// <reference types="@react-router/node" />

declare module "virtual:mikado-design" {
  const rapport: ReturnType<typeof import("./scripts/design-system/composants").rapportComposants>;
  export default rapport;
}
