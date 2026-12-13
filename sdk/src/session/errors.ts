/**
 * An error whose message is written for the person holding the phone: it
 * says what happened and what to do, and can be shown as it is.
 */
export class ARSessionError extends Error {
  /** What went wrong underneath, if anything did. */
  readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'ARSessionError';
    this.cause = cause;
  }
}
