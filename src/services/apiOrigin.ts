const API_BASE_URL_STORAGE_KEY = 'tristellar_api_base_url';

export function normalizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function getSavedApiBaseUrl(): string {
  try {
    const saved = window.localStorage.getItem(API_BASE_URL_STORAGE_KEY);
    if (saved) return normalizeApiBaseUrl(saved);
  } catch {
    // ignore storage access errors
  }
  const envUrl =
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  return normalizeApiBaseUrl(envUrl);
}

export function saveApiBaseUrl(rawUrl: string): string {
  const normalized = normalizeApiBaseUrl(rawUrl);
  try {
    if (normalized) {
      window.localStorage.setItem(API_BASE_URL_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(API_BASE_URL_STORAGE_KEY);
    }
  } catch {
    // ignore storage access errors
  }
  return normalized;
}

export function getApiCandidateUrls(apiPath: string): string[] {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const basePrefix = `${import.meta.env.BASE_URL || '/'}${cleanPath.slice(1)}`.replace(
    /\/{2,}/g,
    '/'
  );

  const sameOriginCandidates =
    basePrefix === cleanPath ? [cleanPath] : [basePrefix, cleanPath];

  const configuredBase = getSavedApiBaseUrl();
  if (!configuredBase) {
    return sameOriginCandidates;
  }

  const remoteCandidates = [
    `${configuredBase}${cleanPath}`,
    `${configuredBase}${basePrefix}`,
  ];

  if (isKnownStaticHost()) {
    return Array.from(new Set([...remoteCandidates, ...sameOriginCandidates]));
  }
  return Array.from(new Set([...sameOriginCandidates, ...remoteCandidates]));
}

export function isKnownStaticHost(): boolean {
  try {
    const host = window.location.hostname.toLowerCase();
    return (
      host.endsWith('.github.io') ||
      host.endsWith('.pages.dev') ||
      host.endsWith('.netlify.app')
    );
  } catch {
    return false;
  }
}
