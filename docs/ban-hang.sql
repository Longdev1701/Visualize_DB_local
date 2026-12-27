-- Thử trong DataMap bằng nút Nhập SQL hoặc thả tệp vào sơ đồ.
CREATE TABLE thanh_vien (
  id INT PRIMARY KEY,
  ho_ten VARCHAR(100) NOT NULL,
  email VARCHAR(160) UNIQUE
);

CREATE TABLE hoa_don (
  id INT PRIMARY KEY,
  thanh_vien_id INT NOT NULL,
  ngay_lap DATE,
  thanh_tien DECIMAL(12,2),
  ghi_chu TEXT,
  CONSTRAINT fk_thanh_vien FOREIGN KEY (thanh_vien_id)
    REFERENCES thanh_vien(id)
);

INSERT INTO thanh_vien (id, ho_ten, email) VALUES
  (1, 'Minh Anh', 'anh@example.com'),
  (2, 'Hoàng Nam', 'nam@example.com'),
  (3, 'Gia Bảo', 'bao@example.com');

INSERT INTO hoa_don VALUES
  (101, 1, '2026-12-01', 480000, 'Giao buổi sáng'),
  (102, 2, '2026-12-04', 325000, 'Giao hàng tại quầy lễ tân, tầng 12.
Vui lòng gọi người nhận trước 15 phút.'),
  (103, 1, '2026-12-10', 120000, NULL);

-- Bảng thứ ba lưu kết quả truy vấn tại thời điểm nhập.
CREATE TABLE tong_hop AS
SELECT tv.ho_ten, COUNT(hd.id) AS so_hoa_don,
       SUM(hd.thanh_tien) AS tong_chi
FROM thanh_vien AS tv
LEFT JOIN hoa_don AS hd ON tv.id = hd.thanh_vien_id
GROUP BY tv.id, tv.ho_ten
ORDER BY tong_chi DESC;
