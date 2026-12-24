-- Wrong-password counters for login, signup and password change (src/backend/auth/attempts.ts).
CREATE TABLE "AuthAttempt" (
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL,
  "since" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuthAttempt_pkey" PRIMARY KEY ("key")
);
