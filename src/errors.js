// A single error type carries a machine-readable `code` (used by the UI to
// decide what to offer, e.g. an "Open settings" link) and a user-ready message.

export const ERR = {
  NO_KEY: 'NO_KEY',
  INVALID_KEY: 'INVALID_KEY',
  RATE_LIMIT: 'RATE_LIMIT',
  NETWORK: 'NETWORK',
  OLLAMA_DOWN: 'OLLAMA_DOWN',
  OLLAMA_CORS: 'OLLAMA_CORS',
  MODEL_NOT_FOUND: 'MODEL_NOT_FOUND',
  BLOCKED: 'BLOCKED',
  SERVER: 'SERVER',
  RESTRICTED_PAGE: 'RESTRICTED_PAGE',
  NO_TEXT: 'NO_TEXT',
  BAD_CONFIG: 'BAD_CONFIG',
  UNKNOWN: 'UNKNOWN',
};

export class DistillError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DistillError';
    this.code = code;
  }
}

export function isAbortError(err) {
  return err?.name === 'AbortError';
}

/** Normalize anything thrown into a DistillError. */
export function toDistillError(err) {
  if (err instanceof DistillError) return err;
  return new DistillError(ERR.UNKNOWN, err?.message || 'Something went wrong.');
}

export const OLLAMA_ORIGINS_HELP =
  'Ollama is rejecting requests from this extension. Restart Ollama with the ' +
  'environment variable OLLAMA_ORIGINS="chrome-extension://*" (see the README for ' +
  'per-OS instructions).';
