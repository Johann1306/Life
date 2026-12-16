// ============================================================
// Test harness — loads the game's browser scripts into a VM
// context with minimal DOM stubs so physics/movement can be
// tested headlessly under Node.
//
// Usage: node tests/harness.js  (runs all *.test.js files)
// ============================================================

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

// Script load order mirrors index.html
const SCRIPTS = [
    'config/constants.js',
    'input/keys.js',
    'input/InputManager.js',
    'physics/Collision.js',
    'entity/Entity.js',
    'entity/Mario.js',
    'entity/Goomba.js',
    'entity/Coin.js',
    'entity/Mushroom.js',
    'entity/FlagPole.js',
    'entity/ScorePopup.js',
    'tilemap/levelData.js',
    'tilemap/TileMap.js',
    'camera/Camera.js',
    'game/GameState.js',
    'game/GameLoop.js',
];

/** Build a fresh game context. Returns the vm sandbox. */
function createGameContext() {
    const keyHandlers = { keydown: [], keyup: [] };

    const windowStub = {
        addEventListener(type, fn) {
            if (keyHandlers[type]) keyHandlers[type].push(fn);
        },
    };

    const sandbox = {
        window: windowStub,
        document: {
            getElementById() { return null; },
        },
        performance: { now: () => Date.now() },
        requestAnimationFrame() { /* never auto-run the loop in tests */ },
        console,
        Math,
    };
    sandbox.globalThis = sandbox;

    const context = vm.createContext(sandbox);
    for (const rel of SCRIPTS) {
        const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        vm.runInContext(src, context, { filename: rel });
    }

    // Top-level const/class declarations in vm scripts live in the context's
    // global *lexical* scope — they are NOT properties of the sandbox object.
    // Copy the ones tests need onto the sandbox explicitly.
    vm.runInContext(`
        globalThis.__gameExports = {
            T, TILE_SIZE, GRAVITY, MARIO_SPEED, MARIO_ACCEL, MARIO_DECEL,
            MARIO_JUMP, MIN_JUMP_VELOCITY, MAX_FALL_SPEED, GOOMBA_SPEED,
            JUMP_BUFFER_FRAMES, COYOTE_TIME_FRAMES,
            Mario, Goomba, Mushroom, Coin, FlagPole, ScorePopup,
            TileMap, GameState, InputManager, Camera, GameLoop,
            LEVEL_GRID, ENTITY_SPAWNS, FLAG_POLE_DATA,
        };
    `, context);
    Object.assign(sandbox, sandbox.__gameExports);

    // Test helpers injected into the sandbox
    sandbox.__pressKey = (code) => {
        for (const fn of keyHandlers.keydown) fn({ code, preventDefault() {} });
    };
    sandbox.__releaseKey = (code) => {
        for (const fn of keyHandlers.keyup) fn({ code, preventDefault() {} });
    };
    sandbox.__T = sandbox.T;
    sandbox.__makeMap = (grid) => new sandbox.TileMap(grid);
    sandbox.__flatGround = (cols, groundRow = 9) => {
        const grid = [];
        for (let r = 0; r < 15; r++) {
            grid.push(new Array(cols).fill(sandbox.T.EMPTY));
        }
        grid[groundRow] = new Array(cols).fill(sandbox.T.GROUND);
        return grid;
    };

    return sandbox;
}

// ---- tiny test runner ----
let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
    try {
        fn();
        passed++;
        console.log(`  ok  ${name}`);
    } catch (err) {
        failed++;
        failures.push({ name, err });
        console.log(`FAIL  ${name}\n      ${err.message}`);
    }
}

function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'assertion failed');
}

function assertClose(actual, expected, tol, msg) {
    if (Math.abs(actual - expected) > tol) {
        throw new Error(`${msg || 'not close'}: expected ~${expected}, got ${actual}`);
    }
}

module.exports = { createGameContext, test, assert, assertClose, results: () => ({ passed, failed, failures }) };

// Run all test files when executed directly
if (require.main === module) {
    const testFiles = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).sort();
    for (const f of testFiles) {
        console.log(`\n== ${f} ==`);
        require(path.join(__dirname, f));
    }
    const { passed, failed } = module.exports.results();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed > 0 ? 1 : 0);
}