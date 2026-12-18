import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkForAppUpdate,
  compareSemver,
} from '../../services/appUpdateService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('So sánh phiên bản ngữ nghĩa và kiểm tra bản cập nhật mới', () => {
  it('compareSemver so sánh chính xác các bậc major.minor.patch', () => {
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('v1.0.1', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareSemver('2.0.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.0.2')).toBeLessThan(0);
  });

  it('checkForAppUpdate phát hiện khi máy chủ có phiên bản mới hơn', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          version: '1.2.0',
          versionCode: 3,
          changelog: 'Thêm 50 cặp từ mới chủ đề Công nghệ.',
          apkDownloadUrl: 'https://example.com/MaSoiTuKhoa-v1.2.0.apk',
        }),
      }),
    );

    const res = await checkForAppUpdate('1.0.0');
    expect(res.hasUpdate).toBe(true);
    expect(res.latestVersion).toBe('1.2.0');
    expect(res.changelog).toContain('Công nghệ');
    expect(res.apkDownloadUrl).toBe(
      'https://example.com/MaSoiTuKhoa-v1.2.0.apk',
    );
  });

  it('checkForAppUpdate trả hasUpdate = false khi đang ở bản mới nhất hoặc mất mạng', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          version: '1.0.0',
          versionCode: 1,
          changelog: 'Bản đầu tiên',
          apkDownloadUrl: '/downloads/MaSoiTuKhoa-latest.apk',
        }),
      }),
    );

    const same = await checkForAppUpdate('1.0.0');
    expect(same.hasUpdate).toBe(false);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    const offline = await checkForAppUpdate('1.0.0');
    expect(offline.hasUpdate).toBe(false);
    expect(offline.offlineOrUnconfigured).toBe(true);
  });
});
