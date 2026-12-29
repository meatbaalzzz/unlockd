import { AT, RAM_SIZE } from "./ram";
import { CHEST_X, FIRE_X, groundAt, HERO, PIT, START_X, W, WALL_X, WATER } from "./world";

export interface Input { left: boolean; right: boolean; jump: boolean }

const SPEED = 1.35;
const GRAVITY = 0.22;
const LEAP = 3.35;
const HALF = 3;

/** A one-screen platformer. No clock and no canvas: call `step` sixty times a second. */
export class Game {
  readonly ram = new Uint8Array(RAM_SIZE);
  x = START_X;
  y = groundAt(START_X);
  flip = false;
  pose: keyof typeof HERO = "idle";
  chest = false;
  wall = 0;
  tick = 0;

  #vy = 0;
  #grounded = true;
  #held = false;
  #still = 0;
  #out = 0;
  #pushing = false;
  #dives = 0;
  #falls = 0;
  #fire = 0;
  #safe = START_X;

  step(input: Input): void {
    this.tick++;
    if (this.#out > 0) this.#recover();
    else this.#move(input);
    this.#write();
  }

  #recover(): void {
    this.pose = "down";
    if (this.y > WATER.top && this.x > WATER.from && this.x < WATER.to) this.y = Math.min(123, this.y + 0.12);
    if (--this.#out > 0) return;
    this.x = this.#safe;
    this.y = groundAt(this.x);
    this.#vy = 0;
    this.#grounded = true;
    this.pose = "idle";
  }

  #move(input: Input): void {
    const dir = Number(input.right) - Number(input.left);
    if (dir) this.flip = dir < 0;

    if (input.jump && !this.#held && this.#grounded) {
      this.#vy = -LEAP;
      this.#grounded = false;
    }
    if (!input.jump && this.#vy < -1.4) this.#vy = -1.4; // let go early, jump lower
    this.#held = input.jump;

    const next = Math.min(W - 6, Math.max(6, this.x + dir * SPEED));
    const lead = next + dir * HALF;
    const opened = this.wall >= 3;
    const limit = opened ? WALL_X + 12 : WALL_X;
    const blocked = groundAt(lead) < this.y - 2 || lead >= limit;
    if (!blocked) this.x = next;
    const pushing = dir > 0 && !opened && lead >= WALL_X;
    if (pushing && !this.#pushing) this.wall = Math.min(3, this.wall + 1);
    this.#pushing = pushing;

    this.#vy = Math.min(4, this.#vy + GRAVITY);
    this.y += this.#vy;
    // Two feet, so standing on an edge holds.
    const floor = Math.min(groundAt(this.x - 2), groundAt(this.x + 2));
    if (this.y >= floor && this.#vy >= 0) {
      this.y = floor;
      this.#vy = 0;
      this.#grounded = true;
    } else if (this.y < floor - 1) this.#grounded = false;

    const over = (hole: { from: number; to: number }) => this.x > hole.from + 1 && this.x < hole.to - 1;
    if (over(WATER) && this.y > WATER.top + 6) {
      this.#dives++;
      this.#fall(WATER.from - 12);
      return;
    }
    if (over(PIT) && this.y >= PIT.floor - 3) {
      this.#falls++;
      this.#fall(PIT.from - 14);
      return;
    }
    if (!this.chest && Math.abs(this.x - CHEST_X) < 14 && this.#grounded) this.chest = true;

    this.#still = dir || !this.#grounded ? 0 : this.#still + 1;
    const near = Math.abs(this.x - FIRE_X) < 26;
    const sitting = near && this.#still > 30;
    if (sitting) this.#fire = Math.min(180, this.#fire + 1);
    this.pose = !this.#grounded ? "air" : dir ? (Math.floor(this.tick / 6) % 2 ? "runA" : "runB") : sitting ? "sit" : "idle";
  }

  #fall(back: number): void {
    this.#out = 66;
    this.#safe = back;
    this.pose = "down";
  }

  #write(): void {
    const { ram } = this;
    const x = Math.round(this.x);
    ram[AT.frame] = this.tick & 255;
    ram[AT.frame + 1] = (this.tick >> 8) & 255;
    ram[AT.x] = x & 255;
    ram[AT.x + 1] = x >> 8;
    ram[AT.y] = Math.round(this.y);
    ram[AT.state] = this.pose === "idle" ? 0 : this.pose === "air" ? 2 : this.pose === "sit" ? 3 : this.pose === "down" ? 4 : 1;
    ram[AT.dives] = this.#dives & 255;
    ram[AT.chest] = Number(this.chest);
    ram[AT.fire] = this.#fire;
    ram[AT.wall] = this.wall;
    ram[AT.falls] = this.#falls & 255;
  }
}

/** The opening run: over the water, up to the chest, stop. */
export function demo(game: Game): Input {
  return {
    left: false,
    right: !game.chest,
    jump: game.x > WATER.from - 9 && game.x < WATER.from + 12,
  };
}
