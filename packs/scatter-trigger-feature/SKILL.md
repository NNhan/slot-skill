# Hoạt cảnh symbol kích hoạt feature, làm thành feature riêng

Skill này dạy cách làm hoạt cảnh của symbol kích hoạt feature thành **một feature của chính game**. Hoạt cảnh đó là lúc scatter nhấp nháy, nảy hoặc nổi lên khi lượt quay trúng free spins hay bonus, và nó diễn sau phần trình diễn thắng, trước popup `intro`. Mỗi game diễn scatter một kiểu, nên engine không có feature chuẩn cho việc này. Skill chỉ cho khung: handler, presenter, test, bind. Phần hình do game tự vẽ.

## Hình dung theo OOP: một luồng từ trên xuống

Một lượt quay đi qua các stage theo thứ tự `wins` → `afterWins` → `featureTransition`. Mỗi feature giống một class: có `config` (tham số), `state` (dữ liệu nghiệp vụ), các handler (method cắm vào một stage) và một presenter (lớp view, chỉ vẽ, không quyết gì).

1. **`wins`**: các feature chuẩn diễn tiền thắng (win line, Big Win).
2. **`afterWins`**: handler của feature game, đặt tên ví dụ là `scatterTrigger`, chạy ở đây. Nó đọc kết quả của lượt quay và quyết có diễn hay không. Nếu có, nó lấy các ô scatter trên bàn rồi gọi `presenter.show(cells, timing, signal)`.
3. **`featureTransition`**: feature chuẩn `freeSpins` (priority 100) mở popup `intro`, rồi chạy vòng free spins.

Presenter Pixi **mượn** ô của reel bằng `claimCell`, giống mượn một tài nguyên có khoá, và trả lại trong `finally`. Reel luôn là chủ duy nhất của sprite trong ô.

## Điều kiện tiên quyết

Kiểm bằng lệnh, không đoán:

| Cần | Kiểm | Nếu thiếu |
|---|---|---|
| Project hợp lệ trước khi sửa | `{{slot}} check --game {{game}} --json` | Sửa lỗi đang có trước. |
| Engine có cơ chế presenter mượn ô (`claimCell`, `scopedClock` trên deps Pixi) | `{{slot}} docs adr 076` in ra ADR (presenter mượn ô, `claimCell`) | Nâng engine. Không thay bằng cách ghi thẳng vào sprite. |
| Skip cắt theo từng handler | `{{slot}} docs adr 077` in ra ADR | Nâng engine: bản cũ hơn huỷ cả stage `afterWins` khi skip, nên một skip lúc trình diễn thắng ở `afterWins` cũng cắt luôn phần scatter. |
| Lệnh dựng feature | `{{slot}} help` có dòng `new feature` | Nâng engine. Không dựng cây thư mục bằng tay. |
| Free spins bật trong game | `{{slot}} registry --game {{game}} --json` có `freeSpins`, và `{{p:manifest.json}}` có `features.freeSpins` | Bật qua MCP `feature.add`. |
| MCP `slot` đã nối (`feature.add`, `prefab.instantiate`, `feature.bind`, `scene.save`) | `{{slot}} docs scene-edit` §1 | Nối MCP theo recipe đó. Không sửa `{{p:manifest.json}}` hay scene bằng tay. |

## Quyết định đã chốt (đừng đổi)

| Câu hỏi | Trả lời | Vì sao |
|---|---|---|
| Đặt hoạt cảnh ở đâu | Một handler `afterWins`, priority 10, trong feature riêng của game | `intro` thuộc `freeSpins`, một feature chuẩn. Muốn sửa nó phải chép cả feature ra game. Skip ở `intro` cắt luôn popup. Còn một handler riêng của game đặt ở `featureTransition` thì diễn lại khi resume, vì resume vào thẳng stage đó; `afterWins` không chạy khi resume. |
| Khi nào diễn | Một feature trong `config.features` có số trao > 0 (`ctx.result.features['freeSpins'].awarded`, `bonusPick` thì `picks`), **và** bàn `ctx.result.board` có ô mang một id trong `config.symbols` | Server quyết có trigger hay không, client chỉ trình diễn. Lượt không trao gì thì trả `'skip'`. |
| Retrigger trong free spins | Game chọn qua `config.onRetrigger`. Retrigger là lượt con của chính feature được trao: `ctx.spin.kind === 'feature' && ctx.spin.feature.id === feature`, không chỉ kiểm `kind` | Có game diễn lại, có game chỉ hiện banner retrigger của `freeSpins`. |
| Resume | Không diễn, và không cần code gì thêm | Resume chạy từ `featureTransition`, không qua `afterWins`. Người chơi đã thấy hoạt cảnh lúc round mở, và bàn lúc resume là bàn khôi phục, không phải lượt vừa đáp. Đừng cố diễn lại ở `featureTransition` bằng `ctx.resume`. |
| Presenter vẽ thế nào | `claimCell(col, row, signal)` cho mỗi ô scatter, `set({ raise: { layer }, scaleX, scaleY })`, nhịp theo `scopedClock.tween`, và `release()` trong `finally` | Lint `slot/no-reel-view-write` cấm ghi thẳng vào `ReelView`/`ReelBoardView`/ô/sprite. Ghi thẳng thì giá trị dính vào slot tái dùng. |
| Skip | `await presentOrSkip(() => ctx.presenter.show(..., ctx.signal))` | Skip chỉ huỷ signal của handler đang chạy. `freeSpins` nhận signal mới nên `intro` vẫn diễn. Không cần `ctx.takeSkip()`, vì hoạt cảnh không có "số cuối" để nhảy tới. Bấm Spin lúc đang trình diễn thắng làm handler bắt đầu với signal đã huỷ: ghi state rồi trả `'skip'` trước khi phát `<id>.start`, nên scatter không diễn mà `intro` vẫn diễn. |
| Âm thanh | Cue `soundCues` trên event `scatterTrigger.start`. Tiếng từng scatter lúc đáp dùng feature chuẩn `symbolLand` (cue trên `symbolLand.landed`, mỗi cue có `match: { ordinal: <n> }`) | Feature không gọi audio trực tiếp: tiếng gắn vào event, là dữ liệu của scene. |
| Node để bind | Binding `layer` (container, prefab `scatterTriggerRoot` của scaffold), đặt **dưới `reels.board`** | `raise.layer` phải là container nằm dưới board, ngoài mọi reel. Presenter đi ngược lên từ node này để tìm `ReelBoardView`. |
| Chạm `freeSpins`? | Không. Không chép, không bọc, không đổi `intro` | Feature chuẩn giữ nguyên, nên engine nâng cấp được. |

## Các bước

Thay `<id>` bằng id feature của bạn, ví dụ `scatterTrigger`. Code mẫu đầy đủ, đã chạy xanh, nằm ở `skills/scatter-trigger-feature/recipe.md`.

1. Dựng feature: `{{slot}} new feature <id> --game {{game}}`. Lệnh sinh cây `src/features/<id>/` cùng hai case đỏ.
2. **Test trước** (recipe §2): viết `src/features/<id>/tests/scenario.test.ts` dùng FakeClock của `scenario`. Các case cần có: lượt không trao gì thì không diễn; thứ tự "wins xong → `<id>.start` → `<id>.end` → `freeSpins.start`"; skip cắt phần scatter mà `intro` vẫn chạy; bấm Spin lúc đang trình diễn thắng thì không diễn mà `intro` vẫn chạy; resume không diễn; retrigger theo `onRetrigger`. Chạy `{{slot}} test --game {{game}}` và thấy đỏ đúng chỗ.
3. `logic.ts` (recipe §3): config `symbols`, `features`, `onRetrigger`, `durationMs`; handler `afterWins` priority 10. `ctx.feature.set` đứng trước `await`.
4. `presenter.ts`, `headless/Presenter.ts` (stub ghi log rồi `deps.clock.delay`) và `pixi/Presenter.ts` (`claimCell` + `finally`) theo recipe §4. Thêm test jsdom `pixi/Presenter.test.ts`: claim lấy đúng ô và không còn claim nào sau khi xong hay sau abort (`expectNoBoardClaims`).
5. Cheat `src/cheats/<id>.ts` (recipe §5): đặt scatter lên một bàn không thắng và trao free spins, qua server, không chạm client.
6. Bind qua MCP (recipe §6): `feature.add` với config có id scatter của game → `prefab.instantiate` dưới `reels.board` → `feature.bind` binding `layer` → `check` → `scene.save`.
7. Âm thanh (recipe §7), nếu game có asset tiếng.
8. Kiểm: `{{slot}} test --game {{game}}` xanh, `{{slot}} typecheck --game {{game}}` và `{{slot}} lint --game {{game}}` không lỗi, `{{slot}} check --game {{game}} --json` sạch.

<!-- agent:claude -->
Trong Claude Code, tool MCP có tên wire đổi `.` thành `_`: `feature_add`, `prefab_instantiate`, `feature_bind`, `scene_save` của server `slot`.
<!-- /agent:claude -->

Bonus, hay feature khác có trigger từ server: cùng khung này, chỉ đổi `config.features` và bảng trường đếm (recipe §8).
