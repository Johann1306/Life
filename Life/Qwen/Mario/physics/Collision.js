// ============================================================
// Collision detection & resolution — entity vs tilemap + entity vs entity
// ============================================================

/** Strict-inequality AABB overlap test between two {x, y, w, h} boxes. */
function checkAABB(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x &&
           a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Move an entity by its velocity and resolve against solid tiles.
 *
 * This is the single movement + collision entry point for every
 * tile-colliding entity. The X pass runs first, then the Y pass, so an
 * entity sliding along the floor never clips into a wall corner.
 *
 * Walls block unconditionally — there is no "support beneath the feet"
 * exception, so entities walk off ledges and get stopped by walls alike.
 *
 * @param {object} entity  Entity with x, y, width, height, vx, vy, grounded.
 * @param {TileMap} tileMap
 * @returns {{hitWallLeft: boolean, hitWallRight: boolean,
 *            hitCeilingCols: number[], hitFloor: boolean}}
 */
function moveAndCollide(entity, tileMap) {
    entity.prevX = entity.x;
    entity.prevY = entity.y;

    const result = {
        hitWallLeft: false,
        hitWallRight: false,
        hitCeilingCols: [],
        hitFloor: false
    };

    // ---- X pass ----------------------------------------------------
    entity.x += entity.vx;

    if (entity.vx > 0) {
        const top    = Math.floor(entity.y / TILE_SIZE);
        const bottom = Math.floor((entity.y + entity.height - 1) / TILE_SIZE);
        const right  = Math.floor((entity.x + entity.width - 1) / TILE_SIZE);

        for (let row = top; row <= bottom; row++) {
            if (tileMap.isSolid(right, row)) {
                entity.x = right * TILE_SIZE - entity.width;
                entity.vx = 0;
                result.hitWallRight = true;
                break;
            }
        }
    } else if (entity.vx < 0) {
        const top    = Math.floor(entity.y / TILE_SIZE);
        const bottom = Math.floor((entity.y + entity.height - 1) / TILE_SIZE);
        const left   = Math.floor(entity.x / TILE_SIZE);

        for (let row = top; row <= bottom; row++) {
            if (tileMap.isSolid(left, row)) {
                entity.x = (left + 1) * TILE_SIZE;
                entity.vx = 0;
                result.hitWallLeft = true;
                break;
            }
        }
    }

    // ---- Y pass ----------------------------------------------------
    entity.y += entity.vy;

    if (entity.vy > 0) {
        const left  = Math.floor(entity.x / TILE_SIZE);
        const right = Math.floor((entity.x + entity.width - 1) / TILE_SIZE);
        const bottom = Math.floor((entity.y + entity.height - 1) / TILE_SIZE);

        for (let col = left; col <= right; col++) {
            if (tileMap.isSolid(col, bottom)) {
                entity.y = bottom * TILE_SIZE - entity.height;
                entity.vy = 0;
                entity.grounded = true;
                result.hitFloor = true;
                break;
            }
        }
    } else if (entity.vy < 0) {
        const left = Math.floor(entity.x / TILE_SIZE);
        const right = Math.floor((entity.x + entity.width - 1) / TILE_SIZE);
        const top  = Math.floor(entity.y / TILE_SIZE);

        for (let col = left; col <= right; col++) {
            if (tileMap.isSolid(col, top)) {
                entity.y = (top + 1) * TILE_SIZE;
                entity.vy = 0;
                entity.grounded = false;
                if (result.hitCeilingCols.indexOf(col) === -1) {
                    result.hitCeilingCols.push(col);
                }
            }
        }
        result.hitCeilingCols.sort(function (a, b) { return a - b; });
    } else {
        // vy === 0: grounded iff a solid tile sits directly beneath the feet.
        // The feet line (y + height) is exactly a tile boundary when standing,
        // so the support row is one below the bottom-most overlapped row.
        const supportRow = Math.floor((entity.y + entity.height - 1) / TILE_SIZE) + 1;
        const left  = Math.floor(entity.x / TILE_SIZE);
        const right = Math.floor((entity.x + entity.width - 1) / TILE_SIZE);
        let supported = false;

        for (let col = left; col <= right && !supported; col++) {
            if (tileMap.isSolid(col, supportRow)) supported = true;
        }
        entity.grounded = supported;
    }

    return result;
}

/** Determine collision side between two entities. */
function getCollisionSide(a, b) {
    const overlapL = (a.x + a.w) - b.x;
    const overlapR = (b.x + b.w) - a.x;
    const overlapT = (a.y + a.h) - b.y;
    const overlapB = (b.y + b.h) - a.y;
    const minX = Math.min(overlapL, overlapR);
    const minY = Math.min(overlapT, overlapB);
    if (minX < minY) return overlapL < overlapR ? 'right' : 'left';
    return overlapT < overlapB ? 'bottom' : 'top';
}