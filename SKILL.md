---
name: datamap-cli
description: Visualize CSV, Excel (.xlsx), JSON/NDJSON, and SQL schemas or query results into self-contained interactive HTML diagrams, SVG ERDs, or live browser previews using zero-dependency Node.js CLI commands.
---

# DataMap CLI — Hướng dẫn cho Cloud & Local AI Agents

DataMap CLI (`node cli.cjs` hoặc `datamap`) chạy thuần trên **Node.js ≥ 18** với **0 thư viện ngoài (`dependencies: {}`)**, phù hợp cho cả **Cloud Agent** (container không GUI) lẫn **Local Agent** (máy người dùng).

## 1. Quy trình chuẩn cho Cloud Agent (Headless -> Single-File HTML)

Khi người dùng gửi file `.sql`, `.csv`, `.xlsx`, `.json` hoặc yêu cầu trực quan hóa cơ sở dữ liệu / kết quả phân tích:

1. **Đọc hiểu cấu trúc & thống kê trước (`inspect --json`)**:
   ```bash
   node cli.cjs inspect schema.sql orders.csv --profile --suggest-links --json
   ```
2. **Kiểm tra lỗi khóa chính/khóa ngoại/NOT NULL (`check --json`)**:
   ```bash
   node cli.cjs check schema.sql orders.csv --auto-link --json
   # Dùng thêm --strict nếu cần exit code 2 khi phát hiện lỗi
   ```
3. **Xuất 1 tệp HTML tương tác độc lập (`render`)**:
   - **Full Interactive App (`--mode app`, mặc định)**: Người dùng tải 1 tệp `.html` mở trên bất kỳ trình duyệt nào vẫn kéo thả bảng, phóng to/thu nhỏ, lọc bảng dữ liệu, đối chiếu cột, chạy thêm SQL trực tiếp.
     ```bash
     node cli.cjs render schema.sql orders.csv users.xlsx --auto-link --theme dark --spacing wide --title "Order DB" --out erd_interactive.html --json
     ```
   - **Báo cáo nhẹ có sơ đồ SVG phân tầng chống đè dây + Hover Highlight + Profiling (`--mode report`)**:
     ```bash
     node cli.cjs render dump.sql --mode report --layout layered --spacing wide --theme dark --out schema_report.html --json
     ```
   - **Nhận SQL/CSV qua `stdin` pipe**:
     ```bash
     cat dump.sql | node cli.cjs render --stdin sql --structure-only --out schema.html
     ```
   - **Kiểm soát kích thước HTML với dữ liệu lớn**: Mặc định `--max-embed-rows 25000` dòng/bảng. Dùng `--no-rows` để chỉ vẽ lược đồ cực nhẹ hoặc `--max-embed-rows all` để nhúng toàn bộ.

## 2. Truy vấn SQL, Đối chiếu lệch & Xuất tài liệu

- **Chạy SQL trực tiếp trên nhiều file CSV/XLSX/JSON/SQL và vẽ HTML hoặc trả JSON**:
  ```bash
  node cli.cjs query orders.csv users.csv \
    --sql "SELECT u.name, COUNT(*) AS orders FROM orders o JOIN users u ON o.user_id = u.id GROUP BY u.name" \
    --format json
  ```
- **Đối chiếu 2 bảng/cột và xuất báo cáo lệch HTML**:
  ```bash
  node cli.cjs compare orders.csv:user_id users.csv:id --ignore-case --norm-num --format html --out diff.html
  # Với tệp nhiều bảng (.sql / .xlsx), dùng cú pháp <file>#<tableName>:<col>
  node cli.cjs compare dump.sql#orders:user_id dump.sql#users:id --format json
  ```
- **Xuất SQL DDL, Mermaid ERD hoặc ảnh vector SVG thuần**:
  ```bash
  node cli.cjs export orders.csv users.csv --auto-link --format postgres --out schema.sql
  node cli.cjs export schema.sql --format mermaid
  node cli.cjs export schema.sql --theme dark --format svg --out erd.svg
  ```

## 3. Quy trình Live Visualization cho Local Agent

Khi làm việc trực tiếp trên máy người dùng:

1. **Mở Live Server nạp sẵn dữ liệu & theo dõi thay đổi file (`--watch`)**:
   ```bash
   node cli.cjs serve schema.sql orders.csv --auto-link --open --watch
   ```
2. **Đẩy bảng/SQL/CSV mới từ tiến trình Agent lên thẳng trình duyệt đang mở (`push`)**:
   ```bash
   node cli.cjs push new_report.sql --mode merge --message "Thêm bảng thống kê Q4"
   cat result.csv | node cli.cjs push --stdin csv --name "top_users" --mode merge
   ```
   *(Server chỉ lắng nghe trên `127.0.0.1` và cập nhật trình duyệt tức thì qua Server-Sent Events `/api/events`).*

## 4. Mã thoát (Exit Codes)
- `0`: Thành công.
- `1`: Lỗi tham số, không tìm thấy tệp hoặc lỗi cú pháp SQL/CSV/JSON.
- `2`: Phát hiện lỗi toàn vẹn khóa (`check --strict`) hoặc phát hiện lệch dữ liệu (`compare --strict`).
