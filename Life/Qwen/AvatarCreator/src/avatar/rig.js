export function getPivot(root, name) {
  if (!root) return null;
  if (root.name === name) return root;
  for (let i = 0; i < root.children.length; i++) {
    const found = getPivot(root.children[i], name);
    if (found) return found;
  }
  return null;
}

// Deterministic idle animation as a pure function of time t (seconds).
export function idleBreath(rig, t) {
  const chest = getPivot(rig, 'chest');
  const head = getPivot(rig, 'head');

  if (chest) {
    // Slow breathing ~0.25 Hz (period 4s), subtle scale pulse.
    const s = 1 + 0.02 * Math.sin(t * Math.PI * 2 * 0.25);
    chest.scale.set(s, s, s);
  }

  if (head) {
    // Micro head motion: yaw and pitch, slow incommensurate frequencies.
    const yaw = 0.03 * Math.sin(t * 0.4);
    const pitch = 0.02 * Math.sin(t * 0.27 + 1.3);
    head.rotation.set(pitch, yaw, 0);
  }
}