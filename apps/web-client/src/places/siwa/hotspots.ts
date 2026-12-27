import { Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { palmAt } from '../../world/build';
import type { Hotspot } from '../place';
import { SPOTS, ground } from './plan';
import type { Wheels } from './vehicles';

/**
 * The one thing to do with your hands in the open place itself (design 2.5): at the dune gate,
 * a prompt at each near-side wheel of the Toyota, "Let some air out". He crouches at the valve
 * for six seconds of hiss; the tyres go soft and float on the sand. Never required. The prompts
 * follow the Toyota and show only while it stands still within reach of the gate.
 *
 * The moments' own hotspots (the date box, the sluice, the tea tray) belong to the stories.
 */

/** Wheel centres of a pick-up from its middle: half track and the axles, metres. */
const TRACK = 0.86;
const AXLES = [1.55, -1.45] as const;
/** How near the gate the Toyota must stand for the prompts. */
const GATE_REACH = 14;

export function landmarks(_b: OpenBuild, cars: Wheels): Hotspot[] {
  const gate = SPOTS.duneGate;
  const t = cars.toyota;
  const spots = AXLES.map((axle, i): Hotspot => {
    const at = new Vector3();
    const stand = { x: 0, z: 0, yaw: 0 };
    const out = new Vector3();
    const place = (): void => {
      // Near side is the driver's side, left of the bonnet: (cos yaw, -sin yaw) is right.
      const fx = Math.sin(t.yaw);
      const fz = Math.cos(t.yaw);
      const lx = Math.cos(t.yaw);
      const lz = -Math.sin(t.yaw);
      at.set(t.position.x + fx * axle + lx * TRACK, 0, t.position.z + fz * axle + lz * TRACK);
      at.y = ground(at.x, at.z) + 0.38;
      out.set(lx, 0, lz);
      stand.x = at.x + lx * 0.75;
      stand.z = at.z + lz * 0.75;
      stand.yaw = Math.atan2(-lx, -lz);
    };
    // Seen from a step out and to the side, low, so the crouch at the valve is in the picture
    // (the usual lean over the shoulder ends up against his back down there).
    const shot = { position: new Vector3(), target: new Vector3(), fov: 44 };
    const frame = (): void => {
      const fx = Math.sin(t.yaw);
      const fz = Math.cos(t.yaw);
      const along = i === 0 ? 1 : -1;
      shot.position.set(at.x + out.x * 2.5 + fx * along * 1.7, at.y + 0.85, at.z + out.z * 2.5 + fz * along * 1.7);
      shot.position.y = Math.max(shot.position.y, ground(shot.position.x, shot.position.z) + 0.7);
      shot.target.set(at.x + out.x * 0.35, at.y + 0.3, at.z + out.z * 0.35);
    };
    place();
    frame();
    const h: Hotspot = {
      id: `air-out-${i === 0 ? 'front' : 'back'}`,
      prompt: 'Let some air out',
      line: 'Soft tyres float on the sand.',
      at, stand, reach: 1.6, enabled: false, shot,
      touch: {
        side: 'R',
        palm: () => { place(); frame(); return palmAt(at.clone().addScaledVector(out, 0.12), new Vector3(0, 1, 0), out.clone().negate()); },
        approach: out.clone(),
        fingers: 'plate',
        seconds: 6,
        sound: 'hiss',
        during: (s) => { if (s >= 0.98) cars.aired.value = true; },
      },
    };
    return h;
  });
  // Shown only while the Toyota stands still near the gate with its tyres hard.
  const refresh = (): void => {
    const near = Math.hypot(t.position.x - gate.x, t.position.z - gate.z) < GATE_REACH;
    const still = Math.abs(t.speed) < 0.2 && !t.driver;
    for (const h of spots) {
      h.enabled = near && still && !cars.aired.value;
      if (h.enabled) h.touch?.palm();
    }
  };
  refresh();
  cars.watch = refresh;
  return spots;
}
