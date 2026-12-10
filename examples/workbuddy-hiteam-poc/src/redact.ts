const ABSOLUTE_PATH_PATTERN = /(?:\/Users\/|\/private\/|\/var\/folders\/|\/tmp\/)[^\s"'`<>]+/g;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const AUTHORIZATION_PATTERN = /(authorization\s*:\s*)[^\r\n]+/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const SECRET_QUERY_PATTERN = /([?&](?:token|pat|access_token|authorization)=)[^&#\s]+/gi;

export function redactSecrets(value: string, secrets: readonly string[] = []): string {
  let redacted = value;
  for (const secret of secrets) {
    if (secret) redacted = redacted.split(secret).join("[REDACTED]");
  }
  return redacted
    .replace(AUTHORIZATION_PATTERN, "$1[REDACTED]")
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(SECRET_QUERY_PATTERN, "$1[REDACTED]")
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(ABSOLUTE_PATH_PATTERN, "[REDACTED_PATH]");
}
