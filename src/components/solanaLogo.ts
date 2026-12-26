type Three = typeof import("three");

export interface SolanaLogo {
  group: import("three").Group;
  dispose: () => void;
}

// The three slanted bars of the Solana mark, in its own 398 × 312 drawing units (y points down).
const MARK_WIDTH = 398;
const MARK_HEIGHT = 312;
const BARS = [
  [[65, 0], [398, 0], [333, 74], [0, 74]],
  [[0, 119], [333, 119], [398, 193], [65, 193]],
  [[65, 238], [398, 238], [333, 312], [0, 312]],
];
const DEPTH = 46;
const BEVEL = 5;
const PURPLE = 0x9945ff;
const GREEN = 0x14f195;

/** Builds the 3D Solana mark, one unit wide and centred on its origin, facing +z. */
export function createSolanaLogo(THREE: Three): SolanaLogo {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.1, fog: false });
  const purple = new THREE.Color(PURPLE);
  const green = new THREE.Color(GREEN);
  const color = new THREE.Color();

  const geometries = BARS.map((bar) => {
    const shape = new THREE.Shape(bar.map(([x, y]) => new THREE.Vector2(x - MARK_WIDTH / 2, MARK_HEIGHT / 2 - y)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelSize: BEVEL, bevelThickness: BEVEL, bevelSegments: 3 });
    geometry.translate(0, 0, -DEPTH / 2);

    // The brand gradient runs from purple at the bottom left to green at the top right.
    const position = geometry.attributes.position;
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const across = (position.getX(i) / MARK_WIDTH + position.getY(i) / MARK_HEIGHT + 1) / 2;
      color.lerpColors(purple, green, Math.min(1, Math.max(0, across))).toArray(colors, i * 3);
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.scale(1 / MARK_WIDTH, 1 / MARK_WIDTH, 1 / MARK_WIDTH);
    group.add(new THREE.Mesh(geometry, material));
    return geometry;
  });

  return {
    group,
    dispose: () => {
      geometries.forEach((geometry) => geometry.dispose());
      material.dispose();
    },
  };
}
