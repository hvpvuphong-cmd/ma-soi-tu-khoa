import { APP_VERSION } from '../version';
import { getConfiguredApiBaseUrl, resolveApiEndpoint } from './apiOrigin';

export interface VersionManifest {
  version: string;
  versionCode: number;
  changelog: string;
  apkDownloadUrl: string;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  changelog: string;
  apkDownloadUrl: string;
  offlineOrUnconfigured: boolean;
}

export function parseSemverTuple(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

/**
 * So sánh 2 chuỗi phiên bản ngữ nghĩa (x.y.z):
 * > 0 nếu a > b, < 0 nếu a < b, 0 nếu bằng nhau.
 */
export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPat] = parseSemverTuple(a);
  const [bMaj, bMin, bPat] = parseSemverTuple(b);
  if (aMaj !== bMaj) return aMaj - bMaj;
  if (aMin !== bMin) return aMin - bMin;
  return aPat - bPat;
}

function resolveDownloadUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const base = getConfiguredApiBaseUrl();
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return base ? `${base}${path}` : path;
}

async function fetchManifestFrom(url: string): Promise<VersionManifest | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${url}?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<VersionManifest>;
    if (typeof data.version !== 'string' || !data.version.trim()) {
      return null;
    }
    return {
      version: data.version.trim(),
      versionCode: Number(data.versionCode) || 1,
      changelog:
        typeof data.changelog === 'string' && data.changelog.trim()
          ? data.changelog.trim()
          : 'Bản cập nhật tính năng và bộ từ khóa mới.',
      apkDownloadUrl: resolveDownloadUrl(data.apkDownloadUrl ?? ''),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForAppUpdate(
  currentVersion = APP_VERSION,
): Promise<UpdateCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      changelog: '',
      apkDownloadUrl: '',
      offlineOrUnconfigured: true,
    };
  }

  // Kích hoạt Service Worker kiểm tra bản mới ngầm trên Web/PWA
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update();
    }
  } catch {
    // Bỏ qua trên môi trường không hỗ trợ Service Worker
  }

  const apiVersionUrl = resolveApiEndpoint('/api/version');
  const staticVersionUrl = resolveApiEndpoint('/version.json');

  if (!apiVersionUrl && !staticVersionUrl) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      changelog: '',
      apkDownloadUrl: '',
      offlineOrUnconfigured: true,
    };
  }

  let manifest: VersionManifest | null = null;
  if (apiVersionUrl) {
    manifest = await fetchManifestFrom(apiVersionUrl);
  }
  if (!manifest && staticVersionUrl) {
    manifest = await fetchManifestFrom(staticVersionUrl);
  }

  if (!manifest) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      changelog: '',
      apkDownloadUrl: '',
      offlineOrUnconfigured: true,
    };
  }

  const isNewer = compareSemver(manifest.version, currentVersion) > 0;
  return {
    hasUpdate: isNewer,
    currentVersion,
    latestVersion: manifest.version,
    changelog: manifest.changelog,
    apkDownloadUrl: manifest.apkDownloadUrl,
    offlineOrUnconfigured: false,
  };
}

export async function applyWebPwaUpdateNow(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await reg?.update();
    }
  } catch {
    // Bỏ qua lỗi
  }
  window.location.reload();
}
