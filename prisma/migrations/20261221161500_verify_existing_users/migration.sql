-- Mark existing accounts as email-verified so seeded and pre-existing users
-- are not locked out when email verification enforcement is enabled (RT-11).
UPDATE "UserSecurity"
SET "email_verified_at" = NOW()
WHERE "email_verified_at" IS NULL;
