# THUDUN-AI ☤

Web app agent AI tự cải thiện, phỏng theo **Hermes Agent** của Nous Research (MIT). Chạy trên Vercel, giao diện tiếng Việt, dùng được trên iPhone.

## Tính năng
- **Trò chuyện có công cụ**: agent tự gọi công cụ nhiều bước, hiển thị từng bước, dừng giữa chừng, xếp hàng tin nhắn, đính kèm ảnh/tệp, nói bằng micro, đọc to.
- **Công cụ** (bật/tắt ở mục Công cụ): tìm web, đọc trang web, chạy Python (Pyodide: pandas, matplotlib…) và JavaScript trong trình duyệt, đọc/ghi/sửa tệp trong `/workspace` ảo, bộ nhớ, kỹ năng, tìm phiên cũ, danh sách việc, lịch tự động, agent con chạy song song, tạo ảnh, đọc to, nhìn ảnh, hỏi lại, gửi Telegram.
- **Vòng tự học**: sau việc phức tạp (≥5 công cụ) hoặc mỗi N lượt, agent tự xem lại và lưu bộ nhớ/kỹ năng. Lệnh `/refine`, `/learn`.
- **Bộ nhớ** USER + MEMORY có ngân sách ký tự (như Hermes), nạp vào mọi phiên.
- **Kỹ năng**: 43 kỹ năng gốc của Hermes (MIT, tải khi cần) + 4 kỹ năng tiếng Việt; tạo, sửa, nhập/xuất SKILL.md; gọi bằng `/tên-kỹ-năng`.
- **Lịch tự động**: "mỗi 30 phút", "hằng ngày 07:30", "thứ 2-6 08:00", cron, một lần; kết quả vào hộp Kết quả hoặc Telegram.
- **Nhiều nguồn AI**: Máy chủ (biến môi trường), Puter (miễn phí), Pollinations (miễn phí), OpenRouter, Nous Portal, OpenAI, Anthropic, Gemini, Groq, DeepSeek, xAI, Mistral, tuỳ chỉnh. Tự chuyển sang giao thức `<tool_call>` văn bản khi model không hỗ trợ function calling.
- **Bot Telegram** qua webhook serverless, có danh sách người được phép.
- Lệnh: `/new /retry /undo /title /compress /model /personality /goal /plan /btw /bg /learn /refine /search /usage /save /voice /theme /stop /help`.
- Thống kê token, nhật ký, kiểm tra sức khoẻ (doctor), sao lưu/khôi phục.

## Cấu trúc
```
index.html     khung trang + giao diện (CSS)
js/0-9-*.js    toàn bộ agent và các trang (chạy trong trình duyệt)
api/index.js   máy chủ Vercel: proxy LLM, tìm web, đọc web, Telegram
vercel.json    chuyển /api/chat, /api/search… vào api/index.js
package.json
```
Nội dung 43 kỹ năng Hermes tải khi cần từ GitHub (NousResearch/hermes-agent, ghim commit `2f1169e7` của bản zip) và lưu đệm trong trình duyệt.

## Deploy lên Vercel
- **Cách khuyên dùng**: đẩy cả thư mục lên repo GitHub, rồi vercel.com → Add New → Project → Import repo → Framework Preset **Other** → Deploy. Mỗi lần đẩy code mới, Vercel tự deploy lại.
- **Từ máy tính có Node.js**: `npx vercel --prod` trong thư mục này.
- Kiểm tra: mở `https://<tên>.vercel.app/api/health` phải thấy `"ok":true`.

## Biến môi trường (tuỳ chọn) — Vercel → Settings → Environment Variables, rồi Redeploy
| Biến | Ý nghĩa |
|---|---|
| `LLM_BASE_URL` | API tương thích OpenAI, ví dụ `https://openrouter.ai/api/v1`, `https://api.groq.com/openai/v1`, `https://generativelanguage.googleapis.com/v1beta/openai`. Anthropic: `https://api.anthropic.com` |
| `LLM_API_KEY` | Khóa của nhà cung cấp |
| `LLM_MODEL` | Tên model mặc định |
| `ACCESS_PASSWORD` | Mật khẩu để người lạ không dùng khóa máy chủ của bạn. **Nên đặt** khi có `LLM_API_KEY`. Nhập lại trong app ở mục Mô hình |
| `TAVILY_API_KEY` / `BRAVE_API_KEY` | Tìm web ổn định hơn (mặc định dùng DuckDuckGo/Bing/Mojeek/Wikipedia miễn phí) |
| `TELEGRAM_BOT_TOKEN` | Token bot từ @BotFather |
| `TELEGRAM_ALLOWED_USERS` | ID Telegram được phép dùng bot, cách nhau dấu phẩy |
| `TELEGRAM_HOME_CHAT_ID` | Chat nhận kết quả lịch tự động (mặc định: ID đầu tiên ở trên) |
| `SOUL_PROMPT` | Tính cách riêng cho bot Telegram |

Không đặt biến nào thì app vẫn chạy: nguồn AI tự chọn **Puter miễn phí** (đăng nhập Puter khi được hỏi).

## Giới hạn
- Dữ liệu (phiên, bộ nhớ, kỹ năng, tệp, lịch) nằm trong trình duyệt của từng người dùng. Dùng Hệ thống → Sao lưu để chuyển máy.
- Lịch tự động chạy khi app đang mở trong một tab; lần lỡ trong 24 giờ chạy bù khi mở lại.
- Không có terminal thật. Python chạy bằng Pyodide trong trình duyệt (không truy cập mạng).
- Bot Telegram nhớ ngắn hạn vài lượt gần nhất, có thể quên khi máy chủ khởi động lại.

## Giấy phép
Mã THUDUN-AI viết mới. Ý tưởng, prompt và thư viện kỹ năng lấy từ [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) — MIT License, © 2025 Nous Research.
