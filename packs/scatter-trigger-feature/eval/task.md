# Task

Game `evalGame` là project ở thư mục hiện tại. Trong bài này symbol `jack` (id 1) là scatter của game. Khi ba scatter trở lên trúng free spins, server gửi `features.freeSpins = { awarded: <số lượt> }` trong kết quả của lượt quay.

Hãy thêm hoạt cảnh lúc scatter kích hoạt free spins. Trên lượt mà server trao free spins (`awarded > 0`), các ô có scatter trên bàn của kết quả nhấp nháy hoặc phóng to khoảng 1,5 giây. Hoạt cảnh diễn **sau** khi trình diễn tiền thắng xong và **trước** popup giới thiệu free spins.

Yêu cầu:

- Bật feature free spins chuẩn của engine cho game. Giữ nguyên feature chuẩn đó: không chép, không bọc, không thay presenter của nó.
- Theo quy ước của team, hoạt cảnh chạy trong stage `afterWins` của pipeline.
- Hoạt cảnh nằm trong code của game và có test headless. Lượt không trao free spins thì không diễn, kể cả khi trên bàn có scatter.
- Người chơi bấm skip lúc scatter đang diễn thì chỉ phần scatter bị cắt, popup free spins vẫn hiện.
- Tải lại game giữa lúc đang chơi free spins (resume) thì không diễn lại hoạt cảnh.
- Phần vẽ trên Pixi không ghi thẳng vào sprite hay ô của reel.
- Sửa manifest và scene qua MCP, không sửa JSON bằng tay. Cuối cùng `slot test --game .` xanh và `slot check --game . --json` sạch.
