-- DropForeignKey
ALTER TABLE "BillingRequest" DROP CONSTRAINT "BillingRequest_quoteId_fkey";

-- DropForeignKey
ALTER TABLE "Favorite" DROP CONSTRAINT "Favorite_userId_fkey";

-- DropForeignKey
ALTER TABLE "FavoriteFolder" DROP CONSTRAINT "FavoriteFolder_userId_fkey";

-- DropForeignKey
ALTER TABLE "FavoriteFolderItem" DROP CONSTRAINT "FavoriteFolderItem_folderId_fkey";

-- DropTable
DROP TABLE "Session";

-- DropTable
DROP TABLE "BillingRequest";

-- DropTable
DROP TABLE "Favorite";

-- DropTable
DROP TABLE "FavoriteFolder";

-- DropTable
DROP TABLE "FavoriteFolderItem";

