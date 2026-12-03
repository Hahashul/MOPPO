import type { requireSession } from "@/backend/auth/permissions";

type Session = Awaited<ReturnType<typeof requireSession>>;

// The session already holds the user row; only safe fields leave here.
export function getProfile(session: Session) {
  return { name: session.user.name, email: session.user.email };
}
