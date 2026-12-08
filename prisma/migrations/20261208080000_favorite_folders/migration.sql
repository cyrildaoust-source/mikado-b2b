-- Dossiers de favoris (Cyril, 08/12/2026). Tables neuves, rien d'existant ne change.
CREATE TABLE "FavoriteFolder" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FavoriteFolder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FavoriteFolderItem" (
    "folderId" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FavoriteFolderItem_pkey" PRIMARY KEY ("folderId","productId")
);

CREATE INDEX "FavoriteFolder_userId_createdAt_idx" ON "FavoriteFolder"("userId", "createdAt");

ALTER TABLE "FavoriteFolder" ADD CONSTRAINT "FavoriteFolder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FavoriteFolderItem" ADD CONSTRAINT "FavoriteFolderItem_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "FavoriteFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
