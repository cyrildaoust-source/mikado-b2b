CREATE TABLE "Inspiration" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "shop" TEXT NOT NULL,
  "quoteId" INTEGER REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "collection" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "imageKey" TEXT NOT NULL,
  "image" TEXT NOT NULL,
  "alt" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Inspiration_shop_userId_collection_productId_imageKey_key"
  ON "Inspiration" ("shop", "userId", "collection", "productId", "imageKey");
CREATE INDEX "Inspiration_quoteId_idx" ON "Inspiration" ("quoteId");
