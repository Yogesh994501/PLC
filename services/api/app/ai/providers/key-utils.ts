const PLACEHOLDER_KEY_PATTERNS = [
  /^MY_[A-Z0-9_]*KEY$/i,
  /^YOUR_[A-Z0-9_]*KEY$/i,
  /^REPLACE_WITH_/i,
  /^INSERT_/i,
  /^CHANGEME$/i,
  /^placeholder$/i,
];

const SECRET_REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1[REDACTED]'],
  [/AIza[0-9A-Za-z_-]{8,}/g, '[REDACTED]'],
  [/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]'],
  [/gsk_[A-Za-z0-9_-]{8,}/g, '[REDACTED]'],
  [/(?<![A-Za-z0-9])AQ\.[A-Za-z0-9._-]{12,}/g, '[REDACTED]'],
  [/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]'],
];

/**
 * Validates that a server-side AI provider API key is genuinely set
 * and is not an .env.example placeholder string.
 * MUST ONLY be imported by server-side modules.
 */
export function isValidConfiguredApiKey(rawKey: string | undefined | null): rawKey is string {
  const trimmed = rawKey?.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_KEY_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Strips common provider API keys, Bearer tokens, and query credentials
 * before logging or emitting error text to callers.
 */
export function redactSecrets(raw: string): string {
  if (!raw) return raw;
  let redacted = raw;
  for (const [pattern, replacement] of SECRET_REDACTION_PATTERNS) {
    redacted = redacted.replace(pattern, replacement);
  }
  return redacted;
}
