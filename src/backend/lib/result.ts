// The result every module service returns: { ok: true, data } or { ok: false, error }.

export type ServiceError = {
  code: string;
  message: string; // one plain sentence: what is wrong and what to do
  field?: string; // input path, e.g. "lines.2.quantity"
  details?: Record<string, string>;
};

export type ServiceResult<T, E extends ServiceError = ServiceError> =
  | { ok: true; data: T }
  | { ok: false; error: E };

/** Turns the first Zod issue into an INVALID_INPUT error with its field path ("lines.2.quantity"). */
export function invalidFrom(issues: readonly { message: string; path: readonly PropertyKey[] }[]) {
  const [first] = issues;
  const field = first.path.length ? first.path.map(String).join(".") : undefined;
  return { code: "INVALID_INPUT" as const, message: first.message, field };
}

/** Thrown inside a transaction to roll it back; run() returns its error. */
export class Refusal<E extends ServiceError = ServiceError> extends Error {
  constructor(readonly error: E) {
    super(error.message);
  }
}
