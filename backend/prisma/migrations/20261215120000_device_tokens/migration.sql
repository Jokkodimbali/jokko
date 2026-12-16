-- One push token per physical device instead of a single token per user.
CREATE TABLE "device_tokens" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "token" VARCHAR(500) NOT NULL,
  "platform" VARCHAR(20),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "device_tokens_token_key" ON "device_tokens"("token");

CREATE INDEX "device_tokens_user_id_updated_at_idx"
  ON "device_tokens"("user_id", "updated_at");

ALTER TABLE "device_tokens"
  ADD CONSTRAINT "device_tokens_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Carry over the tokens already registered. If two accounts share the same
-- token (the very bug this migration fixes) the most recently updated wins.
INSERT INTO "device_tokens" ("user_id", "token", "created_at", "updated_at")
SELECT DISTINCT ON ("fcm_token") "id", "fcm_token", "created_at", "updated_at"
FROM "users"
WHERE "fcm_token" IS NOT NULL AND "fcm_token" <> ''
ORDER BY "fcm_token", "updated_at" DESC;
