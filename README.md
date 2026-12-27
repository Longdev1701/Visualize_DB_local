# DataMap

Mở **index.html** bằng Chrome hoặc Edge. Giữ các tệp HTML, CSS và JavaScript trong cùng thư mục. Ứng dụng chạy trực tiếp trên máy, không cần cài thư viện hoặc khởi động máy chủ.

Nếu muốn dùng [địa chỉ localhost](http://127.0.0.1:5173/), chạy `node server.cjs` trong thư mục dự án. Nhấn Ctrl+C để dừng. Trình duyệt lưu dữ liệu riêng cho từng địa chỉ. Dùng bản sao JSON để chuyển dữ liệu giữa localhost và tệp HTML mở trực tiếp.

![Sơ đồ ba bảng mẫu của DataMap](docs/datamap.png)

## Thử trong một phút

1. Chọn **Hiện dữ liệu** trên thanh công cụ. Chuyển dòng ở bảng **Đơn hàng** để xem khách hàng và sản phẩm liên quan.
2. Bấm đường nối giữa **Khách hàng** và **Đơn hàng**. Mở **Chỉ ở Khách hàng** để tìm mã khách hàng chưa có đơn. Chọn mã để xem các dòng gốc.
3. Chọn **Ẩn dữ liệu** để quay lại sơ đồ tên cột và kiểu dữ liệu. Kéo tiêu đề bảng để sắp xếp lại.
4. Khi muốn dùng tệp riêng, chọn **Xóa dữ liệu mẫu**. Nút này cũng xóa các dòng đã thêm vào bảng mẫu và liên kết đến các bảng đó.

Để thử **IDX, AK và FED**, bấm biểu tượng **thư mục → Thêm mẫu FED**. DataMap thêm ba bảng CRM, bán hàng và hỗ trợ. Bấm đường nối màu xanh ngọc rồi chọn **Đối chiếu cả nhóm FED**. Mã `KH01` có đủ ba nguồn. Mã `KH04` chỉ có trong bán hàng và hỗ trợ.

![Ba bảng mẫu với mã chung, khóa thay thế và chỉ mục ghép](docs/fed.png)

## Nhập SQL

1. Bấm **Nhập SQL**. Dán lệnh, chọn **Mở tệp .sql** hoặc dùng **Chèn mẫu**. Bạn cũng có thể thả tệp [.sql mẫu](docs/ban-hang.sql) vào sơ đồ. Khi mở nhiều tệp, DataMap ghép chúng theo thứ tự đã chọn.
2. Xem tên bảng, kiểu cột, khóa, số dòng và cảnh báo ở **Xem trước**. Bấm **Xem 3 dòng đầu** để kiểm tra dữ liệu. **Tới vị trí lỗi** chọn dòng cần sửa. Bật **Ngắt dòng** để đọc lệnh dài.
3. Bật **Hiện dữ liệu trên sơ đồ** nếu muốn xem từng bản ghi. Bấm **Thêm vào sơ đồ** hoặc nhấn **Ctrl + Enter**. Nhấn **F** để xem tất cả các bảng. Nút **Hủy** giữ bản nháp đến khi tải lại trang.

![Nhập lệnh SQL và xem trước các bảng](docs/nhap-sql.png)

### Xem chỉ mục và thuộc tính từ file SQL

Chọn **Chèn mẫu** để thử một chỉ mục ghép. Để xem thêm các loại chỉ mục, mở [thuoc-tinh.sql](docs/thuoc-tinh.sql) trong cửa sổ **Nhập SQL** trống.

1. Bấm **3 IDX** bên cạnh **Xem trước** để xem chỉ mục của cả hai bảng. Gõ `orders desc` hoặc `don moi nhat` để lọc theo bảng, cột, tên chỉ mục và chú thích. Bấm **Tất cả** để trở về danh sách cột và khóa.
2. Bật **Chỉ nhập cấu trúc** nếu chỉ cần sơ đồ. Tùy chọn này đọc khai báo bảng, cột, khóa, chỉ mục và chú thích. Nó bỏ qua dữ liệu `INSERT`, các khối PostgreSQL `COPY … FROM stdin` kết thúc bằng dòng `\.`, truy vấn, view và bảng tạo từ truy vấn. Hãy kiểm tra danh sách lệnh đã bỏ qua ở phần **Lưu ý**.
3. Chọn **Thêm vào sơ đồ**. Mở **Thuộc tính SQL** dưới các cột của bảng `public.orders`. Chỉ mục `idx_orders_customer_date` có hai cột theo thứ tự `customer_id ASC, created_at DESC` và có thêm `INCLUDE (amount)`.
4. Bấm **2 IDX** trên tiêu đề bảng hoặc **Chi tiết**. Tab **Cấu trúc** cho phép tìm theo tên cột, khóa, chỉ mục hoặc nội dung khai báo. Ô tìm bên trái sơ đồ cũng tìm được bảng theo tên chỉ mục, ví dụ `ux_open`.
5. Tab **SQL gốc** lưu các lệnh khai báo khi nhập, bao gồm những lần bổ sung bằng `ALTER TABLE` và `CREATE INDEX`. Dùng **Sao chép SQL** để lấy các khai báo của bảng. Dữ liệu `INSERT` được lưu riêng. Nếu chỉnh sửa trên sơ đồ, xem các thuộc tính hiện tại ở **Cấu trúc**.

![Lọc chỉ mục trong file SQL trước khi nhập](docs/chi-muc-sql.png)

![Kiểu cột, giá trị mặc định, khóa và chỉ mục trên sơ đồ](docs/thuoc-tinh-sql.png)

| Thuộc tính | Thông tin hiển thị |
| --- | --- |
| Cột | Tên, kiểu và kích thước, `NOT NULL` hoặc `NULL` khi khai báo, `DEFAULT`, `COLLATE`, tự tăng, công thức cột, `ON UPDATE` và chú thích. |
| Khóa và ràng buộc | Tên PK, UQ, FK, `CHECK`, tổ hợp cột, bảng và cột tham chiếu, hành động `ON DELETE` và `ON UPDATE`. |
| Chỉ mục | Tên, cột theo thứ tự, `ASC` / `DESC`, `UNIQUE INDEX`, `USING`, `INCLUDE`, `WHERE`, tiền tố và biểu thức. Nhiều IDX trên cùng bộ cột vẫn có tên và thứ tự sắp xếp riêng. |
| Bảng | Chú thích và các tùy chọn như `ENGINE`, `CHARSET`, `COLLATE` và `AUTO_INCREMENT`. |

Số **IDX** đếm chỉ mục khai báo tường minh, gồm cả `UNIQUE KEY` và `UNIQUE INDEX`. PK, FK và ràng buộc `UNIQUE` có nhãn riêng. **Quản lý chỉ mục** đếm các bộ cột dùng để tra cứu cục bộ, nên số này có thể khác số IDX trong SQL.

DataMap hiển thị `CHECK`, công thức cột, quy tắc cập nhật và xóa để đối chiếu. Các chỉ mục có biểu thức, điều kiện, tiền tố, `FULLTEXT` hoặc `SPATIAL` được gắn **Chỉ hiển thị**. DataMap không thực thi các quy tắc này hoặc dùng những chỉ mục đó để kiểm tra trùng trên toàn bộ dữ liệu.

Nếu tệp chỉ chứa `INSERT`, hãy bổ sung khai báo cấu trúc để xem khóa và chỉ mục. Bản sao cũ vẫn mở được. Những khai báo chưa từng được lưu trong bản sao cần đọc lại từ tệp SQL ban đầu.

![Tìm trong cấu trúc, xem SQL gốc và quản lý chỉ mục](docs/chi-tiet-sql.png)

### Thử trên dữ liệu đang có

Sau khi nhập [ban-hang.sql](docs/ban-hang.sql), mở **Nhập SQL** lần nữa và dán hai lệnh dưới đây. Lệnh đầu thêm một hóa đơn. Lệnh sau tạo bảng tổng tiền mới từ những dòng đã cập nhật.

```sql
INSERT INTO hoa_don (id, thanh_vien_id, ngay_lap, thanh_tien, ghi_chu)
VALUES (104, 3, '2026-12-12', 250000, 'Nhận tại cửa hàng');

SELECT tv.ho_ten, SUM(hd.thanh_tien) AS tong_chi
FROM thanh_vien tv
JOIN hoa_don hd ON tv.id = hd.thanh_vien_id
GROUP BY tv.id, tv.ho_ten
ORDER BY tong_chi DESC;
```

Với bảng CSV, chọn tên bảng ở cuối khung nhập rồi bấm **+ SELECT** để chèn truy vấn. Dùng dấu ngoặc kép cho tên có khoảng trắng như `"Khách hàng"`. Các bảng tạo từ truy vấn giữ kết quả tại thời điểm nhập. Hãy chạy lại truy vấn khi muốn cập nhật kết quả.

![Hai bảng liên kết và bảng tổng hợp từ tệp SQL mẫu](docs/so-do-sql.png)

### Cú pháp và giới hạn

DataMap đọc một tập con SQL ngay trên trình duyệt. Các lệnh chỉ tác động đến sơ đồ cục bộ sau khi bạn xác nhận. Dùng dấu chấm phẩy để tách các lệnh. Có thể dùng `GO` trên một dòng riêng.

| Lệnh | Cách DataMap xử lý |
| --- | --- |
| `CREATE TABLE` | Hiển thị kiểu SQL gốc, `PRIMARY KEY`, `UNIQUE`, `FOREIGN KEY`, `REFERENCES` và khóa ghép. Tên trùng sẽ được báo lỗi. `IF NOT EXISTS` giữ bảng cũ. |
| `CREATE INDEX` | Đọc tên và thứ tự cột của chỉ mục đơn hoặc ghép. Hỗ trợ `IF NOT EXISTS`, `CREATE UNIQUE INDEX`, `KEY` và `INDEX` trong khai báo bảng. |
| `ALTER TABLE` | Đọc `ADD` cột, khóa và chỉ mục, `MODIFY` cột, `AUTO_INCREMENT`, `ALTER COLUMN` với giá trị mặc định, thuộc tính bắt buộc hoặc tự tăng. Khi nhập bảng đích sau bằng SQL, bản xem trước sẽ đề xuất nối khóa đang chờ. |
| `COMMENT ON` | Gắn chú thích cho bảng, cột, view, chỉ mục và ràng buộc đã có. |
| `INSERT INTO` | Hỗ trợ danh sách cột tùy thứ tự, nhiều dòng `VALUES` và `INSERT … SELECT`. Nếu thiếu bảng đích, phần xem trước đề xuất tạo bảng từ dữ liệu. Hỗ trợ giá trị mặc định đơn giản và mã tự tăng `SERIAL`, `AUTO_INCREMENT`, `AUTOINCREMENT`, `IDENTITY`. |
| `SELECT` | Đọc các bảng đã có và bảng tạo trong cùng đoạn SQL. Hỗ trợ chọn cột, bí danh, `DISTINCT`, `WHERE`, `INNER JOIN` và `LEFT JOIN` theo cột bằng nhau, `GROUP BY`, `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`, `ORDER BY` theo cột kết quả, `LIMIT` và `OFFSET`. Dùng `CREATE TABLE ten AS SELECT …` hoặc `CREATE VIEW ten AS SELECT …` để đặt tên. |

- Giá trị `NULL` và chuỗi rỗng đều hiển thị là ô trống. Khóa trùng, thiếu cột bắt buộc hoặc giá trị FK chưa khớp sẽ tạo cảnh báo. Bạn có thể giữ các dòng này để đối chiếu.
- **Thêm dòng** điền sẵn mã tự tăng và giá trị mặc định đã đọc từ SQL. Các hàm thời gian như `NOW()`, `GETDATE()` và `CURRENT_TIMESTAMP` lấy giờ trên máy khi tạo bản xem trước.
- Mỗi cột có tối đa một đích FK. Rê chuột lên nhãn khóa để xem các cột trong nhóm. **UQ\*** áp dụng cho tổ hợp cột.
- `JOIN` dừng khi kết quả trung gian vượt 100.000 dòng. Truy vấn lồng nhau, thủ tục, hàm tùy chỉnh và các lệnh sửa hoặc xóa dòng như `UPDATE`, `DELETE` chưa được hỗ trợ. `DROP TABLE IF EXISTS` được bỏ qua kèm thông báo. Không có lệnh nào được gửi tới máy chủ cơ sở dữ liệu.

## Làm việc với CSV

- Kéo nhiều tệp vào sơ đồ hoặc bấm **Nhập CSV**. Mỗi tệp tạo một bảng. Tệp trùng tên sẽ có thêm số thứ tự.
- Dòng đầu là tên các cột. Để tạo bảng trống, nhập CSV chỉ có dòng tiêu đề hoặc bấm **+** cạnh **Bảng dữ liệu**.
- Ứng dụng nhận CSV, TSV và TXT dùng dấu phẩy, chấm phẩy, tab hoặc dấu gạch đứng. Nên dùng UTF-8. UTF-16 có dấu BOM cũng được hỗ trợ.
- Tên cột trống được đặt tự động, tên trùng được thêm hậu tố. Kiểu dữ liệu được suy đoán từ tối đa 500 dòng đầu. Giá trị gốc vẫn là chuỗi, kể cả mã có số 0 ở đầu.
- Chọn **Xem dữ liệu** để tìm kiếm, sắp xếp bằng tiêu đề cột và chuyển trang. Bấm số dòng để xem dòng đó trên sơ đồ.
- Trên sơ đồ, bảng tự giãn theo tên cột và dữ liệu của dòng đang xem. Tên, kiểu dữ liệu, số tự tăng và giá trị mặc định vẫn hiện khi xem dữ liệu. Chuỗi dài tự xuống dòng. Trên mặt phẳng đủ rộng, bảng nhiều trường chia thành hai cột, đọc từ trên xuống bên trái rồi tới bên phải.
- **Xem dữ liệu** giữ các dòng trong cùng một ô. Nếu có nhiều cột, cuộn ngang trong bảng. Khi dùng **Thêm dòng**, nhấn Enter để xuống dòng trong ô và bấm **Thêm dòng** để lưu.
- Để thử, nhập [giao-hang.csv](docs/giao-hang.csv), bật **Hiện dữ liệu** và chuyển từ dòng 1 sang dòng 2. Có thể nối `ma_kh` với cột cùng tên trong bảng mẫu **Khách hàng**.
- Trong cửa sổ dữ liệu, dùng **Thêm dòng** hoặc **Thêm CSV**. Tệp thêm cần cùng số cột và tên cột, thứ tự có thể khác.
- Bấm **…** trên bảng để đổi tên, màu, kiểu dữ liệu, thêm cột hoặc xóa bảng. Mọi thay đổi chỉ ảnh hưởng bản sao trong DataMap.

![Bảng giao hàng tự giãn để hiện mã tra cứu và ghi chú nhiều dòng](docs/du-lieu-dai.png)

## Chọn loại khóa

Bấm **Khóa** trên tiêu đề bảng hoặc trong cửa sổ **Xem dữ liệu**. Bạn cũng có thể đặt khóa trong lúc tạo bảng trống. Bấm lại một nút để bỏ chọn, rồi chọn **Lưu thay đổi**.

| Nút | Ý nghĩa | Cách kiểm tra |
| --- | --- | --- |
| **PK** | Khóa chính | Chọn nhiều cột để tạo một khóa chính ghép. Mỗi bộ giá trị phải khác nhau và đủ các thành phần. |
| **FK** | Khóa ngoại | Chọn bảng và cột đích. Ứng dụng tự nối hai cột và báo các giá trị không tìm thấy bên bảng đích. Dấu **FK?** cho biết chưa chọn đích. |
| **UQ** | Duy nhất (Unique) | Báo trùng giá trị. Bỏ qua dòng thiếu thành phần trong khóa. |
| **IDX** | Chỉ mục (Index) | Tra cứu một hoặc nhiều cột. Cho phép trùng hoặc để trống. |
| **AK** | Khóa thay thế (Alternate Key) | Một định danh khác khóa chính, ví dụ email. Kiểm tra trống, trùng và trường hợp dùng lại cùng bộ cột PK. |
| **FED** | Khóa liên nguồn (Federated Key) | Dùng mã chung, ghép nguồn với ID hoặc chỉ gắn nhãn. |
| **CK** | Khóa ứng viên (Candidate Key) | Đánh dấu một phương án có thể làm PK. Kiểm tra trống và trùng. |
| **NK** | Khóa tự nhiên (Natural Key) | Mã nghiệp vụ có sẵn. Kiểm tra trống và trùng. |
| **SK** | Khóa đại diện (Surrogate Key) | Mã nhân tạo có sẵn. Kiểm tra trống và trùng. Việc chọn nhãn này giữ nguyên dữ liệu, không tự sinh ID. |

Ví dụ, trong bảng chi tiết đơn hàng, chọn **PK** cho cả `ma_don` và `ma_sp`. Sau đó bật **FK** cho từng cột và trỏ tới các bảng Đơn hàng và Sản phẩm tương ứng. Mỗi FK tham chiếu một cột ở bảng khác.

Số trên nút **Khóa** cho biết có cảnh báo. Bấm vào nút để đọc chi tiết. Bạn vẫn có thể lưu sơ đồ và giữ nguyên các dòng CSV để tiếp tục đối chiếu. Bỏ FK sẽ gỡ đường nối được tạo tự động cho khóa đó. Các liên kết vẽ thủ công vẫn được giữ lại.

![Chọn vai trò của từng cột và thiết lập FED](docs/khoa.png)

### Chỉ mục và khóa ghép

1. Bấm **Chỉ mục** dưới bảng, hoặc **Khóa → Chỉ mục và khóa ghép**.
2. Chọn loại, bấm các tên cột theo thứ tự mong muốn rồi bấm **Thêm** hoặc **Đặt PK**. Các số trên nút cho biết thứ tự. Với IDX có thể đặt tên riêng. Bấm **Lưu thay đổi**.
3. Để tạo **FK ghép**, trước tiên bật FK cho từng cột và chọn các cột đích trong cùng một bảng. Vào tab **Chỉ mục và khóa ghép**, chọn **FK**, rồi chọn các cột vừa đặt FK. Bấm đường nối để đối chiếu cả bộ giá trị. Có thể chuyển về so riêng từng cặp cột.

Những cột cùng thuộc khóa ghép có dấu sao như **IDX\***, **AK\***. Rê chuột lên nhãn để xem chi tiết. PK, FK, UQ, AK, CK, NK, SK và FED có cấu hình tra cứu đều được lập chỉ mục tự động. Các vai trò trên cùng một bộ cột và thứ tự có thể dùng chung chỉ mục. Cột vừa là **PK** vừa là **SK** chỉ được đếm một lần. Một cột chỉ có thể chọn một trong hai vai trò NK hoặc SK.

![Tạo chỉ mục ghép theo thứ tự chọn cột](docs/chi-muc.png)

### Xem cách SQL sử dụng chỉ mục

Trên dữ liệu mẫu ban đầu, dán truy vấn sau vào **Nhập SQL**.

```sql
SELECT ho_ten, thanh_pho
FROM "Khách hàng"
WHERE thanh_pho = 'Hà Nội';
```

Mở **Cách truy vấn dữ liệu**. Nếu cột chưa có chỉ mục, bấm **Đề xuất IDX** để chèn `CREATE INDEX` vào đầu bản nháp. Xem lại tên chỉ mục, số dòng ứng viên và bảng kết quả trước khi bấm **Thêm vào sơ đồ**. Bạn cũng có thể nhập trực tiếp hai câu lệnh sau trên bảng mẫu chưa chỉnh sửa.

```sql
CREATE INDEX IF NOT EXISTS idx_thanh_pho_ngay
ON "Khách hàng" (thanh_pho, ngay_dang_ky);

SELECT ma_kh, ho_ten FROM "Khách hàng"
WHERE thanh_pho = 'Hà Nội' AND ngay_dang_ky = '2025-03-10';
```

DataMap lập bảng tra trong bộ nhớ trình duyệt khi cần, rồi dùng lại cho truy vấn tương thích. Lần đầu cần đọc dữ liệu để lập chỉ mục. Thêm dữ liệu sẽ làm mới bảng tra ở lần dùng tiếp theo. Tệp JSON giữ cấu hình và thứ tự cột. Bảng tra được tạo lại khi mở sơ đồ.

- Khi lọc bảng đầu tiên bằng `=`, `==` hoặc `IN`, bộ xử lý ưu tiên chỉ mục phù hợp. Với `(thanh_pho, ngay_dang_ky)`, có thể lọc theo cả hai hoặc chỉ theo `thanh_pho`. Lọc riêng theo `ngay_dang_ky` cần một chỉ mục khác để tra trực tiếp.
- Khi `JOIN` bằng nhau, DataMap tra các cột tương ứng bên phải. Khi thiếu chỉ mục phù hợp, ứng dụng lập bảng tra tạm. Các bộ lọc phạm vi, `LIKE` hoặc nhánh `OR` thiếu chỉ mục có thể cần đọc cả bảng.
- Các tối ưu này áp dụng cho dữ liệu đang mở trong DataMap. Ứng dụng không kết nối hay thay đổi chỉ mục trên máy chủ cơ sở dữ liệu.

### Ba cách dùng FED

Trong **Cột và khóa**, bật **FED** cho cột ID rồi chọn cách sử dụng.

- **Ghép nguồn + ID** — Chọn cột nguồn trong cùng bảng. Trong mẫu **Bán hàng**, `Web + 01` và `POS + 01` là hai định danh khác nhau. DataMap cảnh báo khi cặp này bị lặp hoặc thiếu giá trị.
- **Mã chung nhiều bảng** — Nhập cùng một tên nhóm ở các bảng, kể cả khi tên cột khác nhau. Mỗi bảng chọn một cột mã chung cho mỗi nhóm. Tên nhóm bỏ qua hoa thường. Giá trị mã vẫn phân biệt hoa thường và giữ số 0 ở đầu. Mỗi mã có thể xuất hiện nhiều lần trong cùng một nguồn.
- **Chỉ gắn nhãn** — Hiển thị vai trò FED trên sơ đồ. Không tạo liên kết hoặc kiểm tra duy nhất.

Chọn đường nối rồi bấm **Đối chiếu cả nhóm FED**. Các ô đếm số dòng ở mỗi nguồn, màu cam đánh dấu nguồn thiếu mã. Dùng **Đủ các nguồn** hoặc **Thiếu nguồn** để lọc, rồi bấm mã để xem từng dòng gốc.

![Số dòng khớp của từng mã khách hàng ở ba nguồn](docs/doi-chieu-fed.png)

## Nối và đối chiếu

Kéo một cột sang cột ở bảng khác, bấm lần lượt hai cột hoặc dùng **+** cạnh **Liên kết**. Liên kết dùng để tra cứu giữa hai bảng, vẫn giữ riêng từng bảng và từng dòng gốc.

Bấm đường nối để xem các giá trị chung, các giá trị chỉ có ở từng bảng và số lần xuất hiện. So sánh phân biệt hoa thường, bỏ khoảng trắng hai đầu và bỏ qua ô trống. Mã `001` khác `1`. Để bỏ liên kết, bấm **Xóa liên kết** trong cửa sổ này.

Khi **Hiện dữ liệu** đang bật, đổi dòng sẽ giữ bản ghi đang khớp hoặc tìm bản ghi khớp đầu tiên trong bảng liên quan. Nét đứt báo hai giá trị đang hiện chưa khớp. Để xem đủ các dòng trùng mã, bấm vào đường nối, rồi bấm mã cần tra.

## Điều hướng và sao lưu

- Kéo nền để di chuyển, lăn chuột trên nền để thu phóng. Khi bảng cao hơn vùng nhìn, lăn chuột trên bảng để đọc tiếp. **Thu gọn** giới hạn chiều cao và cho cuộn danh sách cột trong bảng. Bấm mũi tên trên mép bảng để tới cột đang khuất. **Đầy đủ** mở lại tất cả trường.
- Trên màn hình rộng, nút bên trái logo ẩn hoặc hiện danh sách bảng để có thêm không gian làm việc.
- Tìm theo tên bảng hoặc cột ở thanh bên rồi bấm kết quả để đi tới bảng. Nút **Sắp xếp** đặt lại vị trí các bảng. Phím **F** chỉ điều chỉnh khung nhìn.
- Phím **V** chọn và di chuyển, **H** kéo mặt phẳng, **C** nối cột, **Esc** hủy.
- Dữ liệu được lưu trong trình duyệt, gắn với đường dẫn mở ứng dụng. Chờ dòng **Đã lưu cục bộ** trước khi đóng. Trình duyệt có thể giới hạn bộ nhớ hoặc xóa dữ liệu khi kết thúc phiên riêng tư.
- Dùng biểu tượng **thư mục** để tải bản sao JSON trước khi di chuyển thư mục, đổi trình duyệt hoặc xóa bộ nhớ. Tệp chứa cả dữ liệu, màu, vị trí và liên kết. Mở bản sao sẽ thêm bảng vào sơ đồ đang có. Giữ lại CSV gốc.

## Kiểm thử mã nguồn

Nếu đã cài Node.js, chạy `node --test tests/data.test.cjs tests/keys.test.cjs tests/sql.test.cjs tests/indexes.test.cjs tests/schema.test.cjs` trong thư mục này để kiểm tra CSV, SQL, đối chiếu, cấu hình khóa, thuộc tính SQL, chỉ mục và xác thực bản sao. Việc mở web hằng ngày không cần Node.js.

#   V i s u a l i z e _ D B _ l o c a l  
 