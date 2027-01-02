/**
 * Returns the normalized http/https URL string if safe to render in an anchor href,
 * or '#' if the protocol is disallowed or the URL cannot be parsed.
 */
export function safeExternalUrl(raw: string | undefined | null): string {
  const value = String(raw || '').trim();
  if (!value) return '#';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}

/**
 * Builds a sanitized anydesk: launch URI containing only safe identifier characters.
 */
export function safeAnydeskUri(rawId: string | undefined | null): string {
  const cleaned = String(rawId || '')
    .replace(/\s+/g, '')
    .replace(/[^A-Za-z0-9@._-]/g, '');
  return cleaned ? `anydesk:${cleaned}` : '#';
}
