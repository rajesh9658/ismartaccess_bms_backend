const REDACTED = '[redacted]';
const sensitiveKey = /authorization|cookie|password|passphrase|secret|token|api[-_]?key|credential|^(?:request|response|config|headers|body|payload)$/i;

export function requestPathForLog(url = '/'): string {
  const segments = url.split(/[?#]/, 1)[0].split('/');
  const invitations = segments.findIndex(segment => {
    try {
      return decodeURIComponent(segment).toLowerCase() === 'invitations';
    } catch {
      return false;
    }
  });
  if (invitations !== -1 && segments.slice(invitations + 1).some(Boolean)) {
    return segments.slice(0, invitations + 1).join('/') + '/' + REDACTED;
  }
  return segments.join('/');
}

function redactText(value: string): string {
  return value
    .replace(/\b(\w[\w+.-]*:\/\/)[^/\s@]+@/g, '$1[redacted]@')
    .replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)
    .replace(/\bbms_(?:cfg|sch|evt|key)_[A-Za-z0-9_-]+\b/g, REDACTED)
    .replace(/(\b[\w-]*(?:password|secret|token|api[-_]?key)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s&;,]+)/gi, '$1[redacted]')
    .replace(/(\/invitations\/)[^\s"'?#]+/gi, '$1[redacted]');
}

export function redactLogValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'bigint') return value.toString();
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  if (Buffer.isBuffer(value)) return REDACTED;
  if (seen.has(value)) return '[circular]';
  seen.add(value);

  if (value instanceof Error) {
    return { name: value.name, message: redactText(value.message), stack: value.stack && redactText(value.stack) };
  }
  if (Array.isArray(value)) return value.map(item => redactLogValue(item, seen));

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      sensitiveKey.test(key) ? REDACTED : redactLogValue(item, seen),
    ]),
  );
}
