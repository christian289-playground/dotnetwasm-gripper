import { Box3, Group, Vector3 } from 'three';

// Stands a model on y = 0, centred, and flattens its visible triangles into one buffer for C#.
export function soup(scene, turn) {
  const root = new Group();
  root.add(scene);
  if (turn) scene.rotation.copy(turn);
  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root, true), centre = box.getCenter(new Vector3());
  scene.position.set(-centre.x, -box.min.y, -centre.z);
  root.updateMatrixWorld(true);
  const meshes = [];
  let count = 0;
  root.traverse(o => { if (o.isMesh) { meshes.push(o); count += (o.geometry.index ?? o.geometry.attributes.position).count; } });
  const tris = new Float32Array(count * 3), v = new Vector3();
  let at = 0;
  for (const { geometry: { index, attributes: { position } }, matrixWorld } of meshes)
    for (let i = 0, n = (index ?? position).count; i < n; i++) {
      v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrixWorld).toArray(tris, at);
      at += 3;
    }
  return { root, tris, size: box.getSize(new Vector3()) };
}
