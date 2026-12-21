import { createHmac, timingSafeEqual } from 'node:crypto';

/** Return Twilio's HMAC-SHA1 signature for a URL and form/query parameters. */
export function twilioSignature(url, params = {}, authToken = '') {
  const values = Object.keys(params || {}).sort().map(key => `${key}${params[key] ?? ''}`).join('');
  return createHmac('sha1', String(authToken)).update(`${url}${values}`).digest('base64');
}
export const computeTwilioSignature = twilioSignature;

export function validateTwilioSignature({ url, params = {}, signature, authToken = process.env.TWILIO_AUTH_TOKEN } = {}) {
  if (!authToken) return { valid: true, skipped: true };
  if (!signature || typeof signature !== 'string') return { valid: false, reason: 'missing' };
  const expected = twilioSignature(url, params, authToken);
  const actual = Buffer.from(signature, 'utf8');
  const wanted = Buffer.from(expected, 'utf8');
  const valid = actual.length === wanted.length && timingSafeEqual(actual, wanted);
  return valid ? { valid: true } : { valid: false, reason: 'invalid' };
}
export const validateSignature = validateTwilioSignature;

export function publicUrl(req, { websocket = false, publicBaseUrl = process.env.PUBLIC_BASE_URL } = {}) {
  const path = req.url || '/';
  if (publicBaseUrl) {
    const base = String(publicBaseUrl).replace(/\/$/, '');
    return `${base.replace(/^http:/i, websocket ? 'ws:' : 'http:').replace(/^https:/i, websocket ? 'wss:' : 'https:')}${path}`;
  }
  const host = req.headers?.host || 'localhost';
  return `${websocket ? 'wss' : 'https'}://${host}${path}`;
}
