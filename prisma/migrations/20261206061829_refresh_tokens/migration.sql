-- CreateTable
CREATE TABLE "RefreshTokenFamily" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshTokenFamily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "family_id" BIGINT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "claims" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefreshTokenFamily_public_id_key" ON "RefreshTokenFamily"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshTokenFamily_family_id_key" ON "RefreshTokenFamily"("family_id");

-- CreateIndex
CREATE INDEX "familia_por_usuario" ON "RefreshTokenFamily"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_public_id_key" ON "RefreshToken"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_token_hash_key" ON "RefreshToken"("token_hash");

-- CreateIndex
CREATE INDEX "token_por_familia" ON "RefreshToken"("family_id");

-- AddForeignKey
ALTER TABLE "RefreshTokenFamily" ADD CONSTRAINT "RefreshTokenFamily_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "RefreshTokenFamily"("id") ON DELETE CASCADE ON UPDATE CASCADE;
