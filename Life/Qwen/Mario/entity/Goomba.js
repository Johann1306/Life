// ============================================================
// Goomba — enemy: patrol, edge detection, squishable
// ============================================================

class Goomba extends Entity {
    constructor(x, y) {
        super(x, y, 28, 28, 'goomba');
        this.vx = -GOOMBA_SPEED;
        this.animFrame = 0;
        this.animTimer = 0;
        this.squishTimer = 0;
        this.squished = false;
    }

    update(tileMap) {
        if (this.squished) {
            this.squishTimer--;
            if (this.squishTimer <= 0) this.alive = false;
            return;
        }

        // Edge detection BEFORE moving: if the tile ahead of the leading foot
        // has no floor beneath it, turn around so we never walk off a ledge.
        const footCol = Math.floor((this.vx > 0 ? this.x + this.width : this.x) / TILE_SIZE);
        const belowRow = Math.floor((this.y + this.height) / TILE_SIZE);
        if (!tileMap.isSolid(footCol, belowRow)) {
            this.vx = -this.vx;
        }

        // Gravity (only when airborne)
        if (!this.grounded) {
            this.vy += GRAVITY;
            if (this.vy > MAX_FALL_SPEED) this.vy = MAX_FALL_SPEED;
        } else {
            this.vy = 0;
        }

        // Move + resolve tile collisions (X first, then Y)
        const result = moveAndCollide(this, tileMap);
        this.grounded = result.hitFloor || this.grounded;

        // Reverse direction on wall hit
        if (result.hitWallRight) this.vx = -GOOMBA_SPEED;
        else if (result.hitWallLeft) this.vx = GOOMBA_SPEED;

        // Animation
        this.animTimer++;
        if (this.animTimer >= 10) { this.animTimer = 0; this.animFrame = (this.animFrame + 1) % 2; }
    }

    stomp() {
        this.squished = true;
        this.squishTimer = GOOMBA_SQUISH_DURATION;
        this.vy = -3;
        this.vx = 0;
    }
}
