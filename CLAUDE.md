# Sổ Chi Tiêu — ghi chú cho Claude

## Quy tắc phát hành: LUÔN cập nhật số phiên bản

Người dùng nhìn số phiên bản ở **Cài đặt → Về ứng dụng → Phiên bản & giấy phép**
để biết iPhone đã tải bản mới về chưa. Số đó mà sai thì còn tệ hơn không hiện gì.

**Mỗi lần sửa mã nguồn rồi phát hành (commit + push lên GitHub Pages)**, sửa cả ba chỗ:

| Tệp | Sửa gì |
|---|---|
| `js/version.js` | `APP_VERSION` (dạng `1.10.0`, không có chữ `v`), `APP_RELEASED` (ngày hôm nay, `YYYY-MM-DD`), `APP_NOTE` (một câu bản này có gì mới) |
| `sw.js` | `const VERSION = 'v1.10.0'` — **bắt buộc**, đây là thứ khiến iPhone chịu tải lại bản mới |
| `package.json` | `"version": "1.10.0"` |

Quy ước số: sửa lỗi → tăng số cuối; thêm tính năng → tăng số giữa.

Chạy `node tools/test-version.js` (hoặc `npm test`, nó chạy bài này trước)
để chắc ba chỗ khớp nhau. Lệch một chỗ là bài kiểm thử đỏ ngay.

Thêm tệp `.js` mới thì nhớ thêm vào mảng `SHELL` trong `sw.js`,
không thì mở app lúc mất mạng sẽ trắng màn hình.

## Trước khi commit

```powershell
npm test                 # chốt phiên bản + bộ bóc tách
node tools/test-sync.js  # đồng bộ Google (máy chủ giả)
node tools/test-gs.js    # Code.gs chạy trong Node
node tools/test-update.js  # app có tự lên bản mới không
node tools/test-lock.js    # khoá app (Face ID bằng chip ảo của Chrome)
npm run serve            # cửa sổ khác
node tools/smoke.js      # app thật trong Chrome + ảnh chụp vào .smoke/
```

## Ngôn ngữ

Toàn bộ giao diện, chú thích mã nguồn, thông điệp commit và tài liệu đều bằng **tiếng Việt**.
