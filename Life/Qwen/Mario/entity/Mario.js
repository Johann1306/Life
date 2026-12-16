// ============================================================
// Mario — player character: movement, jumping, animations
// ============================================================

class Mario extends Entity {
    constructor(x, y) {
        super(x, y, 24, 32, 'mario');
        this.facing = 'right';
        this.state = 'small';          // small | large | invincible
        this.animFrame = 0;
        this.animTimer = 0;
        this.invincibleTimer = 0;
        this.dead = false;
        this.winAnim = false;
        this.winX = 0;
        this.score = 0;
        this.coins = 0;
        this.lives = 3;
        this.isMoving = false;          // for idle vs walk animation
        this.idleTimer = 0;             // for idle breathing
        this.jumpBuffer = 0;            // frames remaining on a buffered jump press
        this.coyoteTime = 0;            // frames remaining of coyote time after leaving a ledge
        this.ceilingHitCols = [];       // tile columns hit by the head this frame
    }

    update(input, tileMap) {
        if (this.dead || this.winAnim) return this._winWalk();

        // Horizontal movement
        if (input.isPressed(ACTION_NAMES.LEFT)) {
            this.vx -= MARIO_ACCEL;
            this.facing = 'left';
        } else if (input.isPressed(ACTION_NAMES.RIGHT)) {
            this.vx += MARIO_ACCEL;
            this.facing = 'right';
        } else {
            if (this.vx > 0) this.vx = Math.max(0, this.vx - MARIO_DECEL);
            else if (this.vx < 0) this.vx = Math.min(0, this.vx + MARIO_DECEL);
        }
        if (Math.abs(this.vx) > MARIO_SPEED) this.vx = Math.sign(this.vx) * MARIO_SPEED;

        // Gravity (only when airborne — grounded entities get vy=0 from moveAndCollide)
        if (!this.grounded) {
            this.vy += GRAVITY;
            if (this.vy > MAX_FALL_SPEED) this.vy = MAX_FALL_SPEED;
        } else {
            this.vy = 0;
        }

        // Jump buffer: a press stays valid for JUMP_BUFFER_FRAMES, so pressing
        // slightly before landing still jumps on touchdown — but a press made
        // long before landing expires in mid-air and causes no "rebound" bounce.
        if (input.consumeJump()) {
            this.jumpBuffer = JUMP_BUFFER_FRAMES;
        } else if (this.jumpBuffer > 0) {
            this.jumpBuffer--;
        }

        // Coyote time: a jump is still allowed for a few frames after walking
        // off a ledge.
        if (this.grounded) {
            this.coyoteTime = COYOTE_TIME_FRAMES;
        } else if (this.coyoteTime > 0) {
            this.coyoteTime--;
        }

        if (this.jumpBuffer > 0 && (this.grounded || this.coyoteTime > 0)) {
            this.vy = MARIO_JUMP;
            this.grounded = false;
            this.jumpBuffer = 0;
            this.coyoteTime = 0;
        }

        // Variable jump height (cut short on release)
        if (!input.isPressed(ACTION_NAMES.JUMP) && this.vy < MIN_JUMP_VELOCITY) {
            this.vy = MIN_JUMP_VELOCITY;
        }

        // Move + resolve tile collisions in one pass (X first, then Y)
        const result = moveAndCollide(this, tileMap);
        this.ceilingHitCols = result.hitCeilingCols;

        // Clamp to level bounds
        const maxX = tileMap.cols * TILE_SIZE - this.width;
        if (this.x < 0) { this.x = 0; this.vx = 0; }
        if (this.x > maxX) { this.x = maxX; this.vx = 0; }
        if (this.y > GAME_HEIGHT + TILE_SIZE * 2) this.dead = true;

        // Animation
        this.animTimer++;
        if (this.animTimer >= 10) { this.animTimer = 0; this.animFrame++; }
        this.isMoving = Math.abs(this.vx) > 0.5;
        this.idleTimer++;
        if (this.state === 'invincible') {
            this.invincibleTimer--;
            if (this.invincibleTimer <= 0) this.state = 'large';
        }
    }

    _winWalk() {
        if (this.winAnim) {
            if (!this._winPhase) this._winPhase = 0;
            if (this._winPhase === 0) {
                // Slide down pole handled by GameLoop
            } else if (this._winPhase === 1) {
                this.x += 2;
                this.grounded = true;
            }
        }
    }

    die()       { this.dead = true; }
    stompFromBelow() { this.vy = MARIO_JUMP * 0.6; }
}
