-- Panier d'échantillons en base et boîte « Demandes » (audit architecte,
-- constats 11 et 18, 15/12/2026).
CREATE TABLE "SampleBasketItem" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "variantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "finish" TEXT NOT NULL DEFAULT '',
    "sku" TEXT NOT NULL DEFAULT '',
    "image" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SampleBasketItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SampleBasketItem_userId_variantId_key" ON "SampleBasketItem"("userId", "variantId");
ALTER TABLE "SampleBasketItem" ADD CONSTRAINT "SampleBasketItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MikadoRequest" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "productId" TEXT NOT NULL DEFAULT '',
    "product" TEXT NOT NULL DEFAULT '',
    "quoteId" INTEGER,
    "quoteTitle" TEXT NOT NULL DEFAULT '',
    "detail" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "answer" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "answeredAt" TIMESTAMP(3),
    CONSTRAINT "MikadoRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MikadoRequest_userId_createdAt_idx" ON "MikadoRequest"("userId", "createdAt");
CREATE INDEX "MikadoRequest_shop_status_idx" ON "MikadoRequest"("shop", "status");
ALTER TABLE "MikadoRequest" ADD CONSTRAINT "MikadoRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
