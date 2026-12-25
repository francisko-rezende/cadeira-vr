import * as THREE from 'three';

// Translucent box with solid orange edges, origin at the centre of its floor face.
// Width runs along x, length along z, height along y. Sizes in metres.
export function buildBox(w, l, h) {
  const group = new THREE.Group();
  // Slightly smaller than the edges: on the same plane the two would z-fight.
  const inset = 0.002;
  const fill = new THREE.Mesh(
    new THREE.BoxGeometry(w - inset * 2, h - inset * 2, l - inset * 2),
    new THREE.MeshStandardMaterial({ color: 0x2f81f7, transparent: true, opacity: 0.3, roughness: 0.8, depthWrite: false }),
  );
  fill.position.y = h / 2;
  group.add(fill);

  // Solid edges so the outline stays readable against any wall.
  const t = 0.015;
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xff7a00, roughness: 0.6 });
  const bar = (sx, sy, sz, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), edgeMat);
    m.position.set(x, y, z);
    group.add(m);
  };
  const [x, z] = [w / 2, l / 2];
  for (const y of [t / 2, h - t / 2]) {
    bar(w, t, t, 0, y, -z + t / 2); bar(w, t, t, 0, y, z - t / 2);
    bar(t, t, l, -x + t / 2, y, 0); bar(t, t, l, x - t / 2, y, 0);
  }
  for (const sx of [-x + t / 2, x - t / 2]) for (const sz of [-z + t / 2, z - t / 2]) bar(t, h, t, sx, h / 2, sz);
  return group;
}
