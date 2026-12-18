# QUY TẮC DỰ ÁN: MA SÓI SUY LUẬN TỪ KHÓA (PASS-AND-PLAY)

## 1. Mục tiêu và giới hạn phạm vi
- Xây dựng website trò chơi suy luận từ khóa 3 vai trò (Dân thường, Sói, Mũ trắng) dùng 1 điện thoại chuyền tay (pass-and-play) cho nhóm 5–15 người chơi trực tiếp ngoài đời.
- Không cần đăng nhập, không dùng cơ sở dữ liệu, không dùng WebSocket, chi phí vận hành 0 đồng.
- Toàn bộ giao diện, thông báo, tên chủ đề và bộ từ khóa đều viết bằng tiếng Việt tự nhiên, quen thuộc với người trẻ Việt Nam.
- Không tự ý thêm tính năng ngoài đặc tả (chat, phòng online, bảng xếp hạng máy chủ, thanh toán, quảng cáo).

## 2. Công nghệ bắt buộc
- Giao diện: React + Vite + TypeScript (chế độ strict) + Tailwind CSS + `vite-plugin-pwa`.
- Kiểm thử: Vitest cho logic lõi (`src/core/`).
- Máy chủ trung gian và lưu trữ tĩnh: Cloudflare Workers tích hợp Static Assets (`wrangler.jsonc`), phục vụ `./dist` và xử lý API cùng tên miền (same-origin) tại `/api/generate-pair`.
- Trí tuệ nhân tạo: Google Gemini REST API gọi từ Cloudflare Worker, mặc định mô hình `gemini-3.5-flash-lite` (đọc từ biến môi trường `env.GEMINI_MODEL` nếu có).
- Tuyệt đối không gọi trực tiếp Gemini API từ trình duyệt và không nhúng `GEMINI_API_KEY` vào mã nguồn frontend, `GEMINI.md` hay `wrangler.jsonc`. Dùng `.dev.vars` khi chạy cục bộ (phải có trong `.gitignore`) và `wrangler secret put GEMINI_API_KEY` khi triển khai.

## 3. Luật chơi và bảng cân bằng cố định (5–15 người)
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
- Mặc định `showRoleToWolfAndCiv = false`: Dân thường và Sói CHỈ thấy từ khóa của mình, không thấy tên vai trò. Mũ trắng không có từ (`word = null`) và thấy rõ thông báo vai trò Mũ trắng.
- Mặc định `preventWhiteFirstSpeaker = true`: người mở lời vòng 1 không được là Mũ trắng.
- Xáo trộn vai trò bằng thuật toán Fisher-Yates (cấm dùng `Array.sort(() => Math.random() - 0.5)`).
- Chống hòa phiếu phức tạp trên app: ở pha `VOTING`, nhóm tự thảo luận lại ngoài đời và chọn 1 người cuối cùng để loại.
- Điều kiện chuyển pha và thắng/thua (ưu tiên đánh giá theo đúng thứ tự):
  1. Khi người bị bình chọn loại có `role === 'white'`: chuyển sang `WHITE_GUESS` với `whiteGuessTrigger = 'ELIMINATED'`.
     - Nếu cả nhóm bấm "Cả nhóm công nhận ĐÚNG" -> `winner = 'white'`, chuyển sang `RESULT`.
     - Nếu bấm "CHƯA ĐÚNG" -> đánh dấu Mũ trắng `alive = false`, `eliminatedRound = roundNumber`, rồi chạy bước kiểm tra 3–5 bên dưới.
  2. Khi người bị bình chọn loại không phải Mũ trắng: đánh dấu `alive = false`, `eliminatedRound = roundNumber`, rồi chạy bước kiểm tra 3–5.
  3. Nếu `wolfAlive === 0 && whiteAlive === 0` -> `winner = 'civilian'`, chuyển sang `RESULT`.
  4. Nếu `alive.length === 2 && whiteAlive === 1` -> KHÔNG kết thúc ngay; chuyển sang `WHITE_GUESS` với `whiteGuessTrigger = 'FINAL_TWO'` và `pendingEliminatedId` là ID của Mũ trắng còn sống.
     - Nếu Mũ trắng đoán ĐÚNG -> `winner = 'white'`, sang `RESULT`.
     - Nếu Mũ trắng đoán SAI -> đánh dấu Mũ trắng bị loại; phe của người sống sót còn lại thắng (`wolf` nếu còn Sói, `civilian` nếu còn Dân thường), sang `RESULT`.
  5. Nếu `wolfAlive >= civAlive + whiteAlive` -> `winner = 'wolf'`, chuyển sang `RESULT`.
  6. Nếu chưa kết thúc -> tăng `roundNumber` lên 1, chọn `firstSpeakerId` ngẫu nhiên từ những người còn sống, quay về `DISCUSSING`.

## 4. Mô hình dữ liệu và lưu trữ cục bộ
- Khóa `localStorage`: `masoi_word_state_v1`.
- Lưu kèm `schemaVersion: 1` để an toàn khi nâng cấp sau này.
- Các kiểu bắt buộc trong `src/core/types.ts`: `Role`, `Phase`, `WhiteGuessTrigger` (`'ELIMINATED' | 'FINAL_TWO'`), `WordPair`, `Player`, `GameConfig`, `GameState`.
- Lưu `usedPairs` dưới dạng mảng chuỗi chuẩn hóa `"worda|wordb"` (chữ thường, gộp khoảng trắng thừa).
- Hàng đợi `cachedPairs`: mỗi lần gọi AI trả về tối đa 5 cặp; khi số cặp chưa dùng trong `cachedPairs` nhỏ hơn 2 thì tự gọi nền bổ sung (background fetch).

## 5. Hợp đồng API `/api/generate-pair`
- Phương thức: `POST /api/generate-pair`, `Content-Type: application/json`.
- Đầu vào: `{ theme: string, difficulty: 'de' | 'trung_binh' | 'kho', excludePairs: string[] }` (Worker tự cắt tối đa 40 phần tử cuối của `excludePairs`).
- Đầu ra thành công (`200`): `{ source: 'ai', pairs: WordPair[] }` (mỗi `WordPair` gồm `wordA`, `wordB`, `category`, `difficulty`, `hintWhyClose`).
- Đầu ra dự phòng (không trả lỗi 500 thô):
  - `429` (`RATE_LIMIT`), `504` (`TIMEOUT` khi quá 6 giây), `502` (`UPSTREAM_ERROR` hoặc `INVALID_OUTPUT`), `503` (`MISSING_KEY`), tất cả đều trả JSON `{ source: 'fallback', pairs: [], reason: string }`.
- Lược đồ JSON gửi Gemini (Structured Output): giữ phẳng và gọn, KHÔNG nhúng `minItems`/`maxItems` cứng vào schema để tránh phình grammar; ghi yêu cầu "sinh đúng 5 cặp" trong prompt và kiểm tra lại mảng đầu ra ở mã Worker.
- Hậu kiểm tại Worker: loại bỏ mọi cặp có `wordA` hoặc `wordB` rỗng, dài hơn 28 ký tự, hoặc trùng nhau sau chuẩn hóa.
- Khi gọi Gemini 3.5 Flash-Lite, ưu tiên mức suy luận thấp (`thinkingLevel: "MINIMAL"`) để phản hồi nhanh.

## 6. Giao diện, chống lộ thông tin và cấu trúc thư mục
- Nền tối tương phản cao (dark mode), ưu tiên di động (mobile-first, kiểm thử chuẩn ở khung 390×844), nút chạm tối thiểu 48 px.
- Khi xem từ: dùng nhấn giữ (`onPointerDown` / `onPointerUp` / `onPointerCancel` / `onPointerLeave`), kèm công tắc dự phòng chạm để mở/đóng cho máy dán kính cường lực. Vô hiệu hóa chọn văn bản (`select-none`) và menu chuột phải.
- Chống lộ qua hệ điều hành: làm mờ/ẩn nội dung từ ngay khi `visibilitychange` phát hiện `document.hidden === true`; dùng `history.replaceState` để không vuốt quay lại màn hình phát từ cũ; gắn cảnh báo `beforeunload` khi đang ở pha `DISTRIBUTING`, `DISCUSSING`, `VOTING`, `WHITE_GUESS`.
- Cấu trúc bắt buộc:
  - `public/manifest.webmanifest`, `public/icons/`
  - `src/assets/fallback_pairs.json` (120 cặp từ tiếng Việt sạch, không trùng lặp)
  - `src/core/{types.ts, roleBalance.ts, winCondition.ts, gameReducer.ts, storage.ts}`
  - `src/services/pairService.ts`
  - `src/components/{HoldToRevealCard.tsx, PlayerList.tsx, TurnTimer.tsx}`
  - `src/pages/{SetupScreen.tsx, DistributeScreen.tsx, DiscussScreen.tsx, VoteScreen.tsx, WhiteGuessScreen.tsx, ResultScreen.tsx}`
  - `worker/index.ts`, `wrangler.jsonc`, `tsconfig.worker.json`

## 7. Kỷ luật thực thi của tác tử
- Trước khi cài thêm bất kỳ gói phụ thuộc nào ngoài danh sách trên, phải nêu rõ lý do.
- Tách hoàn toàn logic thuần trong `src/core/` khỏi React và khỏi tầng mạng.
- Sau mỗi chặng code, bắt buộc chạy `npm run typecheck` (hoặc `tsc --noEmit`) và `npm test`; tự sửa cho tới khi sạch lỗi mới được báo cáo hoàn thành.
