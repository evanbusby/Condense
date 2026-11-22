// Shared fetch + error mapping for providers.

import { DistillError, ERR, isAbortError } from '../errors.js';

/** Pull a human-readable message out of a typical JSON error body. */
export function extractErrorMessage(bodyText) {
  try {
    const json = JSON.parse(bodyText);
    const err = Array.isArray(json) ? json[0]?.error : json.error;
    const msg = typeof err === 'string' ? err : (err?.message ?? json.message);
    if (msg) return String(msg).slice(0, 300);
  } catch {
    // not JSON; fall through
  }
  return bodyText.trim().slice(0, 300);
}

/** Map an HTTP failure to a DistillError with an actionable message. */
export function errorForStatus(label, status, detail) {
  const suffix = detail ? ` (${detail})` : '';
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail))) {
    return new DistillError(ERR.INVALID_KEY, `${label} rejected the API key. Check it in Settings.${suffix}`);
  }
  if (status === 404) {
    return new DistillError(
      ERR.MODEL_NOT_FOUND,
      `${label} could not find that model. Check the model name in Settings.${suffix}`,
    );
  }
  if (status === 429) {
    return new DistillError(
      ERR.RATE_LIMIT,
      `${label} rate limit reached (free tiers are limited). Wait a minute and try again, or pick a shorter summary.${suffix}`,
    );
  }
  if (status >= 500) {
    return new DistillError(ERR.SERVER, `${label} is having problems (HTTP ${status}). Try again shortly.${suffix}`);
  }
  return new DistillError(ERR.UNKNOWN, `${label} returned HTTP ${status}.${suffix}`);
}

/**
 * POST JSON and return the Response, throwing DistillErrors for failures.
 *
 * @param {object} p
 * @param {string} p.label          provider name for messages
 * @param {string[]} [p.secrets]    strings to redact from any error text
 * @param {(status:number, detail:string)=>DistillError|null} [p.mapStatus]
 *        provider-specific override, consulted before the generic mapping
 * @param {()=>DistillError} [p.networkError]
 */
export async function postJson({ url, headers, body, signal, label, secrets = [], mapStatus, networkError }) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw (
      networkError?.() ??
      new DistillError(ERR.NETWORK, `Could not reach ${label}. Check your internet connection.`)
    );
  }
  if (res.ok) return res;

  let detail = extractErrorMessage(await res.text().catch(() => ''));
  for (const secret of secrets.filter(Boolean)) detail = detail.replaceAll(secret, '[redacted]');
  throw mapStatus?.(res.status, detail) ?? errorForStatus(label, res.status, detail);
}
