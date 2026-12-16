import { ApiType, pluckConfig, shopifyApiTypes } from "@shopify/api-codegen-preset";

export default {
  pluckConfig,
  config: { disableDescriptions: true, enumsAsTypes: true, skipTypename: true },
  generates: shopifyApiTypes({
    apiType: ApiType.Admin,
    apiVersion: "2026-07",
    documents: ["app/services/operations.ts"],
    outputDir: "./types",
  }),
};
