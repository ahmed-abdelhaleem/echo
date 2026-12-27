import { Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import type { Person } from '../../character/person';
import type { Rect } from '../../open/types';
import type { Loan, Moment, MomentStage } from '../../play/moment';
import { painted } from '../../world/models';
import { bump, ease, swing } from './body';
import type { StoryContext } from './kit';

const R = 0.11;
const G = 9.81;

/** A goal mouth facing -Z: posts at x ± half on the line z, a net `depth` behind it, the bar at `bar`. */
export interface Goal { x: number; z: number; half: number; depth: number; bar: number }

/** Where a ball is played, as the ball itself needs it. */
export interface Pitch {
  /** The ball stays inside: it comes back off these edges. */
  area: Rect;
  goal: Goal | null;
  /** Round water the ball goes round, never in. */
  ponds: readonly { x: number; z: number; r: number }[];
}

/** What one place's football needs. All of it is the place's own: there are no defaults. */
export interface BallOptions extends Pitch {
  /** Where the ball lies at the start and after a reset. */
  home: { x: number; z: number };
  ground(x: number, z: number): number;
  /** How the moment is listed, and in which stretches it can be met. */
  moment: Pick<Moment, 'id' | 'title' | 'notice' | 'beats'>;
}

export interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; spinX: number; spinZ: number }

/**
 * One step of the ball: gravity, a bounce that loses more on grass than on a hard kick,
 * rolling friction, the pitch's edges and its pond, the goal frame and the net. Returns
 * what it touched so the right sound can play: 'net', 'post', 'ground' or null.
 */
export function roll(b: Ball, dt: number, floor: number, o: Pitch, solid?: (b: Ball) => boolean): 'net' | 'post' | 'ground' | null {
  let hit: 'net' | 'post' | 'ground' | null = null;
  b.vy -= G * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  if (b.y < floor + R) {
    b.y = floor + R;
    if (b.vy < -1.2) hit = 'ground';
    b.vy = b.vy < -0.6 ? -b.vy * 0.55 : 0;
  }
  // On the grass it rolls to a stop; in the air it barely slows.
  const onGround = b.y < floor + R + 0.01;
  const k = Math.exp(-(onGround ? 1.1 : 0.05) * dt);
  b.vx *= k;
  b.vz *= k;
  if (onGround && Math.hypot(b.vx, b.vz) < 0.08) { b.vx = 0; b.vz = 0; }
  // The goal: inside the mouth the net catches it; the posts and bar knock it back.
  const GOAL = o.goal;
  const AREA = o.area;
  const gx = GOAL ? b.x - GOAL.x : 0;
  if (GOAL && Math.abs(gx) < GOAL.half + R && b.z > GOAL.z - R && b.z < GOAL.z + GOAL.depth + R) {
    const inside = Math.abs(gx) < GOAL.half - R && b.y < GOAL.bar - R;
    if (inside && b.z > GOAL.z + GOAL.depth - R) { b.z = GOAL.z + GOAL.depth - R; b.vz *= -0.04; b.vx *= 0.3; b.vy *= 0.3; hit = 'net'; }
    else if (!inside && b.z < GOAL.z + 0.15 && b.vz > 0 && b.y < GOAL.bar + R) {
      // Off the frame: back into play.
      b.z = GOAL.z - R; b.vz *= -0.6; hit = 'post';
    } else if (!inside && b.z >= GOAL.z + 0.15) {
      // Behind the goal from the side or over the bar: the net's outside is soft too.
      if (Math.abs(gx) > GOAL.half - R) { b.x = GOAL.x + Math.sign(gx) * (GOAL.half + R); b.vx *= -0.15; hit = 'net'; }
    }
  }
  if (b.x < AREA.x0) { b.x = AREA.x0; b.vx = Math.abs(b.vx) * 0.4; }
  if (b.x > AREA.x1) { b.x = AREA.x1; b.vx = -Math.abs(b.vx) * 0.4; }
  if (b.z < AREA.z0) { b.z = AREA.z0; b.vz = Math.abs(b.vz) * 0.4; }
  if (b.z > AREA.z1) { b.z = AREA.z1; b.vz = -Math.abs(b.vz) * 0.4; }
  for (const pond of o.ponds) {
    const px = b.x - pond.x;
    const pz = b.z - pond.z;
    const pd = Math.hypot(px, pz);
    if (pd < pond.r + 0.3) {
      const nx = px / (pd || 1);
      const nz = pz / (pd || 1);
      b.x = pond.x + nx * (pond.r + 0.3);
      b.z = pond.z + nz * (pond.r + 0.3);
      const dot = b.vx * nx + b.vz * nz;
      if (dot < 0) { b.vx -= 1.5 * dot * nx; b.vz -= 1.5 * dot * nz; }
    }
  }
  if (solid?.(b)) hit = hit ?? 'post';
  return hit;
}

/** A kick, toward the goal where there is one: harder the faster the kicker runs, lofted a little. */
export function kick(from: { x: number; z: number }, facing: number, speed: number, goal: Goal | null): { vx: number; vy: number; vz: number } {
  let yaw = facing;
  if (goal) {
    const toGoal = Math.atan2(goal.x - from.x, goal.z + 0.6 - from.z);
    // Aim where the body faces, pulled toward the goal when it is roughly ahead.
    const off = Math.atan2(Math.sin(toGoal - facing), Math.cos(toGoal - facing));
    yaw = Math.abs(off) < 1.1 ? facing + off * 0.75 : facing;
  }
  const power = 7 + Math.min(speed, 5) * 2.2;
  return { vx: Math.sin(yaw) * power, vy: 1.2 + power * 0.12, vz: Math.cos(yaw) * power };
}

/**
 * A football left lying about. Walk into it to dribble, E to shoot. Everything about where
 * it is played is the place's: its ground, the edges the ball stays inside, a goal or none.
 */
export function ballActivity(c: StoryContext, o: BallOptions): Moment {
  const HOME = o.home;
  const GOAL = o.goal;
  const groundAt = o.ground;
  const skin = painted(128, 64, (g) => {
    g.fillStyle = '#f4f2ec';
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = '#20252b';
    for (let i = 0; i < 12; i++) {
      const x = (i % 6) * 21.3 + (i < 6 ? 0 : 10.6);
      const y = i < 6 ? 18 : 46;
      g.beginPath();
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; g.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6 * 0.9); }
      g.fill();
    }
  });
  const mesh = new Mesh(new SphereGeometry(R, 20, 14), new MeshStandardMaterial({ map: skin, roughness: 0.55 }));
  mesh.castShadow = true;
  mesh.name = 'do-football';
  c.place.scene.add(mesh);
  const ball: Ball = { x: HOME.x, y: 0, z: HOME.z, vx: 0, vy: 0, vz: 0, spinX: 0, spinZ: 0 };
  const at = new Vector3();
  const player = (): Person => c.place.actors[0].person;
  let sound: ((n: string, at?: Vector3) => void) | null = null;
  let quiet = 0;
  const place = (): void => {
    ball.x = HOME.x; ball.z = HOME.z; ball.y = groundAt(HOME.x, HOME.z) + R;
    ball.vx = ball.vy = ball.vz = 0;
    mesh.position.set(ball.x, ball.y, ball.z);
  };
  place();
  // Posts and anything else built solid: the collision world pushes the ball out.
  const probe = { x: 0, z: 0 };
  const solid = (b: Ball): boolean => {
    if (b.y > 1.4) return false;
    probe.x = b.x; probe.z = b.z;
    if (!c.place.world.resolve(probe, R)) return false;
    const nx = probe.x - b.x;
    const nz = probe.z - b.z;
    const n = Math.hypot(nx, nz) || 1;
    // Near the goal mouth only the posts count; the net is handled softly above.
    if (GOAL && Math.abs(b.x - GOAL.x) < GOAL.half - 0.15 && b.z > GOAL.z - 0.4) return false;
    b.x = probe.x; b.z = probe.z;
    const dot = (b.vx * nx + b.vz * nz) / n;
    if (dot < 0) { b.vx -= (1.5 * dot * nx) / n; b.vz -= (1.5 * dot * nz) / n; }
    return Math.abs(dot) > 1.5;
  };

  /**
   * Line up behind the ball and kick it: the right leg goes back, comes through and follows on
   * up, the hips open and close, the left arm goes out. Seen from the kicking side, then the ball.
   */
  async function strike(s: MomentStage, loan: Loan): Promise<void> {
    const p = s.player.person;
    // Toward the ball from where the player came, so the kick goes where they were heading.
    const yaw = Math.atan2(ball.x - p.position.x, ball.z - p.position.z);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // The ball sits in front of the right foot: stand a little to its left.
    const stand = { x: ball.x - fx * 0.62 - fz * 0.1, z: ball.z - fz * 0.62 + fx * 0.1, yaw };
    if (!(await loan.walkTo(stand, at.set(ball.x, ball.y, ball.z)))) return;
    if (loan.left()) return;
    const floor = groundAt(stand.x, stand.z);
    const shot = {
      position: new Vector3(stand.x - fz * 3.8 + fx * 0.1, floor + 1.3, stand.z + fx * 3.8 + fz * 0.1),
      target: new Vector3(stand.x + fx * 0.55, floor + 0.95, stand.z + fz * 0.55), fov: 52,
    };
    loan.view(shot, 0.5);
    p.yaw = yaw;
    const body = swing(p);
    body.keep = 0.5;
    const leg = body.legs.R;
    let hit = false;
    try {
      await s.time.wait(0.35);
      await s.time.run(0.95, (t) => {
        // Back-lift, through the ball at 0.55, up on the follow-through, then down beside the other foot.
        leg.forward = -0.32 * bump(t, 0, 0.4) + 0.75 * ease(t, 0.28, 0.55) - 0.75 * ease(t, 0.65, 1);
        leg.up = 0.24 * bump(t, 0, 0.4) + 0.38 * bump(t, 0.55, 1);
        leg.toe = 0.7 * bump(t, 0.05, 0.85);
        leg.right = -0.05 * bump(t, 0.3, 0.8);
        body.hips = -0.3 * bump(t, 0, 0.5) + 0.35 * bump(t, 0.35, 1);
        body.lean = -0.06 * bump(t, 0.4, 1);
        body.drop = 0.05 * bump(t, 0.1, 0.9);
        body.balance.weight = 0.85 * bump(t, 0.05, 1);
        if (!hit && t >= 0.55) {
          hit = true;
          // A good firm strike, as from a few running steps.
          const v = kick(ball, yaw, 3.2, GOAL);
          ball.vx = v.vx; ball.vy = v.vy; ball.vz = v.vz;
          ball.y += 0.02;
          s.sound('kick', mesh.position);
          quiet = 0.2;
        }
      });
      // Watch it go for a moment; moving on is always possible.
      let watch = 0;
      while (watch < 1.8 && !loan.left()) {
        await s.time.run(1 / 30, (_k, dt) => {
          watch += dt;
          shot.target.lerp(mesh.position, 1 - Math.exp(-3 * dt));
        });
      }
    } finally {
      body.release();
      loan.view(null, 0.9);
    }
  }

  return {
    ...o.moment,
    at: () => at.set(ball.x, ball.y, ball.z), radius: 9, leave: 30, repeat: true, actors: [], endings: {},
    update: (dt) => {
      const p = player();
      const floor = groundAt(ball.x, ball.z);
      // Walking into it nudges it ahead: a dribble, without stopping anybody.
      const dx = ball.x - p.position.x;
      const dz = ball.z - p.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.42 && ball.y < floor + R + 0.15 && p.seated === 0) {
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        const ahead = (dx * fx + dz * fz) / (d || 1);
        const push = Math.max(p.speed * 1.35, 0.9);
        if (ahead > 0.2) {
          ball.vx = fx * push + (dx / (d || 1)) * 0.3;
          ball.vz = fz * push + (dz / (d || 1)) * 0.3;
        } else { ball.vx = (dx / (d || 1)) * 1.2; ball.vz = (dz / (d || 1)) * 1.2; }
        ball.x = p.position.x + (dx / (d || 1)) * 0.42;
        ball.z = p.position.z + (dz / (d || 1)) * 0.42;
        if (quiet <= 0 && p.speed > 1.2) { sound?.('ball-bounce', mesh.position); quiet = 0.45; }
      }
      quiet -= dt;
      if (ball.vx === 0 && ball.vz === 0 && ball.vy === 0 && ball.y <= floor + R + 0.001) return;
      const n = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < n; i++) {
        const hit = roll(ball, dt / n, groundAt(ball.x, ball.z), o, solid);
        if (hit && quiet <= 0) { sound?.(hit === 'ground' ? 'ball-bounce' : hit === 'net' ? 'cloth' : 'bump', mesh.position); quiet = 0.12; }
      }
      // It rolls: turn about the axis across its travel.
      const vx = ball.vx;
      const vz = ball.vz;
      mesh.position.set(ball.x, ball.y, ball.z);
      mesh.rotation.x += (vz / R) * dt;
      mesh.rotation.z -= (vx / R) * dt;
    },
    run: async (s) => {
      sound = (n, a) => s.sound(n, a);
      let want = false;
      const off = s.prompt({ id: 'kick', prompt: 'Kick', at: () => at.set(ball.x, ball.y, ball.z), reach: 1.3, run: () => { want = true; } });
      try {
        for (;;) {
          await s.time.until(() => want || s.distance(at.set(ball.x, 0, ball.z)) > 14, 1e9);
          if (!want) return null;
          want = false;
          await s.borrow((loan) => strike(s, loan));
        }
      } finally { off(); }
    },
    reset: place,
  };
}
