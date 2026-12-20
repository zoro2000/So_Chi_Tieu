# Sổ Chi Tiêu

Ứng dụng quản lý chi tiêu hàng tháng cho iPhone. Chạy **hoàn toàn trên máy bạn**, không máy chủ,
không tài khoản, **không tốn một đồng nào** — không thư viện trả phí, không license bên thứ ba.

![Tổng quan](docs/anh/tong-quan.png)

---

## 1. Vì sao là web app (PWA) chứ không phải app Swift?

| | PWA (cách này) | App native Swift |
|---|---|---|
| Máy để lập trình | **Windows / Mac / Linux đều được** | Bắt buộc máy Mac + Xcode |
| Chi phí | **0 đ** | Tài khoản Apple Developer 99 USD/năm, hoặc phải cắm máy ký lại app mỗi 7 ngày |
| Cài lên iPhone | Safari → Chia sẻ → Thêm vào Màn hình chính | Xcode / TestFlight |
| Chạy offline | Có (service worker) | Có |
| Camera, OCR, lưu trữ | Có | Có |
| Sửa đổi về sau | Sửa file, tải lại trang | Build lại, ký lại, cài lại |

Bạn đang dùng Windows 11, nên PWA là con đường duy nhất vừa miễn phí vừa khả thi.
Mã nguồn vẫn là của bạn, muốn chuyển sang native sau này vẫn giữ nguyên được toàn bộ
logic bóc tách và báo cáo.

---

## 2. Cài lên iPhone

### Cách khuyên dùng — GitHub Pages (miễn phí, HTTPS)

iPhone chỉ cho cài app lên Màn hình chính qua **HTTPS**. GitHub Pages cho HTTPS miễn phí:

```powershell
cd D:\Tool_ca_nhan\Manage_money
git init
git add .
git commit -m "So Chi Tieu"
# tạo một repo PRIVATE tên so-chi-tieu trên github.com rồi:
git remote add origin https://github.com/<tên-tài-khoản>/so-chi-tieu.git
git branch -M main
git push -u origin main
```

Vào repo → **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**.
Sau 1–2 phút sẽ có địa chỉ `https://<tên-tài-khoản>.github.io/so-chi-tieu/`.

> GitHub Pages của repo **private** vẫn công khai nội dung với ai biết link.
> Vì app không gửi dữ liệu đi đâu, người lạ mở link chỉ thấy một sổ trống —
> dữ liệu của bạn nằm trong iPhone của bạn, không nằm trên GitHub.

Trên iPhone:

1. Mở link bằng **Safari** (không phải Chrome).
2. Bấm nút **Chia sẻ** → **Thêm vào Màn hình chính**.
3. Mở app từ Màn hình chính. Vào **Cài đặt → Lưu lâu dài → Bật ngay**.

### Chạy thử trên máy tính

```powershell
cd D:\Tool_ca_nhan\Manage_money
npm run serve
```

Mở `http://localhost:8080`. Lệnh này cũng in ra địa chỉ LAN để xem thử trên điện thoại
cùng Wi-Fi (xem thử thôi — cài lên Màn hình chính vẫn cần HTTPS).

---

## 3. Năm yêu cầu, làm ở đâu

### ① Quét thông tin chuyển khoản từ ảnh chụp màn hình

Thẻ **Quét** có ba đường vào, dùng cái nào cũng được:

| Cách | Mô tả | Độ chính xác |
|---|---|---|
| **Chụp / chọn ảnh** | Chọn ảnh chụp màn hình biên lai. App xử lý ảnh (xám hoá, kéo giãn tương phản, phóng to) rồi đọc bằng Tesseract.js ngay trong trình duyệt. | Cao |
| **Dán nội dung** | Giữ vào ảnh trên iPhone → **Sao chép văn bản** (Live Text của iOS) → dán vào app. | **Cao nhất** |
| **Phím tắt iOS** | Shortcut trích xuất văn bản từ ảnh rồi chép vào bộ nhớ tạm, hoặc mở thẳng app qua deep link. | Cao nhất |

App bóc tách được: **số tiền, tiền ra hay tiền vào, ngày giờ, nội dung chuyển khoản,
người nhận, ngân hàng, phí, số dư** — và **không nhầm số dư thành số tiền giao dịch**
(đây là lỗi hay gặp nhất khi đọc SMS ngân hàng).

Nhận được cả ảnh **sao kê nhiều dòng**: mỗi dòng thành một giao dịch riêng.

Đã thử với mẫu của Vietcombank, Techcombank, MB Bank, ACB, BIDV, VietinBank, TPBank,
MoMo, ZaloPay, VietQR… (xem `tools/test-parser.js`).

### ② Phân chia theo hạng mục

25 hạng mục dựng sẵn (Ăn uống, Đi lại & Xăng xe, Siêu thị, Điện nước, Giáo dục,
Hiếu hỉ, Bảo hiểm, Đầu tư…) kèm **gần 500 từ khoá tiếng Việt không dấu**.
Nội dung “CK an trua cty” tự vào **Ăn uống**, “dong phi bao hiem” tự vào **Bảo hiểm**.

Thêm / sửa / xoá hạng mục và từ khoá trong **Cài đặt → Hạng mục chi tiêu**.
Xoá một hạng mục thì các giao dịch của nó chuyển về mục **Khác**, không mất.

### ③ Không rõ hạng mục thì hỏi

Khi nội dung chuyển khoản không nói gì (ví dụ chỉ ghi “CK”), app **mở popup**:

- hiện số tiền, ngày, nội dung và **độ tin cậy** của lần đọc;
- cho sửa lại số tiền, ghi chú, thời gian nếu máy đọc nhầm (kèm các số tiền khác đọc được để bấm chọn);
- bắt buộc **chọn một hạng mục** hoặc **gõ tên hạng mục mới** — nút Lưu khoá cho tới khi chọn xong;
- tuỳ chọn **“Ghi nhớ cho giao dịch tương tự”** → lần sau nội dung giống vậy tự phân loại.

![Popup chọn hạng mục](docs/anh/popup-hang-muc.png)

Giao dịch cũ chưa phân loại được gom vào thẻ cảnh báo ở Tổng quan, bấm **Phân loại**
là app hỏi lần lượt từng khoản.

### ④ Gom nhóm Ngày → Tháng → Năm

Mỗi giao dịch lưu kèm `dayKey` (2026-12-18), `monthKey` (2026-12), `yearKey` (2026),
mỗi khoá là một chỉ mục riêng trong IndexedDB nên truy vấn rất nhanh.

- **Giao dịch**: gom theo ngày, mỗi ngày có tổng chi và tổng thu riêng.
- **Tổng quan**: một tháng — tổng chi, chi theo từng ngày, cơ cấu hạng mục.
- **Báo cáo → So sánh tháng**: chi theo từng ngày của tháng đang chọn, kèm đường
  trung bình mỗi ngày. Dùng nút ◀ ▶ trên thẻ để xem tháng khác; mặc định là tháng hiện tại.
- **Báo cáo → Theo năm**: 12 tháng của một năm + xếp hạng hạng mục cả năm.

### ⑤ So sánh

Thẻ **Báo cáo** có ba phần:

- **So sánh tháng** — chênh lệch với tháng trước (số tiền và %), biểu đồ 12 tháng,
  **chi theo từng ngày** của tháng đang chọn, ô “Tăng mạnh nhất / Giảm mạnh nhất”,
  và bảng **từng hạng mục: tháng này vs tháng trước**.
- **Theo hạng mục** — chọn một hạng mục, xem đường diễn biến 12 tháng, tổng, trung bình,
  tháng cao nhất, và bảng xếp hạng tháng.
- **Theo năm** — 12 tháng trong năm, tháng chi nhiều nhất / tiết kiệm nhất,
  hạng mục chi nhiều nhất cả năm.

![Báo cáo](docs/anh/bao-cao.png)

Mọi biểu đồ đều có nút **Xem bảng số liệu** — không bao giờ phải đoán giá trị từ màu sắc.

---

## 4. Chụp màn hình xong là vào sổ

### Vì sao không thể tự động 100% chỉ bằng app

iOS **không cho một trang web tự lấy ảnh trong máy** — không API nào làm được.
Nên cầu nối là app **Phím tắt** của iOS: nó đọc chữ từ ảnh bằng OCR của Apple
(chính xác hơn OCR trong trình duyệt) rồi đẩy đi.

### Cách tốt nhất: Phím tắt → Google Sheet → app (khuyên dùng)

Thiết lập một lần theo [google-apps-script/HUONG-DAN.md](google-apps-script/HUONG-DAN.md).
Sau đó:

```
chuyển khoản → chụp màn hình → gõ 2 lần vào lưng máy
             → biên lai bay thẳng lên Google Sheet của bạn
             → lúc nào mở app, giao dịch đã nằm sẵn trong sổ
             → đang mở app mà muốn thấy ngay: vuốt xuống, hoặc bấm ↻
```

Phím tắt gồm 3 hành động: *Lấy ảnh chụp màn hình mới nhất* → *Trích xuất văn bản từ hình ảnh*
→ *Nhận nội dung của URL* (POST tới Apps Script). Gán vào **Chạm vào mặt lưng** hoặc
**Nút tác vụ**. Máy nào có bộ kích hoạt **Ảnh chụp màn hình** trong thẻ Tự động hoá thì
đặt **Chạy ngay** — khi đó chụp xong là tự gửi, không phải chạm gì cả.

App kéo hộp thư về mỗi lần mở và mỗi lần bạn quay lại app:

- khoản nào **đọc rõ và đoán được hạng mục** → ghi thẳng, không làm phiền;
- khoản nào **chưa rõ hạng mục** → vẫn ghi nhưng để trống, thẻ *“N giao dịch chưa phân loại”*
  ở Tổng quan hỏi bạn khi tiện.

Cách này không quan tâm bạn dùng app trong Safari hay trên Màn hình chính — biên lai
nằm trên Google nên kho nào mở cũng nhận được, và dữ liệu có bản sao lưu sẵn.

### Cách không cần Google: bộ nhớ tạm

Phím tắt chỉ 3 hành động: *Lấy ảnh chụp màn hình mới nhất* → *Trích xuất văn bản từ hình ảnh*
→ **Sao chép vào bảng tạm**. Rồi mở app bấm nút **Dán biên lai vừa chép** ngay dưới số tổng chi.

### Các cách khác

| Cách | Thao tác | Cần cài |
|---|---|---|
| **Không cài gì** | Mở app → **Đọc ảnh chụp màn hình** → ảnh mới nhất nằm đầu danh sách | — |
| **Trang Chia sẻ** | Chụp màn hình → chạm ảnh thu nhỏ → Chia sẻ → phím tắt | Bật “Hiện trong Trang Chia sẻ” |
| **Live Text thủ công** | Giữ vào ảnh → **Sao chép văn bản** → mở app → Dán | — |
| **Tự động theo SMS** | Phím tắt → Tự động hoá → **Tin nhắn chứa** `VND` → gửi lên Google | Chỉ SMS, không đọc được thông báo đẩy |
| **Deep link (chỉ trong Safari)** | Phím tắt mở `#add?t=…`, popup hiện ngay | Dữ liệu nằm ở kho của Safari |

Hướng dẫn từng bước nằm sẵn trong app ở thẻ **Quét**.

## 5. Dữ liệu của bạn — và cách không bao giờ mất

Sổ nằm trong **IndexedDB** ngay trên iPhone: không máy chủ, không tài khoản, không ai đọc được.
Ảnh chụp màn hình được xử lý trong máy, không gửi đi đâu.

Dữ liệu chỉ nằm một chỗ thì có rủi ro: xoá app, bấm “Xoá dữ liệu trang web” trong Cài đặt Safari,
hỏng máy, đổi máy. Có ba lớp bảo vệ, dùng được đồng thời:

| Lớp | Làm gì | Khôi phục thế nào |
|---|---|---|
| **Lưu lâu dài** | App tự xin `navigator.storage.persist()` để iOS không dọn dữ liệu | — |
| **Đồng bộ Google** | Mỗi thay đổi được đẩy lên một tệp JSON trong Drive của bạn, kèm một tab Sheet để xem bằng mắt | Cài đặt → **Khôi phục từ Google** |
| **Tệp sao lưu** | Xuất `.json` (khôi phục được) hoặc `.csv` (mở bằng Excel / Numbers) | Cài đặt → **Khôi phục từ tệp sao lưu** |

Đồng bộ Google cũng **xoá bỏ rắc rối Safari vs Màn hình chính**: hai kho tách rời nhưng cùng
đồng bộ về một nơi, nên mở ở đâu cũng thấy đủ.

Tab **GiaoDich** trong Sheet không chỉ để xem: **xoá cả một hàng ở đó là xoá hẳn giao dịch**
ở lần đồng bộ sau. Mất quá nhiều dòng cùng lúc (trên 3 dòng và trên 20% tổng số), hoặc
**xoá sạch cả bảng**, thì app không tự xoá — nó hoãn việc đẩy lên để khỏi ghi đè thao tác
của bạn, rồi hỏi lại khi bạn bấm **↻**. Sửa ô thì không có tác dụng, vì tab này bị ghi đè
mỗi lần đồng bộ.

Muốn **xoá sạch làm lại từ đầu**, dùng **Cài đặt → Xoá dữ liệu**. Nút đó ghi bia mộ cho
mọi thứ vừa xoá rồi dọn luôn bản sao lưu trên Drive — xoá trắng mà không có bia mộ thì
lần kéo dữ liệu về kế tiếp sẽ nhập nguyên bản sao lưu trở lại, vì không còn gì nói rằng
những bản ghi đó đã bị xoá có chủ đích.

**Làm mới ngay khi cần — và làm mới *rẻ*.** Nút **↻** ở góc phải thanh tiêu đề có mặt ở mọi
màn hình, và vuốt xuống khi đang ở đầu trang cũng làm điều y hệt. Nó chạy **hai nấc**:

1. **Nấc nhẹ, luôn chạy** — chỉ hỏi hộp thư (`pullInbox`), không tải bản sao lưu về. Chi phí
   không đổi dù sổ có 50 hay 50.000 giao dịch.
2. **Nấc đầy đủ, chỉ khi có dấu hiệu** — tệp sao lưu đổi giờ (máy khác vừa ghi), tab
   `GiaoDich` lệch số dòng (ai đó vừa xoá hàng), hoặc đã quá 6 tiếng chưa đối chiếu.

Hai dấu hiệu đó lấy bằng một lệnh O(1) ở phía Google, không đọc ô nào, nên nấc một vẫn
rẻ. Trước đây **mọi** lần làm mới đều tải cả cuốn sổ về chỉ để hỏi "có biên lai mới không?" —
7 MB ở mốc 20.000 giao dịch. Nay thao tác thường gặp nhất, chụp biên lai xong bấm ↻,
không tải gì ngoài đúng dòng mới.

Khác với đồng bộ nền, nó không im lặng — có lỗi thì báo, có hàng bạn vừa xoá trong Sheet
thì hỏi ngay tại đó. Tiện thể nó cũng hỏi xem có bản app mới không, nên không phải đóng
hẳn app rồi mở lại để cập nhật.

**Tab GiaoDich chỉ chiếu 12 tháng gần nhất** (`MIRROR_MONTHS` trong `Code.gs`). Mỗi lần đẩy
lên là tab bị ghi lại từ đầu, nên nếu chiếu cả lịch sử thì khối lượng ghi tăng mãi theo số
năm bạn dùng. Giao dịch cũ hơn vẫn còn đủ trong app và trong tệp sao lưu; việc chúng vắng
mặt ở tab **không** bị hiểu là bạn đã xoá — cơ chế đối chiếu chỉ xét phần đáng lẽ có trong
cửa sổ đó.

Quy tắc hợp nhất khi hai nơi cùng sửa: bản ghi có `updatedAt` mới hơn thì thắng; khoản đã xoá
để lại “bia mộ” nên **không sống lại**; hạng mục và quy tắc chỉ gộp thêm, không tự xoá.

App nhắc bạn xuất tệp sao lưu nếu đã 30 ngày chưa làm.

## 6. Cấu trúc mã nguồn

```
Manage_money/
├── index.html                 khung app + thanh tab
├── manifest.webmanifest       để cài lên Màn hình chính
├── sw.js                      service worker — chạy offline
├── css/style.css              toàn bộ giao diện, sáng & tối
├── icons/                     icon PWA (sinh bằng tools/make-icons.js)
├── js/
│   ├── app.js                 khởi động, điều hướng, deep link
│   ├── util.js                tiền tệ VN, ngày tháng, bỏ dấu tiếng Việt
│   ├── version.js             ★ số phiên bản — NGUỒN DUY NHẤT, hiện ở Cài đặt
│   ├── swipe.js               vuốt trái một dòng để lộ nút Sửa / Xoá
│   ├── lock.js                ★ khoá app bằng Face ID (WebAuthn) / mã PIN
│   ├── db.js                  lớp bọc IndexedDB
│   ├── store.js               trạng thái + mọi phép thống kê
│   ├── parser.js              ★ bóc tách giao dịch từ text
│   ├── categories.js          ★ hạng mục + từ khoá + luật tự học
│   ├── ocr.js                 xử lý ảnh + Tesseract.js
│   ├── capture.js             luồng ảnh/dán → OCR → popup, dùng chung mọi màn hình
│   ├── sync.js                ★ đồng bộ Google Sheet / Drive, hợp nhất hai chiều
│   ├── pull.js                vuốt xuống ở đầu trang để làm mới
│   ├── charts.js              biểu đồ SVG tự viết (không thư viện)
│   ├── ui.js                  ★ popup chọn hạng mục, form, sheet, toast
│   └── views/                 5 màn hình
├── google-apps-script/
│   ├── Code.gs                ★ script chạy trên tài khoản Google của bạn
│   └── HUONG-DAN.md           cài trong 5 phút
└── tools/
    ├── serve.js               máy chủ tĩnh để chạy thử
    ├── mock-sync.js           máy chủ giả, bắt chước Apps Script để kiểm thử
    ├── make-icons.js          sinh icon PNG (tự ghi file PNG, không thư viện)
    ├── test-parser.js         56 ca kiểm thử bộ bóc tách
    ├── test-ocr.js            kiểm thử OCR thật từ đầu đến cuối
    ├── test-sync.js           kiểm thử vòng đời: phím tắt → sổ → sao lưu → khôi phục
    ├── test-gs.js             chạy thẳng Code.gs trong Node với API Google giả lập
    ├── test-version.js        chốt: số phiên bản phải khớp ở mọi tệp
    ├── test-update.js         app có tự lên bản mới không (dựng lại cache của iPhone)
    ├── test-lock.js           khoá app: mã PIN, phạt nhập sai, Face ID (chip ảo)
    └── smoke.js               chạy app trong Chrome, chụp ảnh, bắt lỗi
```

Toàn bộ là **JavaScript thuần (ES modules)** — không build, không bundler, không `node_modules`.
Sửa file xong tải lại trang là thấy.

---

## 7. Kiểm thử

```powershell
npm test             # chốt phiên bản + 56 ca: số tiền VN, SMS 8 ngân hàng, đoán hạng mục
npm run serve        # cửa sổ 1: máy chủ
node tools/smoke.js  # cửa sổ 2: 56 ca — chạy app thật trong Chrome, chụp ảnh vào .smoke/
node tools/test-ocr.js   # OCR thật: vẽ biên lai giả → đọc → bóc tách → đoán hạng mục
node tools/test-sync.js  # đồng bộ: phím tắt → hộp thư → sổ → Drive → xoá → khôi phục
node tools/test-gs.js    # Apps Script: cửa sổ bảng chiếu, phát hiện xoá hàng (không cần mạng)
node tools/test-version.js  # số phiên bản khớp giữa version.js, sw.js, package.json, Cài đặt
node tools/test-update.js   # phát hành bản mới -> app có tự tải lại và chạy mã mới không
node tools/test-lock.js     # khoá app: mã PIN, chống dò, Face ID bằng bộ xác thực ảo
```

Kết quả hiện tại: `npm test` **56/56**, `smoke.js` **67/67**, `test-sync.js` **115/115**,
`test-gs.js` **9/9**, `test-version.js` **8/8**, `test-update.js` **9/9**,
`test-ocr.js` **5/5** (OCR mất ~1,8 giây cho một biên lai).

`test-sync.js` tự dựng máy chủ giả đúng giao thức của Apps Script rồi diễn lại trọn vòng đời:
phím tắt gửi 3 biên lai → app tự ghi, tự phân loại 2 khoản, để trống 1 khoản chưa rõ →
đẩy sao lưu → xoá một khoản → **xoá hàng trong bảng tính, app xoá theo** → thử hai chốt
an toàn (bảng tính trống, và mất 8/10 dòng) → xoá sạch máy → khôi phục từ “Google” →
đúng như trước, khoản đã xoá không sống lại.

---

## 8. Chi phí và giấy phép

| Thành phần | Nguồn | Giấy phép | Tiền |
|---|---|---|---|
| Toàn bộ mã app | viết riêng cho bạn | của bạn | 0 đ |
| Biểu đồ | SVG tự viết trong `charts.js` | — | 0 đ |
| Icon | sinh bằng `tools/make-icons.js` | — | 0 đ |
| OCR | Tesseract.js | Apache-2.0 | 0 đ |
| Lưu trữ | IndexedDB của trình duyệt | — | 0 đ |
| Hosting | GitHub Pages | — | 0 đ |
| Sao lưu đám mây | Google Apps Script + Drive (tài khoản của bạn) | — | 0 đ |

Tesseract.js là phần **duy nhất** tải từ bên ngoài, và chỉ khi bạn bấm quét ảnh.
Lần đầu cần mạng (~12 MB gồm dữ liệu tiếng Việt), sau đó service worker lưu lại và
dùng được offline. Hai cách nhập còn lại (dán chữ, nhập tay) không cần mạng bao giờ.

Muốn offline 100% ngay từ đầu: tải `tesseract.min.js` về `vendor/tesseract.min.js`,
app sẽ tự ưu tiên bản đó.

---

## 9. Giới hạn cần biết

- **OCR không hoàn hảo.** Ảnh mờ, nền tối hoặc phông chữ lạ có thể đọc sai số.
  Vì vậy popup luôn hiện độ tin cậy và cho sửa trước khi lưu. Cách “Dán nội dung”
  (Live Text của iOS) chính xác hơn hẳn — nên ưu tiên dùng.
- **iOS không cho đọc thông báo đẩy của app ngân hàng.** Chỉ tự động hoá được theo
  **tin nhắn SMS**. Với thông báo đẩy thì phải chụp màn hình.
- **Kho dữ liệu Safari và app Màn hình chính tách rời.** Bật đồng bộ Google là hết vấn đề;
  không bật thì chọn một nơi dùng cố định.
- **Đồng bộ không tức thời.** App kéo hộp thư khi mở và khi bạn quay lại app, không chạy nền
  (iOS không cho web app chạy nền). Biên lai nằm chờ trên Google tới lúc bạn mở app.
  Không muốn chờ thì **vuốt xuống** ở đầu màn hình, hoặc bấm nút **↻** ở góc phải thanh
  tiêu đề — cả hai đều kéo về ngay, bỏ qua bộ hãm 45 giây.
- **Mã bảo vệ là thứ duy nhất chắn cửa.** Ai có cả URL `/exec` lẫn mã đó đều đọc được sổ.
  Đặt mã dài, đừng chia sẻ.
- App không phải tư vấn tài chính; nó chỉ ghi chép và tổng hợp những gì bạn nhập.
