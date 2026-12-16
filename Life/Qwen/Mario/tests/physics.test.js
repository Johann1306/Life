// ============================================================
// Physics / movement tests — run headlessly under Node
// ============================================================

const { createGameContext, test, assert, assertClose } = require('./harness');

function fresh() {
    const sb = createGameContext();
    return sb;
}

/** Simulate one logic frame the way GameLoop does. */
function step(sb, input, mario, tileMap) {
    mario.update(input, tileMap);
    input.resetFrame();
}

test('Mario walks on flat ground and stays grounded', () => {
    const sb = fresh();
    const tileMap = sb.__makeMap(sb.__flatGround(50));
    const mario = new sb.Mario(64, 288 - 32);
    const input = new sb.InputManager();

    sb.__pressKey('ArrowRight');
    for (let i = 0; i < 120; i++) step(sb, input, mario, tileMap);
    sb.__releaseKey('ArrowRight');

    assert(mario.grounded, 'should be grounded');
    assertClose(mario.y, 288 - 32, 0.001, 'y should stay on ground surface');
    assert(mario.x > 64, 'should have moved right');
    assert(mario.vx <= sb.MARIO_SPEED + 0.001, 'vx clamped to MARIO_SPEED');
});

test('full-hold jump apex clears 3 tiles of height', () => {
    const sb = fresh();
    const tileMap = sb.__makeMap(sb.__flatGround(50));
    const mario = new sb.Mario(200, 288 - 32);
    const input = new sb.InputManager();

    let minY = mario.y;
    sb.__pressKey('Space');
    for (let i = 0; i < 60; i++) {
        step(sb, input, mario, tileMap);
        minY = Math.min(minY, mario.y);
    }
    sb.__releaseKey('Space');

    // Ground surface at y=288; a 3-tile-high platform top is at y=192.
    // Full jump apex (v^2/2g = 10.5^2/1 = ~110px) must put feet above it.
    assert(mario.grounded, 'should land back on ground');
    assert(minY + mario.height < 192, `apex feet (${minY + mario.height}) should be above platform top (192)`);
});

test('tapped jump is lower than full-hold jump (variable jump height)', () => {
    function apexHold(frames) {
        const sb = fresh();
        const tileMap = sb.__makeMap(sb.__flatGround(50));
        const mario = new sb.Mario(200, 288 - 32);
        const input = new sb.InputManager();
        let minY = mario.y;
        sb.__pressKey('Space');
        for (let i = 0; i < frames; i++) {
            if (i === 3) sb.__releaseKey('Space'); // release early
            step(sb, input, mario, tileMap);
            minY = Math.min(minY, mario.y);
        }
        sb.__releaseKey('Space');
        return minY;
    }
    const tapped = apexHold(40);
    const held = apexHold(40);
    // recompute held with key kept down
    const sb = fresh();
    const tileMap = sb.__makeMap(sb.__flatGround(50));
    const mario = new sb.Mario(200, 288 - 32);
    const input = new sb.InputManager();
    let heldMin = mario.y;
    sb.__pressKey('Space');
    for (let i = 0; i < 40; i++) { step(sb, input, mario, tileMap); heldMin = Math.min(heldMin, mario.y); }
    sb.__releaseKey('Space');

    assert(tapped > heldMin, `tapped apex (${tapped}) should be lower than held apex (${heldMin})`);
});

test('walls block unconditionally — no walk-through when unsupported (old resolveX hack)', () => {
    const sb = fresh();
    // Ground row 9 with a pit, and a solid wall column rising from the pit edge.
    const grid = sb.__flatGround(50);
    for (let c = 10; c <= 13; c++) grid[9][c] = sb.T.EMPTY; // pit
    for (let r = 6; r <= 9; r++) grid[r][15] = sb.T.HARD_BLOCK; // wall at col 15
    const tileMap = sb.__makeMap(grid);
    const mario = new sb.Mario(14 * 32, 288 - 32); // on solid ground, right of the pit
    const input = new sb.InputManager();

    sb.__pressKey('ArrowRight');
    for (let i = 0; i < 60; i++) step(sb, input, mario, tileMap);
    sb.__releaseKey('ArrowRight');

    // Mario must not be inside/past the wall column
    assert(mario.x + mario.width <= 15 * 32 + 0.001,
        `mario right edge (${mario.x + mario.width}) must not pass wall left edge (${15 * 32})`);
});

test('walking off a ledge makes Mario fall', () => {
    const sb = fresh();
    const grid = sb.__flatGround(50);
    // carve a pit at cols 10-13
    for (let c = 10; c <= 13; c++) grid[9][c] = sb.T.EMPTY;
    const tileMap = sb.__makeMap(grid);
    const mario = new sb.Mario(10 * 32 - 60, 288 - 32);
    const input = new sb.InputManager();

    sb.__pressKey('ArrowRight');
    let fell = false;
    for (let i = 0; i < 120; i++) {
        step(sb, input, mario, tileMap);
        if (!mario.grounded && mario.vy > 0) { fell = true; break; }
    }
    sb.__releaseKey('ArrowRight');
    assert(fell, 'mario should fall into the pit');
});

test('no rebound bounce: air jump press does not auto-fire long after landing', () => {
    const sb = fresh();
    const tileMap = sb.__makeMap(sb.__flatGround(50));
    const mario = new sb.Mario(200, 288 - 32);
    const input = new sb.InputManager();

    // Jump, then press jump again mid-air; buffer must expire before landing.
    sb.__pressKey('Space');
    for (let i = 0; i < 10; i++) step(sb, input, mario, tileMap);
    sb.__releaseKey('Space');
    sb.__pressKey('Space'); // press mid-air
    sb.__releaseKey('Space');
    // Let him land and settle for well beyond the buffer window
    for (let i = 0; i < 60; i++) step(sb, input, mario, tileMap);

    assert(mario.grounded, 'should be grounded');
    // After landing he must stay put (vy stays 0, y on surface) for several frames
    const yAfter = mario.y;
    for (let i = 0; i < 10; i++) step(sb, input, mario, tileMap);
    assertClose(mario.y, yAfter, 0.001, 'no bounce after landing');
});

test('jump buffer: press slightly before landing triggers a jump on landing', () => {
    const sb = fresh();
    const tileMap = sb.__makeMap(sb.__flatGround(50));
    const mario = new sb.Mario(200, 288 - 32);
    const input = new sb.InputManager();

    // Put mario airborne falling, press jump 2 frames before landing
    mario.grounded = false;
    mario.y = 288 - 32 - 4; // 4px above ground, falling
    mario.vy = 3;
    let jumpedAfterLanding = false;
    let wasAirborne = true;
    for (let i = 0; i < 30; i++) {
        if (wasAirborne && mario.grounded) wasAirborne = false;
        if (i === 0) sb.__pressKey('Space');
        step(sb, input, mario, tileMap);
        if (i > 1 && !mario.grounded && mario.vy < 0) { jumpedAfterLanding = true; break; }
    }
    sb.__releaseKey('Space');
    assert(jumpedAfterLanding, 'buffered press should produce a jump right after landing');
});

test('goomba bounces off walls', () => {
    const sb = fresh();
    const grid = sb.__flatGround(50);
    for (let r = 6; r <= 9; r++) grid[r][20] = sb.T.HARD_BLOCK;
    const tileMap = sb.__makeMap(grid);
    const goomba = new sb.Goomba(20 * 32 - 40, 288 - 28);
    goomba.vx = sb.GOOMBA_SPEED; // walk toward the wall (default direction walks away)
    const startVx = goomba.vx;

    let reversed = false;
    for (let i = 0; i < 240; i++) {
        goomba.update(tileMap);
        if (goomba.vx !== startVx) { reversed = true; break; }
    }
    assert(reversed, 'goomba should reverse vx on wall hit');
    assert(goomba.x + goomba.width <= 20 * 32 + 0.001, 'goomba should not pass through wall');
});

test('goomba does not walk off ledges', () => {
    const sb = fresh();
    const grid = sb.__flatGround(50);
    for (let c = 10; c <= 13; c++) grid[9][c] = sb.T.EMPTY; // pit
    const tileMap = sb.__makeMap(grid);
    const goomba = new sb.Goomba(14 * 32, 288 - 28); // on solid ground next to the pit; walks toward it, edge detect turns it

    for (let i = 0; i < 300; i++) goomba.update(tileMap);
    assert(goomba.grounded, 'goomba should remain grounded (edge detection keeps it on solid ground)');
    assert(goomba.y <= 288 - 28 + 0.001, 'goomba should not fall into the pit');
});

test('falling respects terminal velocity', () => {
    const sb = fresh();
    const tileMap = sb.__makeMap(sb.__flatGround(50));
    const mario = new sb.Mario(200, 0);
    mario.grounded = false;
    let maxVy = 0;
    for (let i = 0; i < 60; i++) {
        mario.update(new sb.InputManager(), tileMap);
        maxVy = Math.max(maxVy, mario.vy);
        if (mario.grounded) break;
    }
    assert(maxVy <= sb.MAX_FALL_SPEED + 0.001, `vy (${maxVy}) should be clamped to MAX_FALL_SPEED (${sb.MAX_FALL_SPEED})`);
});

test('stomp detection uses previous-frame position: falling on a goomba squishes it', () => {
    const sb = fresh();
    const state = new sb.GameState();
    state.state = 'playing';
    const mario = new sb.Mario(100, 100);
    const goomba = new sb.Goomba(100, 200);

    // Mario falling onto goomba from above
    mario.vy = 5;
    mario.prevY = mario.y;
    mario.y = goomba.y - mario.height + 4; // feet just inside goomba top
    state.handleMarioVsGoomba(mario, goomba);

    assert(goomba.squished, 'goomba should be squished by a stomp');
    assert(mario.vy < 0, 'mario should bounce off the stomp');
});

test('side collision with goomba kills small mario', () => {
    const sb = fresh();
    const state = new sb.GameState();
    state.state = 'playing';
    const mario = new sb.Mario(100, 200);
    const goomba = new sb.Goomba(120, 200);

    mario.vy = 0;
    mario.prevY = mario.y; // no vertical advantage → not a stomp
    state.handleMarioVsGoomba(mario, goomba);

    assert(mario.dead, 'small mario should die on side contact');
    assert(state.state === 'dead', 'game state should be dead');
});

test('mario is clamped at the right level edge', () => {
    const sb = fresh();
    const tileMap = sb.__makeMap(sb.__flatGround(20));
    const mario = new sb.Mario(20 * 32 - 40, 288 - 32);
    const input = new sb.InputManager();

    sb.__pressKey('ArrowRight');
    for (let i = 0; i < 300; i++) step(sb, input, mario, tileMap);
    sb.__releaseKey('ArrowRight');

    assert(mario.x + mario.width <= 20 * 32 + 0.001,
        `mario (${mario.x}) should be clamped at level right edge (${20 * 32})`);
});

test('ceiling hit reports the hit tile column', () => {
    const sb = fresh();
    const grid = sb.__flatGround(50);
    for (let c = 6; c <= 8; c++) grid[5][c] = sb.T.BRICK; // ceiling above ground
    const tileMap = sb.__makeMap(grid);
    const mario = new sb.Mario(6 * 32 + 4, 288 - 32);
    const input = new sb.InputManager();

    let sawCeiling = false;
    sb.__pressKey('Space');
    for (let i = 0; i < 40; i++) {
        step(sb, input, mario, tileMap);
        if (mario.ceilingHitCols && mario.ceilingHitCols.length > 0) {
            sawCeiling = true;
            assert(mario.ceilingHitCols.includes(6) || mario.ceilingHitCols.includes(7) || mario.ceilingHitCols.includes(8),
                'ceilingHitCols should name a brick column');
            break;
        }
    }
    sb.__releaseKey('Space');
    assert(sawCeiling, 'jumping into a brick ceiling should report ceilingHitCols');
});

test('mushroom walks, bounces off walls and lands on ground', () => {
    const sb = fresh();
    const grid = sb.__flatGround(50);
    for (let r = 6; r <= 9; r++) grid[r][20] = sb.T.HARD_BLOCK;
    const tileMap = sb.__makeMap(grid);
    const mush = new sb.Mushroom(20 * 32 - 60, 288 - 32);

    for (let i = 0; i < 300; i++) mush.update(tileMap);

    assert(mush.alive, 'mushroom should still be alive on flat ground');
    assert(mush.y <= 288 - 32 + 0.001, 'mushroom should rest on the ground');
    assert(mush.x + mush.width <= 20 * 32 + 0.001, 'mushroom should not pass through the wall');
});