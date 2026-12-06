-- The package generates family ids as 16 random bytes in base64url (22 chars), not UUIDs.
-- AlterTable
ALTER TABLE "RefreshTokenFamily" ALTER COLUMN "family_id" SET DATA TYPE VARCHAR(64);
