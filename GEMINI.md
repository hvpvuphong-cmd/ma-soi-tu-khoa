# QUY TẮC DỰ ÁN: MA SÓI SUY LUẬN TỪ KHÓA (v2.2 — KHO 520 CẶP TỪ, KHÓA TỪ VĨNH VIỄN, 8 BẢN NHẠC SẢNH & TÁCH BIỆT GIAO DIỆN 1 MÁY / ONLINE)

## 1. Mục tiêu và giới hạn phạm vi
- Xây dựng ứng dụng trò chơi suy luận từ khóa 3 vai trò (**Dân thường**, **Sói**, **Mũ trắng**) cho nhóm **5–15 người chơi**, hỗ trợ song song **2 chế độ**:
  1. **Chuyền tay 1 máy (Pass-and-Play Offline)**: Giữ giao diện trực quan gọn nhẹ như truyền thống, **không** áp đặt đồng hồ ép lượt 40 giây hay đếm ngược 3 phút của Phòng Online; hoạt động 100% ngoại tuyến với kho **520 cặp từ tiếng Việt** tích hợp sẵn.
  2. **Phòng Online nhiều máy (Online Room + Voice Mic)**: Tạo phòng với **Mã phòng (ID 6 chữ số)** để bạn bè tham gia từ nhiều thiết bị, kiểm soát Mic tự động theo đúng lượt nói 40 giây (2 lượt/người) và phòng bình chọn 3 phút.
- **Khóa vĩnh viễn cặp từ đã chơi trên thiết bị (`masoi_permanent_used_pairs_v1`)**: Ngay khi kết thúc màn chơi (`RESULT`) ở **bất kỳ chế độ nào** (Chuyền tay 1 máy hoặc Phòng Online), cặp từ đó được ghi khóa vĩnh viễn trên thiết bị và đồng bộ lên Phòng Online để **không bao giờ xuất hiện lại trên thiết bị đó nữa**.
- Không cần đăng nhập tài khoản, không dùng cơ sở dữ liệu trả phí bên ngoài, **chi phí vận hành 0 đồng** (Cloudflare Workers + Durable Objects gói miễn phí + WebRTC STUN miễn phí).
- Toàn bộ giao diện, thông báo, tên chủ đề và bộ từ khóa viết bằng tiếng Việt tự nhiên.

## 2. Công nghệ bắt buộc
- Giao diện: React + Vite + TypeScript (chế độ strict) + Tailwind CSS + `vite-plugin-pwa` + Capacitor Android (`.apk`).
- Kiểm thử: Vitest cho logic lõi (`src/core/`) và tầng Worker (`worker/`).
- Máy chủ trung gian & phòng chơi thời gian thực: Cloudflare Workers tích hợp Static Assets (`wrangler.jsonc`) và **Durable Objects (`GameRoomDO`)** có bộ hẹn giờ `alarm()`.
- Trí tuệ nhân tạo: Google Gemini REST API gọi từ Cloudflare Worker (`gemini-3.5-flash-lite`), không lộ `GEMINI_API_KEY`.

## 3. Luật chơi, Lượt nói 40 giây, Bình chọn 3 phút & Kiểm soát Mic
| Tổng người | Dân thường | Sói | Mũ trắng |
|---:|---:|---:|---:|
| 5 | 3 | 1 | 1 |
| 6 | 4 | 1 | 1 |
| 7 | 4 | 2 | 1 |
| 8 | 5 | 2 | 1 |
| 9 | 6 | 2 | 1 |
| 10 | 6 | 2 | 2 |
| 11 | 7 | 2 | 2 |
| 12 | 7 | 3 | 2 |
| 13 | 8 | 3 | 2 |
| 14 | 9 | 3 | 2 |
| 15 | 9 | 4 | 2 |

- Ràng buộc cấu hình thủ công: `wolfCount >= 1`, `whiteCount >= 0`, `civilianCount >= wolfCount + 1`, tổng số người trong khoảng `5..15`.
- Dân thường và Sói **CHỈ thấy từ khóa của mình**, không thấy tên vai trò. Mũ trắng không có từ (`word = null`) và thấy rõ thông báo vai trò Mũ trắng.
- Mặc định `preventWhiteFirstSpeaker = true`: người mở lời đầu tiên của vòng 1 không được là Mũ trắng.
- Xáo trộn vai trò bằng thuật toán Fisher-Yates.
- **Chế độ Chuyền tay 1 máy (Offline)**: Thảo luận tự do ngoài đời (kèm đồng hồ bấm giờ tùy chọn bật/tắt, mặc định tắt), bấm **"Bắt đầu loại người"** bất cứ lúc nào cả nhóm sẵn sàng và chọn loại trực tiếp (có nút **"Quay lại thảo luận"**).
- **Cơ chế chơi theo lượt nói ở Phòng Online (`DISCUSSING` — 2 lượt/người × 40 giây)**:
  - Trong mỗi vòng Online, bắt đầu từ `firstSpeakerId`, mỗi thành viên còn sống lần lượt nói trong **40 giây đếm ngược**, lặp đủ **2 lượt cho mỗi thành viên còn sống** (Hiệp 1 rồi Hiệp 2).
  - Phòng Online: **Chỉ duy nhất thành viên đang tới lượt nói mới được mở Mic**; tất cả các thành viên còn lại (kể cả người còn sống chưa tới lượt và người đã bị loại) đều bị khóa Mic tạm thời. Người đang nói có thể bấm kết thúc lượt sớm hoặc hết 40 giây tự chuyển sang người kế tiếp.
  - Chỉ sau khi **tất cả thành viên còn sống hoàn thành đủ 2 lượt nói**, Phòng Online mới tự động chuyển sang **Phòng Bình Chọn (`VOTING`)**.
- **Cơ chế Phòng Bình Chọn Online (`VOTING` — Đếm ngược 3 phút = 180 giây & Phiếu trắng)**:
  - Phòng Online: Khi vào Phòng Bình Chọn, **tất cả Mic của những người chơi còn sống đều được mở khóa và bật lên** để cả nhóm tranh luận; người đã bị loại ở các vòng trước vẫn bị ngắt Mic cho tới khi ván kết thúc (`RESULT`).
  - Thời gian đếm ngược bình chọn là **3 phút (180 giây)**.
  - Nếu hết 3 phút mà có thành viên chưa bình chọn thì tự động tính là **Phiếu trắng** (`ABSTAIN`).
  - Ngay khi tất cả thành viên còn sống đã gửi xong lựa chọn của mình, phiên bình chọn **kết thúc ngay lập tức**.
  - Kết quả kiểm phiếu:
    - Nếu tất cả đều là phiếu trắng (`0` phiếu bầu cho ứng viên): không ai bị loại, sang vòng mới.
    - Nếu có duy nhất 1 người cao phiếu nhất: loại ngay người đó và hiển thị màn **Công bố vai trò thực sự** cho tất cả người chơi cùng biết (không lộ từ khóa).
    - Nếu hòa phiếu cao nhất ở lượt 1: mở **vòng bầu phụ (lượt 2, 3 phút)** chỉ gồm những người đồng phiếu cao nhất; nếu lượt 2 vẫn hòa thì không ai bị loại và sang vòng tiếp theo.
- **Bỏ hoàn toàn "Cơ hội lật kèo của Mũ trắng" & Điều kiện thắng/thua**:
  - Khi Mũ trắng bị bình chọn loại: **bị loại ngay lập tức** như các vai trò khác (không có màn đoán từ lật kèo), công bố vai trò Mũ trắng và ngắt Mic tới hết ván.
  - Thứ tự xét thắng/thua sau mỗi lượt loại người:
    1. Nếu `wolfAlive === 0 && whiteAlive === 0` -> **Phe Dân thường thắng** (`winner = 'civilian'`), sang `RESULT`.
    2. Nếu chỉ còn `<= 2` người sống sót mà trong đó có Mũ trắng (`totalAlive <= 2 && whiteAlive >= 1`) -> **Mũ trắng thắng** (`winner = 'white'` — ẩn mình không có từ khóa nhưng sống sót xuất sắc tới cuối cùng!), sang `RESULT`.
    3. Nếu `wolfAlive >= civAlive + whiteAlive` -> **Phe Sói thắng** (`winner = 'wolf'`), sang `RESULT`.
    4. Nếu chưa kết thúc -> tăng `roundNumber` lên 1, chọn `firstSpeakerId` ngẫu nhiên từ người còn sống, tạo hàng đợi 2 lượt nói × 40 giây cho vòng mới (`DISCUSSING`).

## 4. Hệ thống "Âm thanh" theo ngữ cảnh & 8 bản nhạc Sảnh phát ngẫu nhiên
- Gọi thống nhất trên giao diện là **"Âm thanh"** (nút bật/tắt chung).
- **Tại Sảnh trò chơi & Màn kết quả (`lobby`)**: Phát trộn ngẫu nhiên (Fisher-Yates shuffle, kèm nút `⏭` đổi bài) **8 tác phẩm nhạc game kinh điển**: *Sweden / Wet Hands* (Minecraft), *To Zanarkand* (Final Fantasy X), *Dearly Beloved* (Kingdom Hearts), *Secunda* (Skyrim), *Weight of the World / Kainé Salvation* (NieR), *Dirtmouth* (Hollow Knight), *Light of Nibel* (Ori and the Blind Forest), và *Dire, Dire Docks* (Super Mario 64).
- **Trong lúc chơi mô tả (`DISCUSSING` / `DISTRIBUTING`)**: **KHÔNG phát nhạc nền** để tập trung tuyệt đối vào giọng nói; Phòng Online phát **âm thanh đếm ngược ở 10 giây cuối cùng (`10..1s`)** của mỗi lượt 40 giây.
- **Trong Phòng Bình Chọn (`VOTING`)**: Phát **nhạc nền kịch tính, căng thẳng** xuyên suốt phiên bình chọn + **âm thanh đếm ngược ở 10 giây cuối cùng (`10..1s`)** của đồng hồ 3 phút Online.
- **Khi kết thúc bình chọn & Công bố vai trò người bị loại**: Phát **nhạc cao trào kịch tính, hồi hộp** (trống dồn + âm trầm phán quyết).

## 5. Kỷ luật thực thi của tác tử
- Trước khi cài thêm bất kỳ gói phụ thuộc nào ngoài danh sách hiện có, phải nêu rõ lý do.
- Tách hoàn toàn logic thuần trong `src/core/` khỏi React và khỏi tầng mạng.
- Sau mỗi chặng code, bắt buộc chạy `npm run typecheck` và `npm test`; tự sửa cho tới khi sạch lỗi mới được báo cáo hoàn thành.
