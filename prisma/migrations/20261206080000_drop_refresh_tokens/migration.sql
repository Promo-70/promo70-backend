-- Refresh tokens will be stored in Redis; until then none are issued or stored.
-- DropForeignKey
ALTER TABLE "RefreshToken" DROP CONSTRAINT "RefreshToken_family_id_fkey";

-- DropForeignKey
ALTER TABLE "RefreshTokenFamily" DROP CONSTRAINT "RefreshTokenFamily_user_id_fkey";

-- DropTable
DROP TABLE "RefreshToken";

-- DropTable
DROP TABLE "RefreshTokenFamily";

