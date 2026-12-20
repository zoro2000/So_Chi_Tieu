# Nối app với Google Sheet / Drive của bạn

Làm một lần, mất khoảng 5 phút. Sau đó:

- **Phím tắt iOS gửi thẳng biên lai lên Google** ngay khi bạn chụp màn hình —
  không cần bộ nhớ tạm, không phụ thuộc Safari hay app Màn hình chính.
- **App tự kéo về** mỗi lần mở, tự ghi khoản nào đọc rõ, hỏi hạng mục khoản nào chưa rõ.
- **Toàn bộ sổ được sao lưu** thành một tệp JSON trong Drive của bạn. Mất máy, đổi máy,
  lỡ xoá app — cài lại rồi bấm **Khôi phục từ Google** là đủ như cũ.
- Một tab **GiaoDich** trong Sheet để bạn tự xem, lọc, vẽ biểu đồ bằng Google Sheets nếu thích —
  và **xoá cả một hàng ở đó là xoá hẳn giao dịch đó khỏi app**.

Tất cả chạy bằng tài khoản Google của chính bạn. Không API key, không OAuth trong app,
không tốn tiền.

---

## Bước 1 — Tạo Google Sheet

Vào [sheets.new](https://sheets.new), đặt tên bảng là **Sổ Chi Tiêu**.

## Bước 2 — Dán mã nguồn

Menu **Tiện ích mở rộng** (Extensions) → **Apps Script**.
Xoá hết nội dung mẫu, dán toàn bộ nội dung tệp [`Code.gs`](Code.gs) vào.

## Bước 3 — Sinh mã bảo vệ

Bấm **Lưu** (biểu tượng đĩa mềm), rồi chọn hàm **`caiDatLanDau`** ở ô chọn hàm trên
thanh công cụ và bấm **▶**.

Mở **Nhật ký thực thi** (Execution log) — mã bảo vệ dài 40 ký tự hiện ở đó. **Chép lại ngay**,
lát nữa dán vào app.

Mã này nằm trong **Thuộc tính tập lệnh**, không nằm trong mã nguồn. Nên bạn có thể
chia sẻ hay chụp ảnh tệp `Code.gs` mà không lộ gì. Muốn tự đặt mã riêng thì chạy
`datToken('chuoi-cua-ban')` thay vì `caiDatLanDau`.

## Bước 4 — Triển khai

**Triển khai** (Deploy) → **Tài nguyên triển khai mới** (New deployment)

| Mục | Chọn |
|---|---|
| Loại | **Ứng dụng web** (Web app) |
| Thực thi với tư cách | **Tôi** (Me) |
| Ai có quyền truy cập | **Bất kỳ ai** (Anyone) |

→ **Triển khai** → **Cấp quyền truy cập** → chọn tài khoản Google của bạn →
màn hình cảnh báo "Google chưa xác minh ứng dụng này" → **Nâng cao** (Advanced) →
**Đi tới … (không an toàn)** → **Cho phép**.

> Cảnh báo đó là bình thường: đây là script **của chính bạn**, Google chỉ nhắc vì nó
> chưa qua quy trình xét duyệt công khai. Nó chỉ đụng tới đúng bảng tính này và một
> tệp sao lưu trong Drive của bạn.

Chép **URL ứng dụng web**, dạng:

```
https://script.google.com/macros/s/AKfycb..................../exec
```

## Bước 5 — Dán vào app

Mở app → **Cài đặt** → **Đồng bộ Google** → dán URL và mã bảo vệ →
**Kiểm tra kết nối**. Báo "Kết nối tốt" là xong.

## Bước 6 — Phím tắt gửi biên lai lên Google

Phím tắt → `+` → tên **"Ghi chi tiêu"**, 3 hành động:

1. **Lấy ảnh chụp màn hình mới nhất** (Get Latest Screenshots) — số lượng `1`
2. **Trích xuất văn bản từ hình ảnh** (Extract Text from Image)
3. **Nhận nội dung của URL** (Get Contents of URL)
   - URL: dán URL `/exec` ở bước 4
   - Phương thức: **POST**
   - Phần thân yêu cầu: **JSON**, thêm 3 trường:

     | Khoá | Loại | Giá trị |
     |---|---|---|
     | `token` | Văn bản | mã bảo vệ ở bước 3 |
     | `action` | Văn bản | `inbox` |
     | `text` | Văn bản | biến **Văn bản** (kết quả bước 2) |

Gán vào **Chạm vào mặt lưng** (Cài đặt → Trợ năng → Cảm ứng → Chạm vào mặt lưng →
Chạm hai lần), hoặc **Nút tác vụ** trên iPhone 15 Pro trở lên.
Máy nào có bộ kích hoạt **Ảnh chụp màn hình** trong thẻ Tự động hoá thì gắn vào đó,
đặt **Chạy ngay** — khi ấy chụp màn hình xong là tự gửi, không phải làm gì thêm.

**Dùng hằng ngày:**

```
chuyển khoản → chụp màn hình → gõ 2 lần vào lưng máy   (hoặc tự động)
             → lúc nào rảnh mở app → giao dịch đã nằm sẵn trong sổ
```

---

## Kiểm tra nhanh

Trong trình soạn thảo Apps Script, chọn hàm **`kiemTra`** ở ô chọn hàm rồi bấm ▶.
Không báo lỗi, và tab **HopThuDen** xuất hiện một dòng thử → cài đúng.

Trong app, bấm **Đồng bộ ngay** → dòng thử đó biến thành một giao dịch *Ăn uống*.

---

## Những điều nên biết

**Bảo mật.** Ai có **cả** URL lẫn mã bảo vệ đều đọc và ghi được sổ chi tiêu của bạn.
URL dài và khó đoán, mã bảo vệ do bạn đặt — nhưng đừng đăng chúng lên đâu cả,
và đừng dùng mã ngắn. Dữ liệu nằm trong Drive của bạn, Google là nơi lưu, app không
gửi đi đâu khác.

**Phím tắt bắn hai lần cũng không sao.** Script băm nội dung biên lai; gặp đúng một
văn bản y hệt trong vòng 10 phút thì bỏ qua, trả về đúng mã cũ. Hai giao dịch thật
giống hệt nhau tới từng chữ trong 10 phút là chuyện gần như không xảy ra, vì biên lai
nào cũng ghi giờ.

**Không bao giờ mất biên lai chưa xử lý.** `HopThuDen` giữ tối đa 500 dòng, và khi dọn
thì **chỉ xoá dòng đã `xong`**. Nếu bạn lâu ngày không mở app và dồn quá 500 biên lai
chưa đọc, script để nguyên và ghi một dòng nhắc vào Nhật ký.

**Google chặn ghi đè khi sổ teo bất thường.** Nếu bản app gửi lên có dưới một nửa số
giao dịch so với bản đang lưu (và bản đang lưu có từ 20 giao dịch trở lên), script từ
chối ghi. App sẽ **hỏi lại bạn** rồi gửi lại kèm `force` — không phải sửa script bằng tay.
Việc xoá mà chính bạn vừa duyệt thì không bị chặn.

**Hai yêu cầu cùng lúc không làm hỏng bảng.** Mọi thao tác ghi đều qua `LockService`,
nên phím tắt bắn đúng lúc app đang đẩy dữ liệu cũng an toàn.

**Đổi mã nguồn thì phải triển khai lại.** Apps Script giữ nguyên phiên bản cũ ở URL cũ.
Sửa `Code.gs` xong: **Triển khai → Quản lý tài nguyên triển khai → ✏️ → Phiên bản: Mới → Triển khai**.
URL không đổi.

**Hộp thư tự dọn.** Tab `HopThuDen` giữ tối đa 500 dòng, cũ nhất bị xoá dần. Các dòng
đã xử lý được đánh dấu `xong` nên không bao giờ bị ghi trùng.

**Xoá hàng trong tab GiaoDich = xoá giao dịch.** Lần đồng bộ sau, app đối chiếu cột `id`
của tab này với bản sao lưu; hàng nào biến mất thì giao dịch tương ứng bị xoá và được ghi
"bia mộ" nên không sống lại. Có hai chốt an toàn:

- **Chưa từng được ghi** (tab chưa tồn tại) → app **không kết luận gì**. Đây là lần
  đồng bộ đầu tiên, chứ không phải bạn vừa xoá.
- **Xoá quá nhiều cùng lúc** — trên 3 dòng *và* trên 20% tổng số, hoặc **xoá sạch cả
  bảng** → app **không tự xoá**. Nó hoãn cả việc đẩy dữ liệu lên để khỏi ghi đè lên
  thao tác của bạn, rồi hỏi lại khi bạn bấm **↻**. Lỡ tay thì cứ Ctrl+Z trong Google
  Sheet trước khi trả lời.

> Xoá sạch cả tab `GiaoDich` **trước đây không có tác dụng**: app coi tab rỗng là
> "chưa từng ghi", nên nó đẩy sổ lên lại và bảng tự đầy trở lại ngay. Nay tab rỗng mà
> bản sao lưu vẫn còn dữ liệu được hiểu đúng là "người dùng vừa xoá hết" — app hỏi,
> và trong lúc chờ bạn trả lời thì **không đẩy gì lên**, nên bảng vẫn trống.

**Muốn xoá sạch để làm lại từ đầu** thì làm trong app: **Cài đặt → Xoá dữ liệu → Xoá
toàn bộ giao dịch & hạng mục**. Cách đó ghi bia mộ cho mọi thứ vừa xoá rồi dọn luôn
bản sao lưu trên Drive, nên không có gì sống lại. Xoá tay trong bảng tính cũng được,
chỉ là phải trả lời thêm một câu hỏi.

**Sửa ô trong tab GiaoDich thì không có tác dụng.** Mỗi lần đồng bộ, tab này bị ghi đè
toàn bộ từ bản sao lưu. Muốn sửa số tiền, hạng mục hay ghi chú thì sửa trong app.

**Tab GiaoDich chỉ chiếu 12 tháng gần nhất.** Tab này để bạn nhìn bằng mắt và vẽ biểu đồ,
không phải nơi chứa dữ liệu — kho thật là tệp JSON trên Drive và bộ nhớ trong máy. Trước
đây mỗi lần đồng bộ là xoá trắng rồi ghi lại **toàn bộ** lịch sử; sau vài năm, 20.000 giao
dịch thành 200.000 ô phải ghi lại mỗi lần. Nay khối lượng ghi không tăng theo số năm bạn dùng.

> Giao dịch cũ hơn 12 tháng **vẫn còn nguyên** trong app và trong tệp sao lưu, chỉ là không
> hiện ra ở tab này. Và việc chúng vắng mặt **không** bị hiểu là bạn đã xoá: cơ chế đối chiếu
> chỉ xét phần đáng lẽ có trong cửa sổ 12 tháng. Muốn đổi độ dài cửa sổ thì sửa
> `MIRROR_MONTHS` ở đầu `Code.gs`.

**Xung đột giữa hai máy.** Bản ghi nào có `updatedAt` mới hơn thì thắng. Khoản đã xoá
có "bia mộ" nên không sống lại khi đồng bộ. Chỉ hạng mục và quy tắc là gộp thêm,
không bao giờ bị xoá tự động.

**Làm mới nhẹ.** Nút ↻ trong app gọi hành động `pullInbox` — chỉ đọc hộp thư, **không**
tải tệp sao lưu về. Nó kèm hai con số lấy bằng một lệnh, không đọc ô nào: thời điểm tệp
sao lưu đổi, và số dòng của tab `GiaoDich`. App so hai số đó với số nó nhớ từ lần đẩy
trước; **lệch** thì mới chuyển sang đối chiếu đầy đủ (`pull`). Nhờ vậy thao tác thường
gặp nhất — chụp biên lai xong bấm ↻ — không còn phải tải cả cuốn sổ chỉ để biết có một
dòng mới. Nếu quá 6 tiếng chưa đối chiếu lần nào thì vẫn làm một lần cho chắc.

**Giới hạn miễn phí.** Apps Script cho tài khoản Gmail thường: khoảng 20.000 lần gọi/ngày
và 90 phút chạy/ngày. Ghi vài chục giao dịch một ngày thì không bao giờ chạm tới.

**Nếu không muốn dùng Google.** App vẫn chạy bình thường không cần phần này —
chỉ cần nhớ xuất tệp `.json` ở **Cài đặt → Sao lưu vào tệp** mỗi tháng.

---

## Giao thức (nếu bạn muốn tự nối thứ khác vào)

Mọi yêu cầu đều kèm `token`.

| Hành động | Cách gọi | Trả về |
|---|---|---|
| `ping` | GET `?action=ping&token=…` | tình trạng, số mục chờ |
| `pull` | POST `{action:'pull', token}` *(GET cũng còn nhận, để app bản cũ không gãy)* | `{data, inbox[], deleted:{ids,mirrorRows,backupRows}}` |
| `push` | POST `{action:'push', token, data, force}` | `{saved}` hoặc `{ok:false, code:'SHRINK', moi, cu}` |
| `inbox` | POST `{action:'inbox', token, text, src}` | `{id}` |
| `ack` | POST `{action:'ack', token, ids:[…]}` | `{updated}` |

App gửi POST với `Content-Type: text/plain` để tránh preflight CORS
(Apps Script không trả lời OPTIONS). Phím tắt dùng `application/json` cũng được
vì nó không phải trình duyệt.

Muốn thử giao thức mà chưa cài Google: chạy `node tools/mock-sync.js`,
nó dựng một máy chủ giả y hệt ở `http://127.0.0.1:8111/exec`.
