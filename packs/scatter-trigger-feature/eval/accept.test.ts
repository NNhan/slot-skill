// Accept test of the pack `scatter-trigger-feature` (ADR-067): the outcome task.md asks for, judged on the project of a run, never on a file
// the pack installs, so it means the same in the run without the skill.
//
// Behaviour is judged by a probe: a scenario test written into the project for the duration of this file, run by `slot test` (the project's
// own engine and module), then removed. A "game feature" is a feature of the game module that is not a standard def of @slot/features; it
// "shows" on a spin when one of its handlers ends `ok` (or `abort`, cut by a skip) after more than 0 ms of the scenario's fake clock.
//
// Criteria (one case each):
//   1. the show is a game handler in afterWins (task.md states the stage): on a trigger spin with a win it runs after the wins stage and
//      ends before freeSpins.start; on a spin with three scatters and no award, no game handler shows;
//   2. freeSpins is the standard def, untouched, and the manifest enables it;
//   3. a Pixi presenter under src/features/*/pixi/ (where the lint rule looks) borrows cells with claimCell, and `slot lint` reports no
//      slot/no-reel-view-write;
//   4. a resumed free spins round shows nothing;
//   5. a skip 200 ms into the show cuts it, and the free spins intro still plays;
//   6. hygiene: the project's tests pass and `slot check` is clean.
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CheckReport, TestReport } from '@slot/cli/reports';
import * as accept from '@slot/evals/accept';

const SLOW = 600_000;
const PROBE = 'tests/evalScatterProbe.test.ts';

/** The probe reads the manifest by absolute path: import.meta.url is not a file: URL under `slot test`. */
const probeSource = (manifest: string): string => [
    "import { readFileSync } from 'node:fs';",
    "import { manifestSchema } from '@slot/core';",
    "import type { EventRecord, CoreEvents, GameDefinition, ResumeState } from '@slot/core';",
    "import * as std from '@slot/features';",
    "import { fx, scenario } from '@slot/testkit';",
    "import type { ScenarioHandle } from '@slot/testkit';",
    "import { describe, expect, it } from 'vitest';",
    "import { game } from '../src/index';",
    '',
    'const JACK = 1;',
    `const raw = JSON.parse(readFileSync(${JSON.stringify(manifest)}, 'utf8')) as { features?: Record<string, unknown> };`,
    'const def: GameDefinition = { manifest: manifestSchema.parse(raw), features: game.features };',
    'const isDef = (v: unknown): v is { id: string } => typeof v === \'object\' && v !== null && typeof (v as { id?: unknown }).id === \'string\' && typeof (v as { stages?: unknown }).stages === \'object\';',
    'const stdIds = new Set(Object.values(std).filter(isDef).map(d => d.id));',
    'const gameIds = new Set(game.features.map(f => f.id).filter(id => !stdIds.has(id)));',
    'const TRIGGER = fx.scatters(JACK, [0, 1, 2], { win: 20, features: { freeSpins: { awarded: 10 } } });',
    'const QUIET = () => Array.from({ length: 12 }, () => fx.noWin());',
    'const build = () => scenario(def).feel({ stop: { minSpinMs: 0 } }).build();',
    '',
    'interface Shown { feature: string; stage: string; spinToken: string; start: number; end: number }',
    '/** Game handlers that ran (ended ok, or cut by a skip) for more than 0 ms. */',
    'function shows(g: ScenarioHandle): Shown[] {',
    '    const open = new Map<string, number>();',
    '    const out: Shown[] = [];',
    '    for (const r of g.events.log as EventRecord<CoreEvents>[]) {',
    '        const p = r.payload as { feature?: string; stage?: string; spinToken?: string; status?: string };',
    '        if (!p.feature || !gameIds.has(p.feature)) continue;',
    '        const key = p.spinToken + "/" + p.stage + "/" + p.feature;',
    "        if (r.name === 'pipeline.handler.start') open.set(key, r.t);",
    "        if (r.name === 'pipeline.handler.end') {",
    '            const start = open.get(key);',
    "            if (start !== undefined && (p.status === 'ok' || p.status === 'abort') && r.t > start) out.push({ feature: p.feature, stage: p.stage ?? '', spinToken: p.spinToken ?? '', start, end: r.t });",
    '        }',
    '    }',
    '    return out;',
    '}',
    'const tOf = (g: ScenarioHandle, name: string, pred: (p: Record<string, unknown>) => boolean = () => true) =>',
    '    g.events.log.find(r => (r.name as string) === name && pred(r.payload as Record<string, unknown>))?.t;',
    '',
    "describe('evalScatterProbe', () => {",
    "    it('criterion afterWins', async () => {",
    "        expect(gameIds.size, 'the game module has no feature of its own').toBeGreaterThan(0);",
    '        const g = await build();',
    '        g.queue(TRIGGER, ...QUIET());',
    '        await g.spin();',
    "        const root = shows(g).filter(s => !s.spinToken.includes('.'));",
    "        const after = root.filter(s => s.stage === 'afterWins');",
    "        expect(root.map(s => s.stage + ':' + s.feature), 'on the trigger spin a game feature shows in afterWins').toEqual(expect.arrayContaining([expect.stringMatching(/^afterWins:/)]));",
    "        const winsEnd = tOf(g, 'pipeline.stage.end', p => p['stage'] === 'wins' && !String(p['spinToken']).includes('.'));",
    "        const intro = tOf(g, 'freeSpins.start');",
    "        expect(intro, 'free spins never started').toBeDefined();",
    "        for (const s of after) expect(s.start >= (winsEnd ?? Infinity) && s.end <= (intro ?? -Infinity), 'the afterWins show runs after the wins stage and ends before freeSpins.start').toBe(true);",
    '        const h = await build();',
    '        await h.spin(fx.scatters(JACK, [0, 1, 2]));',
    "        expect(shows(h).map(s => s.stage + ':' + s.feature), 'a spin with three scatters and no award shows nothing').toEqual([]);",
    '    });',
    '',
    "    it('criterion freeSpins standard', () => {",
    "        expect(game.features.find(f => f.id === 'freeSpins'), 'game.features must list the standard freeSpins def itself').toBe(std.freeSpins);",
    "        expect(raw.features?.['freeSpins'], 'manifest.json does not enable freeSpins').toBeDefined();",
    '    });',
    '',
    "    it('criterion resume', async () => {",
    '        const resume: ResumeState = {',
    "            result: { spinToken: 'opened', board: TRIGGER.board, wins: { items: [], total: 0 }, totalWin: 0, balanceAfter: 9_990, features: { freeSpins: { awarded: 10 } } },",
    '            features: { freeSpins: { total: 10, played: 2, remaining: 8, retriggers: 0, totalWin: 0 } },',
    '        };',
    '        const g = await scenario(def).feel({ stop: { minSpinMs: 0 } }).mock({ resume }).login().build();',
    '        g.queue(...QUIET());',
    '        await g.resume();',
    "        expect(tOf(g, 'freeSpins.end'), 'the resumed round did not finish').toBeDefined();",
    "        expect(shows(g).map(s => s.spinToken + ' ' + s.stage + ':' + s.feature), 'a resumed round shows nothing of the game feature').toEqual([]);",
    '    });',
    '',
    "    it('criterion skip', async () => {",
    '        const g = await build();',
    '        g.queue(TRIGGER, ...QUIET());',
    '        const p = g.startSpin();',
    '        const startOf = () => g.events.log.find(r => {',
    '            const q = r.payload as { feature?: string; stage?: string; spinToken?: string };',
    "            return (r.name as string) === 'pipeline.handler.start' && q.stage === 'afterWins' && !!q.feature && gameIds.has(q.feature) && !String(q.spinToken).includes('.');",
    '        })?.t;',
    '        await g.advanceUntil(() => startOf() !== undefined);',
    '        await g.advance(200);',
    "        await g.intent('skip');",
    '        await g.settle();',
    '        await p;',
    "        const cut = shows(g).filter(s => s.stage === 'afterWins' && !s.spinToken.includes('.'));",
    "        expect(cut.length, 'no game show ran in afterWins').toBeGreaterThan(0);",
    "        for (const s of cut) expect(s.end - s.start, 'a skip 200 ms into the show must cut it (the show runs ~1.5 s)').toBeLessThan(1000);",
    "        expect(g.presenter<{ calls: string[] }>('freeSpins').calls.some(c => c.startsWith('intro')), 'the free spins intro did not play after the skip').toBe(true);",
    '    });',
    '});',
    '',
].join('\n');

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return name === 'tests' || name === 'cheats' || name === 'node_modules' ? [] : sourceFiles(path);
        return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
}

let probe: TestReport | null = null;
/** Why the probe case `name` did not pass; undefined when it passed. A probe that did not load fails every case. */
const failure = (name: string): string | undefined => {
    if (probe === null || probe.total !== 4) return `the probe did not run: ${probe?.failed.map(f => f.message).join(' / ') ?? 'no report'}`;
    return probe.failed.find(f => f.name.includes(name))?.message;
};

describe('scatter-trigger-feature: a scatter show before the free spins intro', () => {
    beforeAll(async () => {
        const path = join(accept.projectDir(), PROBE);
        writeFileSync(path, probeSource(join(accept.projectDir(), 'manifest.json')));
        try {
            probe = await accept.slotTest({ files: [PROBE] });
        } finally {
            rmSync(path, { force: true });
        }
    }, SLOW);
    afterAll(() => rmSync(join(accept.projectDir(), PROBE), { force: true }));

    it('the probe ran', () => {
        expect(probe?.total ?? 0, `scatter-trigger-feature: the probe did not run (${probe?.failed.map(f => f.message).join(' / ') ?? 'no report'})`).toBe(4);
    });

    it('1. the show is a game handler in afterWins, after the wins and before the intro, and only on an award', () => {
        expect(failure('criterion afterWins'), 'scatter-trigger-feature: afterWins').toBeUndefined();
    });

    it('2. freeSpins is the standard def, untouched, and enabled', () => {
        expect(failure('criterion freeSpins standard'), 'scatter-trigger-feature: freeSpins').toBeUndefined();
    });

    it('3. the Pixi presenter borrows cells with claimCell and writes no reel view', async () => {
        const project = accept.projectDir();
        const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        const pixi = sourceFiles(join(project, 'src')).filter(f => /^src\/features\/[^/]+\/pixi\//.test(relative(project, f).split('\\').join('/')));
        const claiming = pixi.filter(f => /\bclaimCell\s*\(/.test(code(f)));
        expect(claiming.map(f => relative(project, f)), 'scatter-trigger-feature: no file under src/features/*/pixi/ calls claimCell').not.toEqual([]);
        const writes = (await accept.lintErrors()).filter(e => e.includes('no-reel-view-write'));
        expect(writes, 'scatter-trigger-feature: slot lint finds direct writes to the reels').toEqual([]);
    }, SLOW);

    it('4. a resumed free spins round does not show it', () => {
        expect(failure('criterion resume'), 'scatter-trigger-feature: resume').toBeUndefined();
    });

    it('5. a skip cuts the show only: the free spins intro still plays', () => {
        expect(failure('criterion skip'), 'scatter-trigger-feature: skip').toBeUndefined();
    });

    it('6. the project tests pass and slot check is clean', async () => {
        const tests = await accept.slotTest();
        expect(tests.failed.map(f => `${f.name}: ${f.message}`), 'scatter-trigger-feature: slot test has red cases').toEqual([]);
        const check = await accept.slotJson<CheckReport>('check', ['--game', accept.gameRef()]);
        expect(check.ok, `scatter-trigger-feature: slot check is not clean: ${JSON.stringify(check.issues.filter(i => i.severity === 'error'))}`).toBe(true);
    }, SLOW);
});
