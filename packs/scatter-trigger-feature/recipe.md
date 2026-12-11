# Hoạt cảnh symbol kích hoạt feature: recipe

Cặp với skill `scatter-trigger-feature`. Code dưới đây đã chạy xanh trên một project `{{slot}} new game` (test, typecheck, lint). Id mẫu là `scatterTrigger`; đổi id thì đổi cả key event, key binding và tên prefab theo.

## 1. Cây file và vai của từng file

`{{slot}} new feature <id> --game {{game}}` sinh đủ cây. Skill này chỉ đổi nội dung:

| File | Vai (theo OOP) | Sửa gì |
|---|---|---|
| `src/features/<id>/logic.ts` | "class" feature: config, state, handler `afterWins` | §3 |
| `src/features/<id>/presenter.ts` | interface của view | §4 |
| `src/features/<id>/headless/Presenter.ts` | view giả cho test: ghi log, chờ trên clock | §4 |
| `src/features/<id>/pixi/Presenter.ts` | view thật: mượn ô, nhịp theo `scopedClock` | §4 |
| `src/features/<id>/tests/*.test.ts` | scenario, logic, conformance, cheat | §2, §5 |
| `src/cheats/<id>.ts` | nút ép lượt trúng khi chạy thử | §5 |
| `prefabs/<id>Root.prefab.json` | container rỗng của scaffold, dùng làm `layer` | §6 |

Không file nào của `freeSpins` hay của engine bị đụng tới.

## 2. Test trước: scenario với FakeClock

`scenario(game)` của `@slot/testkit` chạy session thật trên MockServer với một FakeClock: không có timer thật, thời gian chỉ chạy khi test gọi `spin`, `advance`, `advanceUntil` hay `settle`. Game test gồm feature mới **và** `freeSpins` thật, để thứ tự với `intro` là thứ tự thật. "Thắng xong" đo bằng event `pipeline.stage.end` của stage `wins` thuộc lượt gốc (token không có dấu `.`): mọi trình diễn thắng đều nằm trong stage đó.

Viết file này trước, chạy `{{slot}} test --game {{game}}`, thấy đỏ, rồi mới viết §3–§4.

```ts
// src/features/<id>/tests/scenario.test.ts
import { defineFeature, manifestSchema } from '@slot/core';
import type { Board, GameDefinition, PresenterDeps, ResumeState } from '@slot/core';
import { bonusPick, freeSpins } from '@slot/features';
import { fx, scenario } from '@slot/testkit';
import type { ScenarioHandle } from '@slot/testkit';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scatterTrigger } from '../logic';

const SCATTER = 8;
const TRIGGER_BOARD: Board = [
    [1, SCATTER, 2],
    [3, SCATTER, 4],
    [5, SCATTER, 6],
    [1, 2, 3],
    [4, 5, 6],
];
const game: GameDefinition = {
    manifest: manifestSchema.parse({ id: 'scatterTriggerTest', board: { reels: 5, rows: 3 }, features: { scatterTrigger: {}, freeSpins: {} } }),
    features: [scatterTrigger, freeSpins],
};
const config = { symbols: [SCATTER], durationMs: 1500 };
const build = (over: Record<string, unknown> = {}) =>
    scenario(game)
        .feel({ stop: { minSpinMs: 0 } })
        .features({ scatterTrigger: { ...config, ...over } })
        .build();
/** Queues a base spin that awards 10 free spins with three scatters and a win, then 10 quiet free spins. */
const queueTrigger = (g: ScenarioHandle) => g.queue(fx.freeSpins(10, { board: TRIGGER_BOARD, win: 20 }), ...Array.from({ length: 10 }, () => fx.noWin()));
const names = (g: ScenarioHandle, wanted: readonly string[]) => g.events.log.map(r => r.name as string).filter(n => wanted.includes(n));
/** Event names in order, with the end of the root spin's wins stage (every win presentation) as 'wins.end'. */
const timeline = (g: ScenarioHandle, wanted: readonly string[]) =>
    g.events.log.flatMap(r => {
        const p = r.payload as { stage?: string; spinToken?: string };
        if ((r.name as string) === 'pipeline.stage.end' && p.stage === 'wins' && !p.spinToken?.includes('.')) return ['wins.end'];
        return wanted.includes(r.name as string) ? [r.name as string] : [];
    });
const at = (g: ScenarioHandle, name: string) => g.events.log.find(r => (r.name as string) === name)?.t;

const hold = (deps: PresenterDeps) => ({ hold: (signal: AbortSignal) => deps.clock.delay(1000, signal) });

describe('scatterTrigger', () => {
    it('does nothing on a spin that awards no feature, scatters on the board or not', async () => {
        const g = await build();
        await g.spin(fx.noWin({ board: TRIGGER_BOARD }));
        g.expectNoEvent('scatterTrigger.start');
        g.expectNoDanglingTimers();
    });

    it('plays after the wins stage and before the free spins intro', async () => {
        const g = await build();
        queueTrigger(g);
        await g.spin();
        expect(timeline(g, ['scatterTrigger.start', 'scatterTrigger.end', 'freeSpins.start'])).toEqual([
            'wins.end',
            'scatterTrigger.start',
            'scatterTrigger.end',
            'freeSpins.start',
        ]);
        const start = g.events.log.find(r => (r.name as string) === 'scatterTrigger.start')!;
        expect(start.payload).toMatchObject({ feature: 'freeSpins', retrigger: false, cells: [0, 1, 2].map(reel => ({ reel, row: 1, symbol: SCATTER })) });
        expect(at(g, 'scatterTrigger.end')! - start.t).toBeCloseTo(1500);
        g.expectNoDanglingTimers();
    });

    it('a skip cuts the scatter show only: the intro still plays', async () => {
        const g = await build();
        queueTrigger(g);
        const p = g.startSpin();
        await g.advanceUntil(() => at(g, 'scatterTrigger.start') !== undefined);
        const t0 = at(g, 'scatterTrigger.start')!;
        await g.advance(200);
        await g.intent('skip');
        await g.advanceUntil(() => at(g, 'scatterTrigger.end') !== undefined);
        expect(at(g, 'scatterTrigger.end')! - t0).toBeLessThan(1000);
        await g.settle();
        await p;
        expect(names(g, ['scatterTrigger.end', 'freeSpins.start', 'freeSpins.end'])).toEqual(['scatterTrigger.end', 'freeSpins.start', 'freeSpins.end']);
        expect(g.presenter<{ calls: string[] }>('freeSpins').calls.some(c => c.startsWith('intro'))).toBe(true);
        g.expectNoDanglingTimers();
    });

    it('a Spin press during the win presentation drops the scatter show: the intro still plays', async () => {
        // Stands in for any afterWins show above scatterTrigger (messageBar 50): one second the player can cut with Spin.
        const banner = defineFeature({
            id: 'banner',
            configSchema: z.object({}),
            presenters: { headless: hold, pixi: hold },
            initialState: () => ({}),
            stages: { afterWins: { priority: 50, run: async ctx => ctx.presenter.hold(ctx.signal).catch(() => undefined) } },
        });
        const g = await scenario({ manifest: manifestSchema.parse({ id: 'scatterTriggerBanner', board: { reels: 5, rows: 3 }, features: { banner: {}, scatterTrigger: {}, freeSpins: {} } }), features: [banner, scatterTrigger, freeSpins] })
            .feel({ stop: { minSpinMs: 0 } })
            .features({ scatterTrigger: config })
            .build();
        queueTrigger(g);
        g.queue(fx.noWin());
        const p = g.startSpin();
        await g.advanceUntil(() => g.events.log.some(r => (r.name as string) === 'pipeline.handler.start' && (r.payload as { feature?: string }).feature === 'banner'));
        await g.advance(100);
        await g.intent('spin');
        await g.settle();
        await p;
        g.expectNoEvent('scatterTrigger.start');
        expect(g.presenter<{ calls: string[] }>('freeSpins').calls.some(c => c.startsWith('intro'))).toBe(true);
        g.expectNoDanglingTimers();
    });

    it('a resumed round does not play it: the trigger was shown when the round opened', async () => {
        const resume: ResumeState = {
            result: { spinToken: 'opened', board: TRIGGER_BOARD, wins: { items: [], total: 0 }, totalWin: 0, balanceAfter: 9_990, features: { freeSpins: { awarded: 10 } } },
            features: { freeSpins: { total: 10, played: 2, remaining: 8, retriggers: 0, totalWin: 0 } },
        };
        const g = await scenario(game)
            .feel({ stop: { minSpinMs: 0 } })
            .features({ scatterTrigger: config })
            .mock({ resume })
            .login()
            .build();
        g.queue(...Array.from({ length: 8 }, () => fx.noWin()));
        await g.resume();
        g.expectNoEvent('scatterTrigger.start');
        expect(names(g, ['freeSpins.end'])).toEqual(['freeSpins.end']);
        g.expectNoDanglingTimers();
    });

    it.each([
        { onRetrigger: false, shows: 1 },
        { onRetrigger: true, shows: 2 },
    ])('a retrigger inside free spins shows again only with onRetrigger ($onRetrigger)', async ({ onRetrigger, shows }) => {
        const g = await build({ onRetrigger });
        g.queue(fx.freeSpins(10, { board: TRIGGER_BOARD }), fx.freeSpins(5, { board: TRIGGER_BOARD }), ...Array.from({ length: 14 }, () => fx.noWin()));
        await g.spin();
        expect(names(g, ['scatterTrigger.start'])).toHaveLength(shows);
        g.expectNoDanglingTimers();
    });

    it('the same feature announces a bonus once bonusPick is in config.features', async () => {
        const bonusGame: GameDefinition = {
            manifest: manifestSchema.parse({ id: 'scatterTriggerBonus', board: { reels: 5, rows: 3 }, features: { scatterTrigger: {}, bonusPick: {} } }),
            features: [scatterTrigger, bonusPick],
        };
        const g = await scenario(bonusGame)
            .feel({ stop: { minSpinMs: 0 } })
            .features({ scatterTrigger: { ...config, features: ['freeSpins', 'bonusPick'] } })
            .build();
        void g.startSpin(fx.bonus(3, { board: TRIGGER_BOARD }));
        await g.advanceUntil(() => at(g, 'bonusPick.offer') !== undefined);
        expect(names(g, ['scatterTrigger.start', 'scatterTrigger.end', 'bonusPick.offer'])).toEqual(['scatterTrigger.start', 'scatterTrigger.end', 'bonusPick.offer']);
        expect(g.events.log.find(r => (r.name as string) === 'scatterTrigger.start')?.payload).toMatchObject({ feature: 'bonusPick' });
    });
});
```

Bốn ý mà test ghim:

- **Thứ tự**: `wins.end` → `scatterTrigger.start` → `scatterTrigger.end` → `freeSpins.start`.
- **Skip** (`g.intent('skip')` giữa lúc diễn): `scatterTrigger.end` tới sớm hơn `durationMs`, rồi `freeSpins.start`, presenter của `freeSpins` vẫn được gọi `intro`.
- **Resume** (`.mock({ resume }).login()` rồi `g.resume()`): kết quả của round có đủ scatter và `awarded: 10`, vậy mà không có `scatterTrigger.start`.
- **Retrigger**: diễn lại chỉ khi `onRetrigger: true`.
- **Bấm Spin lúc đang trình diễn thắng** (`g.intent('spin')` khi một handler `afterWins` khác đang chạy): không có `scatterTrigger.start`, `intro` vẫn diễn. Test dùng một feature giả một giây ở `afterWins` priority 50 để có chỗ bấm.

## 3. `logic.ts`

```ts
// src/features/<id>/logic.ts
import { z } from 'zod';
import { defineFeature, lazyPresenter, presentOrSkip } from '@slot/core';
import type { Board } from '@slot/core';
import { createPresenter as createHeadlessPresenter } from './headless/Presenter';
import type { ScatterCell, ScatterTriggerPresenter } from './presenter';

declare module '@slot/core' {
    interface CoreEvents {
        'scatterTrigger.start': { spinToken: string; feature: string; cells: readonly ScatterCell[]; retrigger: boolean };
        'scatterTrigger.end': { spinToken: string };
    }
}

/** The field of each trigger payload that counts what was awarded; absent or 0 = no trigger on this spin. */
export const AWARD_FIELD: Readonly<Record<string, string>> = { freeSpins: 'awarded', bonusPick: 'picks' };

export const scatterTriggerConfigSchema = z.object({
    /** Symbol ids that trigger (the game's scatter or bonus symbol); empty = nothing to show. */
    symbols: z.array(z.number().int().min(0)).default([]),
    /** Features whose trigger the symbols announce, each a key of AWARD_FIELD. */
    features: z.array(z.string()).default(['freeSpins']),
    /** Show again when a feature spin retriggers. */
    onRetrigger: z.boolean().default(false),
    durationMs: z.number().min(0).default(1500),
});
export type ScatterTriggerConfig = z.infer<typeof scatterTriggerConfigSchema>;

export interface ScatterTriggerState {
    readonly triggers: number;
}

/** The first of `ids` this result triggers. The owning feature validates its payload; this only reads the count. */
export function triggeredFeature(features: Readonly<Record<string, unknown>>, ids: readonly string[]): string | null {
    for (const id of ids) {
        const payload = features[id];
        const field = AWARD_FIELD[id];
        if (field === undefined || typeof payload !== 'object' || payload === null) continue;
        const count = (payload as Record<string, unknown>)[field];
        if (typeof count === 'number' && count > 0) return id;
    }
    return null;
}

/** Cells of `board` holding one of `symbols`, reel by reel, row 0 first. */
export function scatterCells(board: Board, symbols: readonly number[]): ScatterCell[] {
    const cells: ScatterCell[] = [];
    board.forEach((column, reel) => {
        column.forEach((symbol, row) => {
            if (symbols.includes(symbol)) cells.push({ reel, row, symbol });
        });
    });
    return cells;
}

export const scatterTrigger = defineFeature<ScatterTriggerConfig, ScatterTriggerState, ScatterTriggerPresenter>({
    id: 'scatterTrigger',
    configSchema: scatterTriggerConfigSchema,
    // The node must sit under reels.board: the borrowed cells are raised into it, above the reel mask.
    bindings: { layer: { key: 'scatterTrigger.layer', type: 'container', prefab: 'scatterTriggerRoot' } },
    presenters: { pixi: lazyPresenter(() => import('./pixi/Presenter')), headless: createHeadlessPresenter },
    initialState: () => ({ triggers: 0 }),
    stages: {
        afterWins: {
            // Below jackpot (200), respin (100) and messageBar (50): the last show before featureTransition opens the intro.
            priority: 10,
            run: async ctx => {
                const feature = triggeredFeature(ctx.result.features, ctx.config.features);
                if (feature === null) return 'skip';
                const retrigger = ctx.spin.kind === 'feature' && ctx.spin.feature.id === feature;
                if (retrigger && !ctx.config.onRetrigger) return 'skip';
                const cells = scatterCells(ctx.result.board, ctx.config.symbols);
                if (cells.length === 0) return 'skip';
                ctx.feature.set(s => ({ triggers: s.triggers + 1 }));
                // A Spin press during the wins (ADR-077 skipRest) starts this handler aborted: no show, no start event for the sound.
                if (ctx.signal.aborted) return 'skip';
                ctx.events.emit('scatterTrigger.start', { spinToken: ctx.spinToken, feature, cells, retrigger });
                try {
                    // A skip aborts this handler's signal only: featureTransition still opens the intro.
                    await presentOrSkip(() => ctx.presenter.show(cells, { durationMs: ctx.config.durationMs }, ctx.signal));
                } finally {
                    ctx.events.emit('scatterTrigger.end', { spinToken: ctx.spinToken });
                }
            },
        },
    },
    bridge: s => ({ triggers: s.triggers }),
    editor: { label: 'Scatter trigger' },
    events: {
        'scatterTrigger.start': 'the trigger symbols start their show, before the intro of the feature they triggered',
        'scatterTrigger.end': 'the trigger show is over (also after a skip)',
    },
});
```

Luật:

- `ctx.result.features` và `ctx.result.board` là sự thật của server. Feature không đoán trigger từ số scatter. Server không trao gì thì không diễn, kể cả khi bàn có ba scatter.
- Feature này **không** kiểm schema payload của `freeSpins`: kiểm là việc của `freeSpins`, và payload sai sẽ làm lượt hỏng ở `featureTransition`. Ở đây chỉ đọc trường đếm.
- `ctx.signal` có thể đã bị huỷ ngay khi handler bắt đầu, vì người chơi bấm Spin để bỏ phần trình diễn còn lại (ADR-077). Khi đó handler vẫn ghi state (`triggers`), vì conformance đòi việc bắt buộc chạy cả khi bị huỷ, rồi trả `'skip'` **trước** khi phát `scatterTrigger.start`: không phát thì cue âm thanh không kêu cho một hoạt cảnh không diễn. `intro` vẫn diễn, vì stage `featureTransition` nhận signal mới.
- Retrigger là lượt con của **chính** feature được trao: `ctx.spin.kind === 'feature' && ctx.spin.feature.id === feature` (AGENTS §3: không kiểm chỉ `kind`). Lượt con của respin mà trao free spins thì không phải retrigger.
- Skip giữa lúc diễn: `presentOrSkip` nuốt lỗi abort, nên handler kết thúc sạch và `freeSpins` vẫn mở `intro`.
- Priority 10: chạy sau mọi handler `afterWins` của feature chuẩn (jackpot 200, respin 100, messageBar 50). Respin trên cùng lượt diễn xong rồi mới tới scatter.

## 4. Presenter: interface, stub headless, Pixi

`presenter.ts`:

```ts
// src/features/<id>/presenter.ts
/** A cell of the result board: `reel` and `row` index `result.board[reel][row]`. */
export interface ScatterCell {
    readonly reel: number;
    readonly row: number;
    readonly symbol: number;
}

export interface ScatterTriggerPresenter {
    /** Plays the trigger symbols for `durationMs`; rejects with an AbortError when `signal` aborts. Decides nothing. */
    show(cells: readonly ScatterCell[], timing: { readonly durationMs: number }, signal: AbortSignal): Promise<void>;
}
```

`headless/Presenter.ts` (scenario test dùng bản này):

```ts
// src/features/<id>/headless/Presenter.ts
import type { PresenterDeps } from '@slot/core';
import type { ScatterCell, ScatterTriggerPresenter } from '../presenter';

/** Stub: logs calls, resolves after `durationMs` on the shared clock, honours the signal. */
export function createPresenter(deps: PresenterDeps): ScatterTriggerPresenter & { readonly calls: string[] } {
    const calls: string[] = [];
    return {
        calls,
        async show(cells: readonly ScatterCell[], timing: { readonly durationMs: number }, signal: AbortSignal) {
            calls.push(`show ${cells.map(c => `${c.reel}:${c.row}`).join(',')}`);
            await deps.clock.delay(timing.durationMs, signal);
        },
    };
}
```

`pixi/Presenter.ts`:

```ts
// src/features/<id>/pixi/Presenter.ts
import type { Container } from 'pixi.js';
import type { PresenterDeps } from '@slot/core';
import { ReelBoardView, hostScopedClock } from '@slot/runtime-pixi';
import type { BoardClaim, CellOverride } from '@slot/runtime-pixi';
import type { ScatterCell, ScatterTriggerPresenter } from '../presenter';

const PULSES = 3;
const PEAK_SCALE = 1.25;

/**
 * The `scatterTrigger.layer` node must sit under the reelBoard node: the borrowed cells draw in it, above the reel mask.
 * Every cell is borrowed through claimCell for one show and given back in `finally`; the reel stays the one writer of its sprites.
 */
export function createPresenter(deps: PresenterDeps): ScatterTriggerPresenter {
    const layer = deps.node('layer') as Container;
    let up: Container | null = layer.parent;
    while (up && !(up instanceof ReelBoardView)) up = up.parent;
    if (!up) throw new Error('scatterTrigger.layer must be a descendant of the reelBoard node');
    const board = up as ReelBoardView;
    const scoped = hostScopedClock(deps);

    return {
        async show(cells: readonly ScatterCell[], timing: { readonly durationMs: number }, signal: AbortSignal) {
            const claims: BoardClaim<CellOverride>[] = [];
            try {
                for (const c of cells) {
                    const grid = board.topology.reels[c.reel]?.gridCells[c.row];
                    if (!grid) continue;
                    const claim = board.claimCell(grid.col, grid.row, signal);
                    claim.set({ raise: { layer } });
                    claims.push(claim);
                }
                if (!scoped || timing.durationMs === 0) {
                    await deps.clock.delay(timing.durationMs, signal);
                    return;
                }
                for (let i = 0; i < PULSES; i++) {
                    await scoped.tween(
                        timing.durationMs / PULSES,
                        'linear',
                        (_eased, u) => {
                            const s = 1 + (PEAK_SCALE - 1) * Math.sin(Math.PI * u);
                            for (const claim of claims) claim.set({ raise: { layer }, scaleX: s, scaleY: s });
                        },
                        signal,
                    );
                }
            } finally {
                for (const claim of claims) claim.release();
            }
        },
    };
}
```

Luật của presenter Pixi:

- Mỗi ô qua `board.claimCell(col, row, signal)`. `col`/`row` là ô lưới của `board.topology`, không phải chỉ số trong `result.board`: đổi bằng `topology.reels[reel].gridCells[row]` (đúng cả bàn ways và megaways).
- Override nằm trên claim (`raise`, `scaleX`, `scaleY`, `alpha`, `x`, `y`, `rotation`, `visible`). Reel tự vẽ lại ô với override đó ở mỗi frame.
- `release()` trong `finally`: claim kết thúc khi show xong, khi bị skip, khi lỗi. Claim cũng tự kết thúc khi `signal` abort hay khi lượt mới bắt đầu, nhưng presenter không dựa vào việc đó.
- Nhịp theo `hostScopedClock(deps)` (`tween` chạy trong frame tick). Không có scoped clock (deps dựng tay) thì chờ `deps.clock.delay`. Không bao giờ dùng `setTimeout`.
- **Không** ghi `ReelView`, `ReelBoardView`, `cells[i].view`, `skeleton`, `scale.set`, `addChild` lên board. Lint `slot/no-reel-view-write` báo lỗi nếu làm vậy.
- Muốn chơi clip Spine `win` của chính ô thì dùng `reelView.playSymbol(row, 'win', { loop: true }, signal)` với một `AbortController` con, abort nó trong `finally`. Không gọi `play` lên instance của ô.

Test jsdom `pixi/Presenter.test.ts` dựng một `ReelBoardView` thật (texture, không Spine) bằng `createReelBuilders` + `createPixiViewFactory`, cho reel đáp xuống, rồi kiểm claim:

```ts
// src/features/<id>/pixi/Presenter.test.ts
import { Container, Texture } from 'pixi.js';
import { DEFAULT_REEL_FEEL, boardPreset, createEventBus, createFrameClock, createReelKinematics, createScopedClock, kinematicReelsOf } from '@slot/core';
import type { CoreEvents, ReelKinematics } from '@slot/core';
import { createBoardClaims, createPixiViewFactory, createReelBuilders } from '@slot/runtime-pixi';
import type { ReelBoardView, ReelView } from '@slot/runtime-pixi';
import { expectNoBoardClaims } from '@slot/testkit';
import { describe, expect, it } from 'vitest';
import { createPresenter } from './Presenter';

const FRAME = 10;
const SCATTER = 8;
const COLUMNS = { r0: [1, SCATTER, 2], r1: [3, SCATTER, 4], r2: [5, SCATTER, 6], r3: [1, 2, 3], r4: [4, 5, 6] };

/** A real 5x3 ReelBoardView with texture symbols, landed on COLUMNS; `layer` sits under the board as in the scene. */
function setup() {
    const topology = boardPreset('5x3');
    let kin: ReelKinematics | null = null;
    const claims = createBoardClaims();
    const builders = createReelBuilders({ topology, symbolTexture: () => Texture.WHITE, kinematics: () => kin, fillers: [1, 2, 3, 4, 5, 6], claims });
    const factory = createPixiViewFactory({
        deps: {
            texture: () => Texture.EMPTY,
            bitmapFont: () => 'Num',
            ttfFamily: () => 'Arial',
            skeleton: () => {
                throw new Error('no skeletons here');
            },
        },
        builders,
    });
    const board = factory.create({ type: 'reelBoard', id: 'board' }) as ReelBoardView;
    for (const r of topology.reels) factory.attach(board, factory.create({ type: 'reel', id: r.id, props: { reel: r.id } }));
    const views = topology.reels.map(r => board.reelView(r.id) as ReelView);
    let t = 0;
    const frame = () => {
        t += FRAME;
        for (const v of views) v.refresh(t, FRAME);
    };
    kin = createReelKinematics({ reels: kinematicReelsOf(topology), feel: DEFAULT_REEL_FEEL, fillers: [1, 2, 3, 4, 5, 6] });
    kin.startSpin({ at: t, initial: COLUMNS });
    for (let i = 0; i < 30; i++) frame();
    kin.scheduleStop({ at: t, symbols: COLUMNS });
    for (let i = 0; i < 500 && !topology.reels.every(r => kin!.poseAt(r.id, t).phase === 'settled'); i++) frame();

    const layer = new Container();
    board.addChild(layer);
    const clock = createFrameClock();
    const teardown = new AbortController();
    const deps = { clock, events: createEventBus<CoreEvents>(clock), node: () => layer, scopedClock: createScopedClock(clock, teardown.signal) };
    const presenter = createPresenter(deps);
    const step = async (n: number) => {
        for (let i = 0; i < n; i++) {
            clock.tick(FRAME);
            frame();
            await new Promise<void>(r => queueMicrotask(r));
        }
    };
    return { board, clock, presenter, step };
}

const CELLS = [0, 1, 2].map(reel => ({ reel, row: 1, symbol: SCATTER }));

describe('scatterTrigger pixi presenter', () => {
    it('borrows each scatter cell for the show and gives every claim back when it ends', async () => {
        const w = setup();
        const done = w.presenter.show(CELLS, { durationMs: 300 }, new AbortController().signal);
        await w.step(5);
        expect(w.board.liveClaims().map(c => [c.col, c.row])).toEqual([
            [0, 1],
            [1, 1],
            [2, 1],
        ]);
        await w.step(40);
        await done;
        expectNoBoardClaims(w.board);
        expect(w.clock.pending(), 'no delay and no frame subscription left').toEqual({ timers: 0, frames: 0 });
    });

    it('an abort mid-show rejects and still gives every claim back', async () => {
        const w = setup();
        const cut = new AbortController();
        const done = w.presenter.show(CELLS, { durationMs: 300 }, cut.signal);
        await w.step(5);
        cut.abort();
        await expect(done).rejects.toThrow();
        expectNoBoardClaims(w.board);
        expect(w.clock.pending(), 'no delay and no frame subscription left').toEqual({ timers: 0, frames: 0 });
    });
});
```

## 5. Cheat, conformance, test logic

`src/cheats/<id>.ts`: cheat chỉ mô tả lượt server gửi. Ở đây là bàn không thắng có scatter, cộng payload của `freeSpins`.

```ts
// src/cheats/<id>.ts
import { defineCheat } from '@slot/net/cheats';

/** The cheats of scatterTrigger, listed only when the manifest turns scatterTrigger on. Pure: only @slot/core, @slot/net/cheats and files of src/cheats. */
export const scatterTriggerCheats = [
    defineCheat({
        id: 'scatterTrigger.trigger',
        label: 'Scatters award free spins',
        feature: 'scatterTrigger',
        params: {
            symbol: { kind: 'symbol', label: 'Scatter' },
            count: { kind: 'number', label: 'Scatters', min: 3, max: 5, step: 1, default: 3 },
            awarded: { kind: 'number', label: 'Free spins', min: 1, max: 50, step: 1, default: 10 },
        },
        mock(ctx, { symbol, count, awarded }) {
            const quiet = ctx.boards.quiet({ without: [symbol] });
            if ('error' in quiet) return quiet;
            const board = ctx.boards.place(quiet, symbol, ctx.topology.reels.slice(0, count).map(r => ({ reel: r.id, row: 1 })));
            if ('error' in board) return board;
            return { spin: { board, totalWin: 0, features: { freeSpins: { awarded } } } };
        },
    }),
];
```

`src/features/<id>/tests/conformance.test.ts`: `featureConformance` huỷ stage giữa lúc diễn và kiểm state, timer, trạng thái nghỉ.

```ts
// src/features/<id>/tests/conformance.test.ts
import { featureConformance, fx } from '@slot/testkit';
import { scatterTrigger } from '../logic';

// Three scatters (8) on row 1 and a free spins award: the afterWins handler has a show to cut.
featureConformance(scatterTrigger, { config: { symbols: [8] }, outcome: fx.scatters(8, [0, 1, 2], { features: { freeSpins: { awarded: 10 } } }) });
```

`src/features/<id>/tests/logic.test.ts`:

```ts
// src/features/<id>/tests/logic.test.ts
import { describe, expect, it } from 'vitest';
import { scatterCells, scatterTrigger, scatterTriggerConfigSchema, triggeredFeature } from '../logic';

describe('scatterTrigger logic', () => {
    it('the config schema gives the defaults from {}: no symbol declared, nothing shown', () => {
        expect(scatterTriggerConfigSchema.parse({})).toEqual({ symbols: [], features: ['freeSpins'], onRetrigger: false, durationMs: 1500 });
        expect(scatterTrigger.id).toBe('scatterTrigger');
    });

    it('initialState() is fresh per call', () => {
        const config = scatterTriggerConfigSchema.parse({});
        expect(scatterTrigger.initialState(config)).toEqual({ triggers: 0 });
        expect(scatterTrigger.initialState(config)).not.toBe(scatterTrigger.initialState(config));
    });

    it('triggeredFeature reads the award count of each listed feature', () => {
        expect(triggeredFeature({}, ['freeSpins'])).toBeNull();
        expect(triggeredFeature({ freeSpins: { awarded: 0 } }, ['freeSpins'])).toBeNull();
        expect(triggeredFeature({ freeSpins: { awarded: 10 } }, ['freeSpins'])).toBe('freeSpins');
        expect(triggeredFeature({ freeSpins: { awarded: '10' } }, ['freeSpins'])).toBeNull();
        expect(triggeredFeature({ bonusPick: { id: 'b1', picks: 3 } }, ['freeSpins'])).toBeNull();
        expect(triggeredFeature({ bonusPick: { id: 'b1', picks: 3 } }, ['freeSpins', 'bonusPick'])).toBe('bonusPick');
    });

    it('scatterCells lists the declared symbols reel by reel, row 0 first', () => {
        expect(scatterCells([[8, 1], [2, 2], [9, 8]], [8, 9])).toEqual([
            { reel: 0, row: 0, symbol: 8 },
            { reel: 2, row: 0, symbol: 9 },
            { reel: 2, row: 1, symbol: 8 },
        ]);
        expect(scatterCells([[8]], [])).toEqual([]);
    });
});
```

## 6. Bind qua MCP

Đọc `registry` và `scene.tree` trước. Mọi sửa scene và manifest đi qua MCP, không sửa file tay. Chuỗi dưới đây đã chạy thật trên một project `{{slot}} new game` (id node đặt theo vai):

1. Nếu game chưa bật free spins: `feature.add { id: 'freeSpins' }`, rồi đặt hai node mà nó bind. Thiếu hai node này thì `check` báo `binding-missing`:
   - `prefab.instantiate { parentKey: 'layers.popups', prefab: 'std/freeSpinsPopup', id: 'freeSpinsPopup', instanceKey: 'freeSpins.popup' }`
   - `prefab.instantiate { parentKey: 'layers.feature', prefab: 'std/freeSpinsCounter', id: 'freeSpinsCounter', instanceKey: 'freeSpins.counter' }`
2. `feature.add { id: 'scatterTrigger', config: { symbols: [<id symbol scatter của game>], features: ['freeSpins'] } }`.
3. `prefab.instantiate { parentKey: 'reels.board', prefab: 'scatterTriggerRoot', id: 'scatterTriggerLayer' }`. Node phải nằm dưới `reels.board`, vì `raise.layer` chỉ nhận container dưới board.
4. `feature.bind { nodeId: 'scatterTriggerLayer', feature: 'scatterTrigger', binding: 'layer' }`.
5. `check`: không còn `error`.
6. `scene.save`: ghi `{{p:manifest.json}}` và scene chính.

## 7. Âm thanh

- Tiếng của hoạt cảnh: component `soundCues` trên một node bất kỳ, cue nghe event của feature, ví dụ `node.addComponent { key: 'scatterTrigger.layer', controller: 'soundCues', props: { cues: [ { event: 'scatterTrigger.start', sound: '<asset tiếng>' } ] } }`. Feature không gọi audio.
- Tiếng từng scatter lúc đáp (trước khi biết có trúng hay không): feature chuẩn `symbolLand` (`feature.add { id: 'symbolLand', config: { kinds: ['scatter'] } }`, hoặc `symbols: [<id>]`), cue trên `symbolLand.landed`, mỗi cue có `match: { ordinal: <n> }` (scatter thứ n đáp) để tiếng tăng dần.

## 8. Cùng khung cho bonus

Bonus pick cũng có trigger từ server: payload `features.bonusPick = { id, picks }`, popup `offer` của nó chạy ở `featureTransition` priority 90. Không cần feature mới:

- Thêm `'bonusPick'` vào `config.features`. Trường đếm `picks` đã có trong `AWARD_FIELD`.
- Symbol bonus khác scatter thì thêm id của nó vào `config.symbols`. Muốn hình khác hẳn thì làm feature thứ hai cùng khung, với id khác.
- Feature khác của game có trigger trong payload: thêm một dòng `<featureId>: '<trường đếm>'` vào `AWARD_FIELD`.
- Scenario thêm một case, như case cuối của §2: lượt `fx.bonus(3, { board })` diễn scatter (`feature: 'bonusPick'`) rồi mới tới `bonusPick.offer`.

## 9. Bẫy hay gặp

| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| Hoạt cảnh diễn lại sau khi tải lại game giữa free spins | Handler của game đặt ở `featureTransition`: resume vào thẳng stage đó | Về `afterWins` (§3). |
| Skip làm mất luôn popup `intro` | Hoạt cảnh nằm trong presenter `intro` | Feature riêng: skip chỉ cắt handler đang chạy. |
| Scatter phóng to bị mask của reel cắt | Thiếu `raise`, hoặc `layer` không nằm dưới `reels.board` | `claim.set({ raise: { layer } })`, và đặt node lại theo §6 bước 3. |
| Ô còn phóng to ở lượt sau | Ghi thẳng `view.scale`, hoặc quên `release()` | Chỉ ghi qua claim, `release()` trong `finally`. |
| Diễn ở mọi lượt có scatter | Đếm scatter trên bàn thay vì đọc payload | Điều kiện là số trao của server > 0 (§3). |

## DoD

- `{{slot}} test --game {{game}}` xanh, gồm scenario §2 (thứ tự, skip, bấm Spin lúc trình diễn, resume, retrigger), test jsdom §4, cheat và conformance §5.
- `{{slot}} typecheck --game {{game}}` và `{{slot}} lint --game {{game}}` không lỗi.
- `freeSpins` vẫn là def chuẩn trong `src/index.ts`. Không file nào của game định nghĩa lại `freeSpins`.
- `{{slot}} check --game {{game}} --json` sạch sau khi bind (§6).
