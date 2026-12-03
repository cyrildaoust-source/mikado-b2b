-- Page « Marques » (Cyril, 03/12/2026) : catalogues, mediabox, délai habituel,
-- bibliothèque 3D et mot de Mikado, modifiables par Cyril marque par marque.
ALTER TABLE "BrandSetting" ADD COLUMN "catalogues" TEXT;
ALTER TABLE "BrandSetting" ADD COLUMN "mediabox" TEXT;
ALTER TABLE "BrandSetting" ADD COLUMN "leadTime" TEXT;
ALTER TABLE "BrandSetting" ADD COLUMN "library3d" TEXT;
ALTER TABLE "BrandSetting" ADD COLUMN "library3dAccess" TEXT;
ALTER TABLE "BrandSetting" ADD COLUMN "library3dFormats" TEXT;
ALTER TABLE "BrandSetting" ADD COLUMN "note" TEXT;
