interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

export function isCapacitorNativeAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.()) return false;
  const platform = cap.getPlatform?.();
  return !platform || platform === 'android';
}

export function isInstalledStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (isCapacitorNativeAndroid()) return true;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: fullscreen)').matches,
  );
}

export const DEFAULT_CLOUD_SERVER_ORIGIN =
  'https://ma-soi-tu-khoa.hvpvuphong.workers.dev';

export function getConfiguredApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Trả về URL đầy đủ cho API:
 * - Trên Web/PWA: trả về đường dẫn cùng tên miền (VD: "/api/generate-pair").
 * - Trên bản APK Android: nối với VITE_API_BASE_URL hoặc máy chủ Cloudflare mặc định.
 */
export function resolveApiEndpoint(pathname: string): string | null {
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const base = getConfiguredApiBaseUrl();
  if (base.length > 0) {
    return `${base}${cleanPath}`;
  }
  if (isCapacitorNativeAndroid()) {
    return `${DEFAULT_CLOUD_SERVER_ORIGIN}${cleanPath}`;
  }
  return cleanPath;
}
