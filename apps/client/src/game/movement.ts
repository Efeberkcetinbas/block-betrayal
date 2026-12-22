/**
 * Local player movement: fixed-tick input sampling, client-side prediction and server
 * reconciliation. The client never tells the server where it is — it only sends inputs.
 * The server answers with its authoritative snapshot (+ last applied input sequence);
 * we rewind to it and replay the inputs it has not processed yet.
 */
import {
  C2S,
  MOVE_CONFIG,
  TICK_MS,
  initialMoveState,
  rulesForInput,
  stepMovement,
  type PowerId,
  type MoveInput,
  type MoveRules,
  type MoveSnapshot,
  type MoveState,
} from '@bb/shared';
import { viewState } from '../three/coords';

export interface MoveSink {
  send(event: string, payload: unknown): void;
}

type Dir = 'up' | 'down' | 'left' | 'right';

class MovementController {
  active = false;
  round = 0;
  state: MoveState = initialMoveState(0, 0);
  private prev: MoveState = this.state;
  private lastTick = 0;
  private nextTickAt = 0;
  private seq = 0;
  private pending: MoveInput[] = [];
  private outbox: MoveInput[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private rules: MoveRules | null = null;
  private sink: MoveSink | null = null;
  /** Visual-only correction offset that decays smoothly after a reconciliation. */
  private errX = 0;
  private errY = 0;
  private stepPhase = 0;
  readonly keys = new Set<Dir>();
  joystick = { x: 0, y: 0 };
  sprintHeld = false;
  onStep: (() => void) | null = null;
  /** Fired once when a sprint burst starts (local feedback only). */
  onSprintStart: (() => void) | null = null;
  /** Fired once per press when sprint is held but stamina is empty (HUD + sound feedback). */
  onSprintDenied: (() => void) | null = null;
  /** Local time of the last denied sprint attempt (HUD flash). */
  sprintDeniedAt = 0;
  private deniedThisPress = false;
  corrections = 0;
  /**
   * P15 Power-Up: my activation this round (the first input it applies to). The same deterministic window the server
   * uses, so prediction and server agree; if the server refused it, its snapshot corrects me as usual.
   */
  power: { id: PowerId; fromSeq: number } | null = null;
  /** The next input number (a power activation names it). */
  get nextSeq() {
    return this.seq + 1;
  }

  start(round: number, x: number, y: number, rules: MoveRules, sink: MoveSink) {
    if (this.active && this.round === round) return;
    this.stop();
    this.active = true;
    this.round = round;
    this.rules = rules;
    this.sink = sink;
    this.power = null;
    this.state = initialMoveState(x, y, rules.staminaMax);
    this.prev = this.state;
    this.pending = [];
    this.outbox = [];
    this.errX = this.errY = 0;
    this.lastTick = performance.now();
    this.nextTickAt = this.lastTick + TICK_MS;
    // Fixed-step accumulator: even if the browser fires the interval late (busy main thread),
    // we run exactly as many ticks as real time allows, so speed never depends on frame rate.
    this.timer = setInterval(() => this.pump(), TICK_MS / 2);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.active) this.flush();
    this.active = false;
  }

  /** Authoritative state from the server for THIS player only. */
  onSnapshot(snap: MoveSnapshot) {
    // A resumed session continues numbering after what the server already applied.
    this.seq = Math.max(this.seq, snap.seq);
    if (!this.active || snap.round !== this.round || !this.rules) return;
    const before = this.state;
    let s: MoveState = {
      x: snap.x,
      y: snap.y,
      vx: snap.vx,
      vy: snap.vy,
      stamina: snap.stamina,
      regenDelay: snap.regenDelay,
      sprinting: snap.sprinting,
      fallen: snap.fallen,
    };
    this.pending = this.pending.filter((i) => i.s > snap.seq);
    for (const input of this.pending) s = stepMovement(s, input, rulesForInput(this.rules, this.power, input.s));
    const dx = before.x - s.x;
    const dy = before.y - s.y;
    if (dx * dx + dy * dy > 1e-6) {
      this.corrections++;
      this.errX += dx;
      this.errY += dy;
    }
    this.prev = { ...this.prev, x: this.prev.x - dx, y: this.prev.y - dy };
    this.state = s;
  }

  /** Camera-relative input → direction in board axes. */
  private sampleInput(): MoveInput {
    const f = viewState.forward;
    const fl = Math.hypot(f.x, f.z) || 1;
    const fx = f.x / fl;
    const fz = f.z / fl;
    const rx = -fz;
    const rz = fx;
    let ax = 0;
    let ay = 0;
    const k = this.keys;
    const fwd = (k.has('up') ? 1 : 0) - (k.has('down') ? 1 : 0) - this.joystick.y;
    const side = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0) + this.joystick.x;
    ax = fx * fwd + rx * side;
    ay = fz * fwd + rz * side;
    const len = Math.hypot(ax, ay);
    if (len > 1) {
      ax /= len;
      ay /= len;
    }
    const clamp = (v: number) => Math.max(-1, Math.min(1, Math.round(v * 1000) / 1000));
    return { s: ++this.seq, x: clamp(ax), y: clamp(ay), r: this.sprintHeld };
  }

  private pump() {
    const now = performance.now();
    let n = 0;
    while (now >= this.nextTickAt && n < 5) {
      this.tick();
      this.nextTickAt += TICK_MS;
      n++;
    }
    // Far behind (tab was in the background): skip instead of bursting.
    if (now - this.nextTickAt > TICK_MS * 5) this.nextTickAt = now + TICK_MS;
  }

  private tick() {
    if (!this.active || !this.rules || this.state.fallen) return;
    const input = this.sampleInput();
    this.prev = this.state;
    this.state = stepMovement(this.state, input, rulesForInput(this.rules, this.power, input.s));
    if (this.state.sprinting && !this.prev.sprinting) this.onSprintStart?.();
    const moving = input.x !== 0 || input.y !== 0;
    if (!this.sprintHeld) this.deniedThisPress = false;
    else if (moving && !this.state.sprinting && this.rules.sprintEnabled && !this.deniedThisPress) {
      this.deniedThisPress = true;
      this.sprintDeniedAt = performance.now();
      this.onSprintDenied?.();
    }
    this.lastTick = performance.now();
    this.pending.push(input);
    this.outbox.push(input);
    if (this.pending.length > 200) this.pending.shift();
    if (this.outbox.length >= 2 || this.state.fallen) this.flush();
    // Footstep cadence for the local player only (others are silent and invisible).
    const speed = Math.hypot(this.state.vx, this.state.vy);
    this.stepPhase += speed * (TICK_MS / 1000) * 1.6;
    if (this.stepPhase >= 1) {
      this.stepPhase -= 1;
      this.onStep?.();
    }
  }

  private flush() {
    if (!this.outbox.length || !this.sink) return;
    const inputs = this.outbox.splice(0, MOVE_CONFIG.maxInputsPerMessage);
    this.sink.send(C2S.moveInput, { round: this.round, inputs });
  }

  /** Smoothly interpolated position for rendering (between fixed ticks). */
  renderState(): { x: number; y: number; vx: number; vy: number; sprinting: boolean; fallen: boolean } {
    const a = Math.min(1, (performance.now() - this.lastTick) / TICK_MS);
    this.errX *= 0.85;
    this.errY *= 0.85;
    return {
      x: this.prev.x + (this.state.x - this.prev.x) * a + this.errX,
      y: this.prev.y + (this.state.y - this.prev.y) * a + this.errY,
      vx: this.state.vx,
      vy: this.state.vy,
      sprinting: this.state.sprinting,
      fallen: this.state.fallen,
    };
  }

  releaseAll() {
    this.keys.clear();
    this.joystick = { x: 0, y: 0 };
    this.sprintHeld = false;
  }
}

export const movement = new MovementController();
