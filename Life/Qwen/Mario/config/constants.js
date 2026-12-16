// ============================================================
// Game Constants — single source of truth for all numeric values
// ============================================================

const TILE_SIZE = 32;
const GRAVITY = 0.5;
const MARIO_SPEED = 3;
const MARIO_ACCEL = 0.2;
const MARIO_DECEL = 0.15;
const MARIO_JUMP = -10.5;
const MIN_JUMP_VELOCITY = -3;
const MAX_FALL_SPEED = 7;
const GOOMBA_SPEED = 1;
const COIN_ANIM_DURATION = 20;
const MUSHROOM_SPEED = 1.5;
const GAME_WIDTH = 800;
const GAME_HEIGHT = 480;
const LEVEL_WIDTH_TILES = 220;
const LEVEL_HEIGHT_TILES = 15;
const INVINCIBLE_FRAMES = 60;
const STOMP_SCORE = 100;
const COIN_SCORE = 200;
const MUSHROOM_SCORE = 1000;
const FLAG_SCORE = 100;
const GOOMBA_SQUISH_DURATION = 30;
const JUMP_BUFFER_FRAMES = 6;   // logic frames a jump press stays valid after being pressed
const COYOTE_TIME_FRAMES = 5;   // logic frames after leaving a ledge where a jump is still allowed
