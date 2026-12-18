import { useEffect, useState } from 'react';
import {
  isCapacitorNativeAndroid,
  isInstalledStandaloneMode,
} from '../services/apiOrigin';
import {
  applyWebPwaUpdateNow,
  checkForAppUpdate,
  type UpdateCheckResult,
} from '../services/appUpdateService';
import { APP_VERSION } from '../version';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function AndroidAppPanel() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() =>
    isInstalledStandaloneMode(),
  );
  const [showManualGuide, setShowManualGuide] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(
    null,
  );
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const isNativeApk = isCapacitorNativeAndroid();

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowManualGuide(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    // Tự kiểm tra phiên bản mới nhẹ nhàng 1 lần khi mở trang chính
    void checkForAppUpdate(APP_VERSION).then((res) => {
      if (res.hasUpdate) {
        setUpdateResult(res);
      }
    });

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
          setDeferredPrompt(null);
        }
      } catch {
        setShowManualGuide(true);
      }
      return;
    }
    setShowManualGuide((prev) => !prev);
  };

  const handleManualCheckUpdate = async () => {
    setCheckingUpdate(true);
    setStatusNote(null);
    const res = await checkForAppUpdate(APP_VERSION);
    setUpdateResult(res);
    setCheckingUpdate(false);

    if (res.hasUpdate) {
      setStatusNote(`Phát hiện bản mới v${res.latestVersion}!`);
    } else if (res.offlineOrUnconfigured) {
      setStatusNote(
        `Đang chạy ngoại tuyến (v${APP_VERSION}). Kết nối mạng để kiểm tra bản mới.`,
      );
    } else {
      setStatusNote(`Bạn đang dùng phiên bản mới nhất (v${APP_VERSION}).`);
    }
  };

  return (
    <section
      aria-label="Cài đặt ứng dụng Android và cập nhật phiên bản"
      className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/85 p-4"
    >
      {/* Thông báo khi có phiên bản cập nhật mới */}
      {updateResult?.hasUpdate && (
        <div
          data-testid="update-available-banner"
          className="space-y-2.5 rounded-xl border border-emerald-400/50 bg-emerald-500/15 p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-xs font-extrabold text-emerald-200">
              Bản cập nhật mới v{updateResult.latestVersion}
            </span>
            <span className="text-xs text-slate-300">
              Hiện tại: v{APP_VERSION}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-100">
            {updateResult.changelog}
          </p>

          {isNativeApk && updateResult.apkDownloadUrl ? (
            <a
              href={updateResult.apkDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-emerald-400 px-4 text-sm font-extrabold text-slate-950 transition-colors hover:bg-emerald-300"
            >
              Tải bản APK v{updateResult.latestVersion} mới nhất
            </a>
          ) : (
            <button
              type="button"
              onClick={() => void applyWebPwaUpdateNow()}
              className="min-h-[48px] w-full rounded-xl bg-emerald-400 px-4 text-sm font-extrabold text-slate-950 transition-colors hover:bg-emerald-300"
            >
              Cập nhật ngay lên v{updateResult.latestVersion}
            </button>
          )}
        </div>
      )}

      {/* Nút cài đặt ứng dụng ra màn hình Android (ẩn khi đã mở trong App cài đặt) */}
      {!isInstalled && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-100">
                Ứng dụng Ma Sói cho Android
              </p>
              <p className="text-xs text-slate-300">
                Cài ra màn hình chính, chơi toàn màn hình & không cần mạng
              </p>
            </div>
            <button
              type="button"
              data-testid="install-android-app-button"
              onClick={() => void handleInstallClick()}
              className="min-h-[48px] shrink-0 rounded-xl border border-amber-400/60 bg-amber-500/20 px-3.5 text-xs font-extrabold text-amber-200 transition-colors hover:bg-amber-500/30"
            >
              {deferredPrompt ? 'Cài App ngay' : 'Cách cài Android'}
            </button>
          </div>

          {showManualGuide && (
            <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/90 p-3 text-xs leading-relaxed text-slate-200">
              <p className="font-bold text-amber-300">
                Cài nhanh trên điện thoại Android:
              </p>
              <p>
                1. Nhấn biểu tượng menu <strong>⋮</strong> ở góc trên bên phải
                trình duyệt Chrome.
              </p>
              <p>
                2. Chọn <strong>Cài đặt ứng dụng</strong> (hoặc{' '}
                <strong>Thêm vào màn hình chính</strong>) để tạo icon ứng dụng
                ngoài màn hình.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Dòng phiên bản & nút kiểm tra bản cập nhật */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-800/90 pt-2.5">
        <div className="text-xs text-slate-300">
          <span className="font-bold text-slate-200">
            Phiên bản v{APP_VERSION}
          </span>
          {isInstalled && (
            <span className="ml-2 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
              {isNativeApk ? 'Bản APK Android' : 'Đã cài App'}
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid="check-update-button"
          disabled={checkingUpdate}
          onClick={() => void handleManualCheckUpdate()}
          className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800/90 px-3.5 text-xs font-bold text-slate-200 transition-colors hover:border-slate-500 disabled:opacity-50"
        >
          {checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra cập nhật'}
        </button>
      </div>

      {statusNote && (
        <p className="text-xs font-medium text-amber-200">{statusNote}</p>
      )}
    </section>
  );
}
