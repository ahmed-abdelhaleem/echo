import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, SphereGeometry } from 'three';
import { boat, hullPoint, type Livery } from '../../open/boats';

/**
 * A small open boat as they are on this coast: the shared hull (open/boats) with an outboard motor
 * of its real shape hung on the transom (a clamp bracket, a rounded hood over the lower cowl, the
 * leg down to the anti-cavitation plate, the gearcase, skeg and a three-bladed propeller, the
 * tiller reaching forward into the boat) and blades on the ends of the oars. Bow toward +Z, the
 * waterline at y 0, in one coloured geometry like the hull's own.
 */
export function smallBoat(L: number, paint: Livery, r: () => number, o: { motor?: boolean; hood?: number } = {}): BufferGeometry {
  const parts: BufferGeometry[] = [boat(L, paint, 'open', r)];
  const put = (g: BufferGeometry, colour: number, x: number, y: number, z: number): void => {
    const s = g.index ? g.toNonIndexed() : g;
    s.translate(x, y, z);
    s.deleteAttribute('uv');
    if (!s.attributes.normal) s.computeVertexNormals();
    const c = new Color(colour);
    const col = new Float32Array(s.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) { col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b; }
    s.setAttribute('color', new Float32BufferAttribute(col, 3));
    parts.push(s);
  };
  const stern = -L / 2;
  const top = hullPoint(L, 0, 0)[1];
  // Oar blades on the bow ends of the oars the hull already carries (open/boats: along the thwarts).
  const half = hullPoint(L, 0.45, 0)[0] * 2 * 0.22;
  const oarY = hullPoint(L, 0.45, 0)[1] - 0.14;
  for (const k of [-1, 1]) put(new BoxGeometry(0.15, 0.018, 0.46), 0xb59a6c, k * half, oarY + 0.01, -L * 0.02 + L * 0.275 - 0.23);
  if (o.motor !== false) {
    // Chosen from the length, not from `r`: the boat draws exactly the numbers the bare hull drew.
    const hood = o.hood ?? [0x1e1f22, 0xd8d8d2, 0x24508a, 0x1e1f22][Math.floor(L * 7.3) % 4];
    const z = stern - 0.24;
    // The clamp bracket over the transom's top, its two screws inside.
    put(new BoxGeometry(0.24, 0.2, 0.16), 0x3a3b3f, 0, top - 0.04, stern - 0.04);
    for (const k of [-1, 1]) put(new CylinderGeometry(0.018, 0.018, 0.14, 6).rotateX(Math.PI / 2), 0x8a8a86, k * 0.07, top - 0.1, stern + 0.08);
    // Lower cowl, then the hood: rounded, longer than it is wide, a little higher at the back.
    put(new BoxGeometry(0.34, 0.16, 0.5), 0x2a2b2e, 0, top + 0.16, z);
    put(new SphereGeometry(1, 12, 8).scale(0.2, 0.17, 0.3), hood, 0, top + 0.3, z - 0.02);
    put(new BoxGeometry(0.36, 0.02, 0.52), 0x8f9294, 0, top + 0.245, z);
    // The leg: narrow, deep fore and aft, down past the hull's bottom.
    put(new BoxGeometry(0.1, 0.78, 0.2), 0x2c2d30, 0, top - 0.3, z - 0.02);
    // Anti-cavitation plate, gearcase torpedo, skeg.
    put(new BoxGeometry(0.3, 0.02, 0.34), 0x3a3b3f, 0, top - 0.69, z - 0.06);
    put(new CylinderGeometry(0.065, 0.05, 0.36, 10).rotateX(Math.PI / 2), 0x2c2d30, 0, top - 0.8, z - 0.04);
    put(new BoxGeometry(0.025, 0.16, 0.14), 0x2c2d30, 0, top - 0.93, z - 0.02);
    // The propeller behind the gearcase: a hub and three blades.
    const pz = z - 0.26;
    put(new CylinderGeometry(0.035, 0.035, 0.08, 8).rotateX(Math.PI / 2), 0x6a6a66, 0, top - 0.8, pz);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.3;
      const blade = new BoxGeometry(0.075, 0.13, 0.012).translate(0, 0.08, 0).rotateY(0.45).rotateZ(a);
      put(blade, 0x7a7a76, 0, top - 0.8, pz);
    }
    // The tiller: forward and a little down into the boat, with a rubber grip.
    const tl = 0.62;
    put(new CylinderGeometry(0.025, 0.03, tl, 6).rotateX(Math.PI / 2 - 0.22), 0x3a3b3f, 0.06, top + 0.12 - Math.sin(0.22) * tl / 2, stern + tl / 2 - 0.08);
    put(new CylinderGeometry(0.034, 0.034, 0.16, 6).rotateX(Math.PI / 2 - 0.22), 0x141414, 0.06, top + 0.12 - Math.sin(0.22) * (tl - 0.08), stern + tl - 0.16);
    // The fuel tank and its line, on the boards in front of the stern thwart.
    put(new BoxGeometry(0.3, 0.22, 0.42), 0xc8302a, -0.2, hullPoint(L, 0.12, 0.55)[1] + 0.11, stern + L * 0.12);
  }
  return merge(parts);
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const pos: number[] = []; const nor: number[] = []; const col: number[] = [];
  for (const g of parts.map((x) => (x.index ? x.toNonIndexed() : x))) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const a = g.attributes.position; const n = g.attributes.normal; const c = g.attributes.color;
    for (let i = 0; i < a.count; i++) { pos.push(a.getX(i), a.getY(i), a.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c.getX(i), c.getY(i), c.getZ(i)); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}
