// ============================================================
// Mushroom — power-up emerging from question block
// ============================================================

class Mushroom extends Entity {
    constructor(x, y) {
        super(x, y, 28, 32, 'mushroom');
        this.vx = MUSHROOM_SPEED;
        this.vy = -2;
        this.emerging = true;
        this.startY = y;
    }

    update(tileMap) {
        if (this.emerging) {
            this.y += this.vy;
            if (this.y <= this.startY - TILE_SIZE) {
                this.emerging = false;
                this.vy = 0;
            }
            return;
        }

        // Gravity only when airborne (same pattern as Goomba/Mario:
        // resting entities keep vy=0 and the vy===0 support check holds them).
        if (!this.grounded) {
            this.vy += GRAVITY;
            if (this.vy > MAX_FALL_SPEED) this.vy = MAX_FALL_SPEED;
        } else {
            this.vy = 0;
        }

        const preVx = this.vx; // moveAndCollide zeroes vx on a wall hit
        const result = moveAndCollide(this, tileMap);
        if (result.hitWallLeft || result.hitWallRight) this.vx = -preVx; // bounce off wall
        this.grounded = result.hitFloor;

        if (this.y > GAME_HEIGHT + TILE_SIZE) this.alive = false;
    }
}
