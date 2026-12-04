-- Logo de chaque marque, posé par Mikado Deco sur la page Marques.
ALTER TABLE "BrandSetting" ADD COLUMN "logo" BYTEA;
ALTER TABLE "BrandSetting" ADD COLUMN "logoMime" TEXT;
