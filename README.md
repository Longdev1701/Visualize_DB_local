# DataMap — Local & CLI Database / Data Visualizer

**DataMap** là công cụ trực quan hóa dữ liệu và lược đồ cơ sở dữ liệu (**ERD**) chạy **100% cục bộ** trên trình duyệt và dòng lệnh (**CLI**), hoàn toàn **không có thư viện phụ thuộc ngoài (`dependencies: {}`)**.

Hỗ trợ trực tiếp **CSV / TSV / TXT**, **Excel nhiều Sheet (`.xlsx`)**, **JSON / NDJSON**, và **SQL** (PostgreSQL, MySQL, SQL Server, SQLite) — đồng thời tích hợp sẵn **CLI + Live Server (SSE)** cho **Cloud AI Agent** và **Local AI Agent** xuất trực quan hóa ra **1 tệp HTML độc lập** hoặc đồng bộ trực tiếp lên trình duyệt.

![Sơ đồ ba bảng mẫu của DataMap](docs/datamap.png)

---

## Mục lục

- [Điểm nổi bật](#điểm-nổi-bật)
- [Khởi chạy nhanh](#khởi-chạy-nhanh)
- [DataMap CLI & Tích hợp AI Agent (Cloud / Local)](#datamap-cli--tích-hợp-ai-agent-cloud--local)
- [Tính năng giao diện Web](#tính-năng-giao-diện-web)
- [Nhập & truy vấn SQL](#nhập--truy-vấn-sql)
- [Hệ thống Khóa, Chỉ mục & FED](#hệ-thống-khóa-chỉ-mục--fed)
- [Xuất dữ liệu, Báo cáo & Phím tắt](#xuất-dữ-liệu-báo-cáo--phím-tắt)
- [Cấu trúc dự án](#cấu-trúc-dự-án)
- [Kiểm thử mã nguồn](#kiểm-thử-mã-nguồn)

---

## Điểm nổi bật

- **0 thư viện phụ thuộc ngoài**: Thuần HTML / CSS / Vanilla JS và Node.js built-ins (Node ≥ 18). Không cần build step, không cần `npm install`, không gửi dữ liệu ra máy chủ ngoài.
- **Đa định dạng đầu vào**: Đọc CSV/TSV/TXT (kèm **CSV Import Wizard**), Excel **`.xlsx`** nhiều Sheet (giải nén ZIP thuần bằng `DecompressionStream` / `node:zlib`), **JSON / NDJSON**, và **SQL DDL/DML/SELECT**.
- **Tối ưu tệp lớn (100.000+ dòng)**: Đọc phân luồng 1,5 MB/khối trên **Web Worker** (không đơ giao diện, có thanh tiến độ & nút Hủy), lưu trữ phân mảnh 10.000 dòng/khối trong **IndexedDB**, tự chuyển sang **Semantic Zoom** khi sơ đồ thu nhỏ.
- **Đóng gói 1 tệp HTML độc lập cho AI Agent**: CLI cho phép Cloud Agent (sandbox headless) hoặc Local Agent xuất toàn bộ ứng dụng tương tác DataMap hoặc báo cáo SVG gọn nhẹ thành **1 file `.html` duy nhất** gửi cho người dùng mở xem ở mọi nơi.
- **Live Server cho Local Agent**: Theo dõi thay đổi tệp (`--watch`) và đẩy bảng/SQL mới realtime lên trình duyệt đang mở qua Server-Sent Events (`/api/events` trên `127.0.0.1`).

---

## Khởi chạy nhanh

### 1. Mở trực tiếp trên trình duyệt (không cần server)
Mở [index.html](index.html) bằng Chrome hoặc Edge (giữ các tệp `.html`, `.css`, `.js` trong cùng thư mục).

### 2. Chạy máy chủ cục bộ (`localhost`)
```bash
node server.cjs
# Mở http://127.0.0.1:5173/
```

### 3. Cài đặt lệnh CLI `datamap` toàn máy (tùy chọn)
```bash
npm link
# Kiểm tra
datamap --help
```
*(Nếu không `npm link`, bạn có thể gọi trực tiếp `node cli.cjs <lệnh> ...`).*

---

## DataMap CLI & Tích hợp AI Agent (Cloud / Local)

Chi tiết hướng dẫn dành cho AI Agent (Antigravity, Claude Code, Codex, Cursor…) nằm tại [SKILL.md](SKILL.md).

### Danh sách 8 lệnh CLI

| Lệnh | Chức năng |
|---|---|
| `datamap render [files...]` | Xuất sơ đồ tương tác thành **1 tệp HTML** (`--mode app` mặc định hoặc `--mode report`) |
| `datamap inspect [files...]` | Đọc cấu trúc bảng, kiểu cột, thống kê (`--profile`) & gợi ý quan hệ (`--suggest-links`) |
| `datamap check [files...]` | Kiểm tra lỗi PK, UNIQUE, NOT NULL, FK, FED (trả exit code `2` nếu bật `--strict`) |
| `datamap query [files...]` | Chạy SQL cục bộ trên tập CSV/XLSX/JSON/SQL (`--format table\|json\|csv\|html`) |
| `datamap compare <A:col> <B:col>` | Đối chiếu lệch dữ liệu giữa 2 cột (`--ignore-case`, `--norm-num`, xuất `text\|json\|csv\|html`) |
| `datamap export [files...]` | Xuất sang `postgres`, `mysql`, `mssql`, `mermaid`, `svg`, hoặc `json` (`DataMap/1`) |
| `datamap serve [files...]` | Khởi chạy Live Server cục bộ nạp sẵn dữ liệu (`--open`, `--watch`, `--port 5173`) |
| `datamap push [files...]` | Đẩy dữ liệu/SQL mới từ terminal hoặc Local Agent lên trình duyệt đang chạy `serve` |

### Ví dụ quy trình cho Cloud Agent (Headless Sandbox → 1 tệp HTML)
```bash
# 1. Agent đọc schema, thống kê cột và gợi ý liên kết dưới dạng JSON
node cli.cjs inspect schema.sql orders.csv users.xlsx --profile --suggest-links --json

# 2. Kiểm tra lỗi toàn vẹn khóa trước khi xuất (exit code 2 khi có lỗi với --strict)
node cli.cjs check schema.sql orders.csv --auto-link --strict --json

# 3. Xuất Full Interactive Web App HTML (1 tệp duy nhất, tự phân tầng chống đè dây, giao diện tối)
node cli.cjs render schema.sql orders.csv users.xlsx --auto-link --layout layered --spacing wide --theme dark --title "Shop DB" --out erd.html --json

# 4. Hoặc xuất Báo cáo nhẹ có SVG pan/zoom + Profiling + Cảnh báo khóa từ stdin pipe
cat dump.sql | node cli.cjs render --stdin sql --mode report --structure-only --out report.html
```

### Ví dụ truy vấn SQL, đối chiếu & xuất tài liệu
```bash
# Chạy SQL trực tiếp trên nhiều tệp CSV rời rạc
node cli.cjs query orders.csv users.csv \
  --sql "SELECT u.name, SUM(o.total) AS rev FROM orders o JOIN users u ON o.user_id = u.id GROUP BY u.name ORDER BY rev DESC" \
  --format table

# Đối chiếu 2 cột lệch dữ liệu (hỗ trợ chuẩn hóa số & bỏ qua hoa/thường) ra báo cáo HTML
node cli.cjs compare orders.csv:user_id users.csv:id --ignore-case --norm-num --format html --out diff.html
# Với tệp nhiều bảng (.sql / .xlsx), chỉ định rõ tên bảng bằng dấu '#'
node cli.cjs compare dump.sql#orders:user_id dump.sql#users:id --format json

# Xuất SQL DDL, Mermaid ERD hoặc ảnh vector SVG thuần (không cần trình duyệt)
node cli.cjs export orders.csv users.csv --auto-link --format postgres --out schema.sql
node cli.cjs export schema.sql --format mermaid
node cli.cjs export schema.sql --theme dark --format svg --out erd.svg
```

### Ví dụ quy trình Live cho Local Agent
```bash
# Terminal 1: Mở Live Server nạp sẵn tệp, tự mở trình duyệt & tự cập nhật khi sửa tệp
datamap serve schema.sql orders.csv --auto-link --watch --open

# Terminal 2 (hoặc lệnh do Local Agent gọi): Đẩy thêm bảng mới lên thẳng trình duyệt đang mở
datamap push new_metrics.sql --mode merge --message "Thêm bảng thống kê Q4"
cat top_users.csv | datamap push --stdin csv --name "top_users" --mode merge
```

### Tích hợp trực tiếp với Antigravity
- **Theo dự án (Workspace Skill)**: Repo đã tích hợp sẵn [.agents/skills/datamap-cli/SKILL.md](.agents/skills/datamap-cli/SKILL.md) — mở dự án bằng Antigravity là Agent tự động nhận diện skill `datamap-cli`.
- **Dùng chung mọi dự án trên máy (Global Skill)**: Chạy `npm link` một lần và copy tệp `SKILL.md` vào `~/.agents/skills/datamap-cli/SKILL.md`. Từ đó ở bất kỳ repo nào bạn chỉ cần nhắn *"dùng DataMap vẽ ERD các tệp SQL/CSV này ra HTML"* hoặc *"đối chiếu 2 tệp CSV và xuất báo cáo HTML"*, Antigravity sẽ tự chạy `datamap inspect` → `datamap check` → `datamap render`.

![Báo cáo HTML độc lập 1 tệp xuất từ DataMap CLI chế độ tối kèm sơ đồ SVG và Thống kê cột](docs/cli-report.png)

![Bố cục phân tầng tự động chống đè dây & tách làn cho sơ đồ phức tạp 12 bảng / 16 khóa ngoại](docs/layered-layout.png)

> **Mã thoát (Exit Codes)**: `0` thành công · `1` lỗi cú pháp/tham số/tệp · `2` phát hiện lỗi khóa (`check --strict`) hoặc phát hiện lệch dữ liệu (`compare --strict`).

---

## Tính năng giao diện Web

### 1. Sơ đồ ERD & Trải nghiệm trực quan
- **Sáng / Tối & Cỡ chữ linh hoạt**: Chuyển Dark/Light Mode tức thì, 3 mức cỡ chữ (`Vừa` / `Lớn` / `Rất lớn`).
- **Quản lý nhiều sơ đồ (Multi-Workspace)**: Tạo, đổi tên, chuyển đổi nhiều sơ đồ độc lập trong cùng trình duyệt.
- **Hoàn tác / Làm lại (`Ctrl+Z` / `Ctrl+Y`)** và **chọn nhiều bảng (`Shift+Click`)** để kéo thả theo nhóm.
- **Xem dữ liệu trực tiếp trên thẻ (Live Preview)**: Bật **Hiện dữ liệu** để duyệt từng dòng ngay trên sơ đồ; đổi dòng ở một bảng tự kéo các bảng liên kết theo bản ghi tương ứng. Ô dữ liệu hỗ trợ pill `NULL`/`BOOL`, rút gọn văn bản dài kèm nút mở rộng và sao chép 1 bấm.
- **Tối ưu sơ đồ nhiều bảng/cột**: Tự bật **Chế độ Tổng quan (Semantic Zoom)** khi thu nhỏ dưới `46%`, lọc **Chỉ khóa** hoặc tìm cột ngay trên từng thẻ, ẩn/hiện bảng hoặc lọc theo nhóm màu ở thanh bên, và dán **Ghi chú (Sticky Notes)** bằng phím `N`.
- **Nhãn quan hệ trên đường nối**: Hiển thị trực tiếp lực lượng quan hệ (`1:1`, `1:N`, `N:1`, `N:M`, `FED`), tách làn cho nhiều đường nối song song và tự làm mờ vùng không liên quan (Focus Dimming) khi chọn bảng.

![Chế độ tối (Dark Mode), xem dữ liệu trực tiếp trên thẻ và ghi chú dán trên sơ đồ](docs/dark-mode-notes.png)

![Bảng giao hàng tự giãn để hiện mã tra cứu và ghi chú nhiều dòng](docs/du-lieu-dai.png)

### 2. Nhập CSV / Excel / JSON & Bảng dữ liệu nâng cao (Data Grid)
- **CSV Import Wizard**: Bấm nút tùy chỉnh cạnh **Nhập tệp** để xem trước, chọn dấu phân cách (`,`, `;`, `\t`, `|`), bỏ N dòng tiêu đề thừa, chọn/bỏ cột, đổi bảng mã (`UTF-8`, `UTF-16`, `Windows-1258`) và giới hạn số dòng đọc.
- **Excel `.xlsx` & JSON/NDJSON**: Tự động tách nhiều Sheet trong `.xlsx` (giữ nguyên chuỗi dùng chung, cột thưa, boolean và định dạng ngày Excel), đọc mảng JSON, API wrapper (`{data/rows/items/results: [...]}`) và NDJSON/JSONL.
- **Data Grid tối ưu cho bảng lớn**:
  - Lọc đồng thời theo **từng cột**, tìm kiếm toàn cục bất đồng bộ không khóa UI.
  - **Ghim cột (Pin/Freeze)** bên trái, kéo đổi độ rộng cột, ẩn/hiện cột, phóng to **Toàn màn hình**.
  - **Lọc & tô màu dòng lỗi khóa (`⚠ Dòng lỗi khóa`)**: Khoanh đúng ô bị trùng PK/UNIQUE, trống NOT NULL hoặc mồ côi FK kèm tooltip nguyên nhân.
  - **Khung chi tiết dòng (Side Row Inspector)**: Xem đầy đủ nội dung ô dài, tự format JSON, bấm phím `↑` / `↓` duyệt nhanh từng dòng.
  - **Thống kê cột (Column Profiling)**: Tỷ lệ trống, số giá trị duy nhất, Min/Max và top giá trị phổ biến nhất.
  - **Làm sạch dữ liệu hàng loạt (`⚡ Làm sạch`)**: Cắt khoảng trắng thừa, xóa dòng trống, xóa dòng trùng, điền giá trị vào ô trống, tìm & thay thế, chuẩn hóa chữ HOA/thường/Tiêu đề.

![Bảng dữ liệu nâng cao kèm tô màu dòng lỗi khóa, khung chi tiết dòng và bộ lọc từng cột](docs/data-grid-profiling.png)

Thử nhanh tính năng CSV với tệp mẫu [docs/giao-hang.csv](docs/giao-hang.csv).

---

## Nhập & truy vấn SQL

1. Bấm **Nhập SQL**, dán lệnh, mở tệp `.sql` (hoặc kéo thả trực tiếp [docs/ban-hang.sql](docs/ban-hang.sql) / [docs/thuoc-tinh.sql](docs/thuoc-tinh.sql) lên canvas). Tệp SQL dump lớn (> 1,5 MB) tự chuyển sang chế độ phân tích nền bằng Web Worker.
2. Xem trước cấu trúc bảng, số dòng mới, cảnh báo khóa, kế hoạch dùng chỉ mục và đề xuất `CREATE INDEX` trước khi áp dụng.

![Nhập lệnh SQL và xem trước các bảng](docs/nhap-sql.png)

### Hỗ trợ cú pháp SQL
- **DDL**: `CREATE TABLE`, `CREATE [UNIQUE] INDEX`, `CREATE VIEW`, `ALTER TABLE` (`ADD` / `MODIFY` / `DROP COLUMN` / `RENAME COLUMN` / `RENAME TO` / `ADD CONSTRAINT`), `COMMENT ON`. Hỗ trợ kiểu dữ liệu & cú pháp của PostgreSQL, MySQL, SQL Server và SQLite (`AUTO_INCREMENT`, `IDENTITY`, `SERIAL`, `GENERATED`, `DEFAULT`, `CHECK`, tên ràng buộc, thứ tự cột `ASC`/`DESC`).
- **DML**: `INSERT INTO`, `UPDATE ... SET ... WHERE`, `DELETE FROM ... WHERE`.
- **Truy vấn (`SELECT`)**: `INNER / LEFT / RIGHT / FULL / CROSS JOIN`, `WHERE` (`=`, `!=`, `<`, `>`, `IN`, `BETWEEN`, `LIKE`, `ILIKE`, `IS NULL`, `AND`, `OR`, `NOT`), `GROUP BY`, `HAVING`, `ORDER BY` (kể cả cột không chiếu), `UNION` / `UNION ALL`, `LIMIT` / `OFFSET`, `DISTINCT`, `COALESCE`, phép toán số học (`+ - * /`), hàm tổng hợp (`COUNT`, `SUM`, `AVG`, `MIN`, `MAX`).
- **Tùy chọn nâng cao**: **Chỉ nhập cấu trúc** (bỏ `INSERT`/`COPY` khi đọc dump lớn), **Bỏ qua lệnh chưa hỗ trợ** (`skipUnsupported`), lưu lịch sử truy vấn và nút **Làm mới truy vấn** ngay trên thẻ kết quả `SELECT`.

![Lọc chỉ mục trong file SQL trước khi nhập](docs/chi-muc-sql.png)
![Kiểu cột, giá trị mặc định, khóa và chỉ mục trên sơ đồ](docs/thuoc-tinh-sql.png)
![Tìm trong cấu trúc, xem SQL gốc và quản lý chỉ mục](docs/chi-tiet-sql.png)
![Hai bảng liên kết và bảng tổng hợp từ tệp SQL mẫu](docs/so-do-sql.png)

---

## Hệ thống Khóa, Chỉ mục & FED

DataMap hỗ trợ gắn nhãn, kiểm tra tính đúng đắn trên dữ liệu thật và quản lý khóa ghép theo đúng thứ tự cột:

- **Khóa cốt lõi**: `PK` (Primary Key), `FK` (Foreign Key đơn & ghép), `UQ` (Unique), `IDX` (Index đơn & ghép).
- **Khóa thiết kế & liên nguồn nâng cao**: `AK` (Alternate Key), `CK` (Candidate Key), `NK` (Natural Key), `SK` (Surrogate Key), `FED` (Federated Key — đối chiếu cùng một thực thể xuyên nhiều hệ thống như CRM, Bán hàng, Hỗ trợ).
- **Gợi ý liên kết tự động**: Phân tích tên cột (hỗ trợ cả tên bảng số nhiều như `users.id` ↔ `orders.user_id`), kiểu dữ liệu và độ trùng khớp giá trị thực tế để tự đề xuất và áp dụng liên kết `FK` / `FED`.

![Ba bảng mẫu với mã chung, khóa thay thế và chỉ mục ghép](docs/fed.png)
![Chọn vai trò của từng cột và thiết lập FED](docs/khoa.png)
![Tạo chỉ mục ghép theo thứ tự chọn cột](docs/chi-muc.png)
![Số dòng khớp của từng mã khách hàng ở ba nguồn](docs/doi-chieu-fed.png)

---

## Xuất dữ liệu, Báo cáo & Phím tắt

### Định dạng xuất hỗ trợ
- **Báo cáo HTML độc lập (1 tệp)**: Gửi trực tiếp cho đồng nghiệp mở trên mọi trình duyệt mà không cần cài gì.
- **SQL DDL**: Sinh lệnh `CREATE TABLE`, `PRIMARY KEY`, `UNIQUE`, `CHECK`, `CREATE INDEX`, `ALTER TABLE ... FOREIGN KEY` và `COMMENT` cho **PostgreSQL**, **MySQL / MariaDB** và **SQL Server**.
- **Hình ảnh & Tài liệu**: Ảnh **PNG (HD)**, **Vector SVG**, mã **Mermaid ERD** (`erDiagram`), tệp **CSV (UTF-8 BOM)** mở chuẩn tiếng Việt trong Excel, và tệp dự án sao lưu **`DataMap.json`** (`DataMap/1`).

### Phím tắt trên giao diện Web

| Phím tắt | Tác dụng |
|---|---|
| `V` / `H` / `C` | Chọn & di chuyển / Kéo nền / Nối hai cột |
| `N` | Thêm ghi chú dán (Sticky Note) lên sơ đồ |
| `F` | Căn vừa toàn bộ sơ đồ vào màn hình |
| `+` / `-` / `0` | Phóng to / Thu nhỏ / Về 100% |
| `Shift + Click` | Chọn nhiều bảng để di chuyển hoặc xóa cùng lúc |
| `Ctrl + Z` / `Ctrl + Y` | Hoàn tác / Làm lại (lưu tới 50 bước) |
| `Ctrl + F` | Tìm nhanh bảng, cột, khóa hoặc chỉ mục |
| `Delete` / `Esc` | Xóa bảng đang chọn / Hủy thao tác |

---

## Cấu trúc dự án

```text
DB_Visualize/
├── index.html          # Giao diện ứng dụng Web
├── style.css           # Giao diện Sáng/Tối, responsive & LOD Semantic Zoom
├── app.js              # Canvas ERD, kéo thả, Undo/Redo, Sticky Notes, Preload & Live SSE
├── panels.js           # Data Grid, Profiling, Data Cleaning, CSV Wizard, SQL Editor, Export
├── storage.js          # Multi-Workspace, IndexedDB phân mảnh 10k dòng/khối & Web Worker DataLoader
├── data.js             # Core parser CSV/XLSX/JSON/Project, Compare, Profiling, Suggest, Export DDL/Mermaid
├── indexes.js          # Core chỉ mục, định nghĩa khóa đơn/ghép, FED & kiểm tra độ duy nhất
├── sql.js              # Bộ phân tích & thực thi SQL cục bộ (DDL/DML/SELECT)
├── server.cjs          # Loopback HTTP Server (Static + Live SSE /api/state /api/events /api/push)
├── cli.cjs             # Entrypoint DataMap CLI (8 subcommand, 0 phụ thuộc)
├── cli/
│   ├── loader.cjs      # Bộ nạp đa định dạng & stdin cho Node.js
│   ├── layout.cjs      # Headless Auto-Layout & Vector SVG ERD Generator
│   └── bundler.cjs     # Bộ đóng gói Single-File HTML (--mode app & --mode report)
├── package.json        # Khai báo bin 'datamap' & scripts test (dependencies: {})
├── SKILL.md            # Hướng dẫn tích hợp chuẩn cho Cloud & Local AI Agents
├── .agents/skills/datamap-cli/SKILL.md  # Skill tự động phát hiện cho Antigravity
├── docs/               # Ảnh minh họa và dữ liệu mẫu (.sql, .csv)
└── tests/              # 8 bộ test tự động (90 test case) chạy bằng node --test
```

---

## Kiểm thử mã nguồn

Chạy toàn bộ **90 test case** (0 phụ thuộc, dùng `node:test` tích hợp sẵn trong Node.js ≥ 18):

```bash
npm test
```

Bao gồm:
- `tests/data.test.cjs` — CSV parsing, BOM/UTF-8, so sánh & sao lưu dự án.
- `tests/keys.test.cjs` & `tests/indexes.test.cjs` — Khóa chính/ngoại/ghép, AK/CK/NK/SK/FED & thực thi chỉ mục.
- `tests/sql.test.cjs` & `tests/schema.test.cjs` — Phân tích & thực thi SQL đa hệ quản trị (PostgreSQL, MySQL, SQL Server).
- `tests/features.test.cjs` — `BETWEEN`/`ILIKE`/`UNION`/`UPDATE`/`DELETE`, profiling, gợi ý liên kết, xuất DDL & Mermaid.
- `tests/large.test.cjs` — Streaming CSV 100.000 dòng, `.xlsx` nhiều Sheet, JSON/NDJSON, phát hiện dòng lỗi khóa & làm sạch dữ liệu.
- `tests/cli.test.cjs` — Toàn bộ 8 lệnh CLI, `stdin` pipe, chống XSS khi nhúng HTML, mã thoát `--strict` và Live Server SSE push.
