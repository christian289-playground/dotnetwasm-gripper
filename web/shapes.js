// Sculta sources. Millimetres, Z up: x points into the grip, y across the finger, z from fingertip to root.
export const WIDTH = 26;
const f = n => +n.toFixed(3);

export const padThickness = friction => 1.5 + 3.5 * (friction - 0.2);

export function finger({ length: L, thick: T }) {
  const window = (from, to) => `| cut(extrude2d(rect2d(9, ${f(to - from)}, at=(0, ${f((from + to) / 2)}), r=4.4, segs=8), -60, 60, plane="yz"))`;
  return `units("mm")
_side = fillet2d([(0,0,1.2), (0,${f(L)},0), (${f(-T)},${f(L)},0), (${f(-T)},${f(L * .62)},14), (${f(-T * .6)},0,${f(Math.min(3, T * .25))})], segs=5)
finger = extrude2d(_side, ${-WIDTH / 2}, ${WIDTH / 2}, plane="xz")
  ${window(L * .17, L * .43)}
  ${window(L * .5, L * .8)}
  | mat("nylon", color=(0.90, 0.91, 0.95), metallic=0.05, roughness=0.42)`;
}

export function pad({ length: L, curve, friction }) {
  const t = padThickness(friction), k = curve / 1000, half = WIDTH / 2, face = [];
  for (let i = 0; i <= 16; i++) {
    const y = half - i * WIDTH / 16;
    face.push(`(${f(t + (k ? (1 - Math.sqrt(1 - (y * k) ** 2)) / k : 0))},${f(y)})`);
  }
  return `units("mm")
pad = extrude2d([(0,${-half}), ${face.reverse().join(', ')}, (0,${half})], 1.5, ${f(L * .66)})
  | mat("silicone", color=(0.44, 0.30, 0.92), metallic=0.0, roughness=0.68)`;
}

// Everything above the fingers. The frame grows with the opening, so a wide hand costs material.
export function palm({ gap }) {
  const span = gap + 44;
  return `units("mm")
frame = box(${f(span)}, 44, 14, z0=4)
  | bevel(vertical, 9, segs=5)
  | cut(box(${f(span - 24)}, 24, 9, z0=2))
  | cut(cyl(4, 40), at=[(${f(span / 2 - 11)},0,10), (${f(11 - span / 2)},0,10)])
  | bevel(top_rim, 1.6, segs=2)
  | mat("graphite", color=(0.17, 0.18, 0.23), metallic=0.55, roughness=0.38)`;
}

export const jaw = `units("mm")
jaw = box(22, 34, 17, at=(-9, 0, 0), z0=-9)
  | bevel(vertical, 3, segs=3)
  | bevel(bottom_rim, 1.4, segs=2)
  | cut(cyl(3.2, 5, axis=x), at=[(-20,-10,-2), (-20,10,-2)])
  | mat("steel", color=(0.60, 0.63, 0.70), metallic=0.9, roughness=0.28)`;

export const motor = `units("mm")
motor = revolve([(0,18), (30,18), (30,24), (26,27), (26,62), (23,66), (17,68), (17,76), (24,76), (24,82), (0,82)], segs=64)
  | cut(torus(26.6, 1.1, segs=64), at=[(0,0,35), (0,0,41), (0,0,47)])
  | cut(cyl(2, 8), at=[(20.5*cos(pi*i/3), 20.5*sin(pi*i/3), 82) for i in range(6)])
  | mat("housing", color=(0.30, 0.31, 0.38), metallic=0.75, roughness=0.3)`;

export const collar = `units("mm")
collar = pipe(27.2, 25.5, 5) | move(0, 0, 56)
  | mat("accent", color=(0.62, 0.50, 1.0), metallic=0.2, roughness=0.35, emissive=(0.35, 0.22, 0.9), emissive_strength=1.1)`;

export const mast = `units("mm")
mast = extrude2d(rect2d(26, 26, r=4, segs=4), 82, 520)
  | cut(box(5, 4, 440), at=[(0,-13,300), (0,13,300)])
  | cut(box(4, 5, 440), at=[(-13,0,300), (13,0,300)])
  | mat("mast", color=(0.62, 0.64, 0.70), metallic=0.9, roughness=0.3)`;

// Gantry: the beam runs along y, the travel direction.
export const beam = `units("mm")
beam = box(34, 1180, 46)
  | bevel(sharp, 3, segs=2)
  | cut(box(6, 1100, 7), at=[(17,0,11), (17,0,-11)])
  | mat("beam", color=(0.20, 0.21, 0.27), metallic=0.7, roughness=0.36)`;

export const carriage = `units("mm")
carriage = box(66, 84, 74)
  | bevel(vertical, 10, segs=4)
  | bevel(top_rim, 3, segs=2)
  | cut(box(27, 27, 100))
  | cut(cyl(3, 10, axis=x), at=[(33,-32,26), (33,32,26), (33,-32,-26), (33,32,-26)])
  | mat("carriage", color=(0.34, 0.35, 0.43), metallic=0.75, roughness=0.32)`;

export const table = `units("mm")
table = box(560, 1000, 26, at=(0,0,-13))
  | bevel(vertical, 46, segs=8)
  | bevel(top_rim, 3, segs=3)
  | mat("table", color=(0.15, 0.16, 0.205), metallic=0.25, roughness=0.52)`;
