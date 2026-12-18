# Ma Sói Từ Khóa (Pass-and-Play • Web & Android App)

Ứng dụng chơi trò **Ma Sói Suy Luận Từ Khóa** 3 vai trò (**Dân thường**, **Sói**, **Mũ trắng**) dùng **1 điện thoại chuyền tay** cho nhóm **5–15 người chơi** trực tiếp ngoài đời.

- Hỗ trợ cài đặt thành **Ứng dụng Android** theo cả 2 cách: **PWA một chạm từ trình duyệt** hoặc **tệp cài đặt gốc `.apk`**.
- Có sẵn **120 cặp từ tiếng Việt** chia đều 6 chủ đề & 3 độ khó, chơi mượt 100% cả khi **mất mạng ngoại tuyến**.
- Tự nạp nền cặp từ mới từ **Google Gemini (`gemini-3.5-flash-lite`)** và kiểm tra **bản cập nhật phiên bản mới** qua Cloudflare Worker.

---

## 1. Cài đặt & chạy phát triển cục bộ

```bash
npm install
```

### Chạy máy chủ mạng LAN Wi-Fi để điện thoại Android cùng Wi-Fi truy cập

```bash
npm run build
npm run dev:lan
```
Sau đó mở Chrome trên điện thoại Android cùng mạng Wi-Fi và truy cập `http://<IP_WiFi_Máy_Tính>:8788`.

### Gắn khóa Gemini AI khi chạy cục bộ

1. Sao chép `.dev.vars.example` thành `.dev.vars`:
   ```powershell
   Copy-Item .dev.vars.example .dev.vars
   ```
2. Điền khóa `GEMINI_API_KEY=AIzaSy...` vào `.dev.vars` rồi chạy `npm run dev:lan`.

---

## 2. Triển khai lên Cloudflare Workers (`https://*.workers.dev`)

```powershell
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npm run build
npx wrangler deploy
```

Khi đã có link `https://...workers.dev`, điện thoại Android truy cập vào có thể bấm nút **"Cài App ngay"** ngay trên màn hình chính để tải ứng dụng ra màn hình điện thoại (không cần file APK và tự động cập nhật ngầm mỗi khi bạn deploy bản mới).

---

## 3. Xuất tệp cài đặt `.apk` cho Android

Dự án đã cấu hình sẵn **Capacitor Android** trong thư mục `android/` với biểu tượng Ma Sói riêng và khóa màn hình dọc.

### Cách A: Xuất `.apk` tự động miễn phí trên đám mây (Không cần cài Android Studio nặng máy)
1. Đẩy mã nguồn dự án này lên một kho GitHub của bạn.
2. Vào tab **Actions -> Build Android APK -> Run workflow** (có thể điền URL Cloudflare Worker của bạn vào ô `api_base_url` để bản `.apk` dùng được AI Gemini và báo cập nhật mới).
3. Sau khoảng 2 phút, tải tệp **`MaSoiTuKhoa-v1.0.0.apk`** ngay tại mục **Artifacts** (hoặc mục **Releases** khi bạn đẩy tag `v1.0.0`).

### Cách B: Xuất `.apk` trực tiếp trên máy tính (nếu máy có cài Android Studio / JDK 21)
```powershell
npm run android:sync
cd android
.\gradlew.bat assembleDebug
```
Tệp `.apk` sẽ nằm tại `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## 4. Phát hành phiên bản cập nhật mới trong tương lai

Mỗi khi bạn chỉnh sửa giao diện, luật chơi hoặc thêm từ khóa mới và muốn thông báo cập nhật cho người chơi Android:

```powershell
# Tự động nâng số phiên bản đồng bộ trên Web, Worker và Android Gradle
npm run version:bump -- 1.1.0 "Thêm chủ đề mới và cải tiến giao diện"

# Đóng gói và đẩy bản mới lên Cloudflare
npm run android:sync
npx wrangler deploy
```

- **Người dùng cài bản PWA**: Tự động nhận bản `v1.1.0` mới hoặc bấm nút **Cập nhật ngay** trên màn hình chính.
- **Người dùng cài bản `.apk`**: Khi mở app có mạng sẽ thấy thông báo **"Bản cập nhật mới v1.1.0"** kèm ghi chú thay đổi và nút tải file `.apk` mới (chỉ cần trỏ biến `APK_DOWNLOAD_URL` trong `wrangler.jsonc` tới link GitHub Release chứa file `.apk` mới).
