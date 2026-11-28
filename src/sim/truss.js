// 2D pin-jointed truss: direct stiffness method + Newmark time stepping. SI units.
export const STEEL = { E: 200e9, fy: 250e6, density: 7850 };
export const DIAMETERS = [0.04, 0.06, 0.08, 0.1, 0.13, 0.16, 0.2, 0.25, 0.3, 0.38];
// Hollow circular tube with wall thickness d/20.
export function section(i) {
  const d = DIAMETERS[i], di = d * 0.9;
  return { d, A: Math.PI / 4 * (d * d - di * di), I: Math.PI / 64 * (d ** 4 - di ** 4) };
}
export const eulerLoad = (E, I, L) => Math.PI ** 2 * E * I / (L * L);

export function prepare(design, mat = STEEL) {
  const { nodes, members } = design;
  const dofMap = [];
  let n = 0;
  for (const p of nodes) {
    const fx = p.support === 'pin';
    const fy = p.support === 'pin' || p.support === 'roller';
    dofMap.push(fx ? -1 : n++, fy ? -1 : n++);
  }
  const els = members.map(m => {
    const a = nodes[m.a], b = nodes[m.b];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const s = section(m.size);
    return { ...s, L, c: (b.x - a.x) / L, s: (b.y - a.y) / L, k: mat.E * s.A / L,
      mass: mat.density * s.A * L,
      dofs: [dofMap[2 * m.a], dofMap[2 * m.a + 1], dofMap[2 * m.b], dofMap[2 * m.b + 1]] };
  });
  const K = Array.from({ length: n }, () => new Float64Array(n));
  for (const e of els) {
    const v = [-e.c, -e.s, e.c, e.s];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const p = e.dofs[i], q = e.dofs[j];
      if (p >= 0 && q >= 0) K[p][q] += e.k * v[i] * v[j];
    }
  }
  return { n, dofMap, els, K, mat };
}

// Cholesky factorisation; returns null if the structure is a mechanism.
export function cholesky(A) {
  const n = A.length;
  const L = Array.from({ length: n }, () => new Float64Array(n));
  let scale = 0;
  for (let i = 0; i < n; i++) scale = Math.max(scale, Math.abs(A[i][i]));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) {
        if (!(sum > scale * 1e-9)) return null;
        L[i][i] = Math.sqrt(sum);
      } else L[i][j] = sum / L[j][j];
    }
  }
  return L;
}
export function backSolve(L, b) {
  const n = L.length, x = Float64Array.from(b);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) x[i] -= L[i][k] * x[k];
    x[i] /= L[i][i];
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) x[i] -= L[k][i] * x[k];
    x[i] /= L[i][i];
  }
  return x;
}
// Axial force per member; tension positive.
export function axialForces(model, u) {
  return model.els.map(e => {
    const g = i => (e.dofs[i] >= 0 ? u[e.dofs[i]] : 0);
    return e.k * ((g(2) - g(0)) * e.c + (g(3) - g(1)) * e.s);
  });
}

// Linear response to horizontal ground acceleration ag(t), Newmark average acceleration.
// M is the lumped mass per free DOF; xdir[i] = 1 for horizontal DOFs.
export function shake(model, M, xdir, ag, dt, onStep, damping = 0.05) {
  const { n, K } = model;
  // mass-proportional damping tuned to the first-mode estimate
  let v = Float64Array.from(xdir);
  const LK = cholesky(K);
  if (!LK) return false;
  let w2 = 0;
  for (let it = 0; it < 8; it++) {
    const y = backSolve(LK, v.map((x, i) => M[i] * x));
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { num += y[i] * M[i] * v[i]; den += y[i] * M[i] * y[i]; }
    w2 = num / den;
    const norm = Math.hypot(...y) || 1;
    v = y.map(x => x / norm);
  }
  const c = 2 * damping * Math.sqrt(w2);
  const a0 = 4 / (dt * dt), a1 = 2 / dt;
  const Keff = K.map(r => Float64Array.from(r));
  for (let i = 0; i < n; i++) Keff[i][i] += a0 * M[i] + a1 * c * M[i];
  const L = cholesky(Keff);
  let u = new Float64Array(n), vel = new Float64Array(n);
  let acc = Float64Array.from(xdir, x => -x * ag[0]);
  for (let s = 1; s < ag.length; s++) {
    const rhs = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      rhs[i] = M[i] * (-xdir[i] * ag[s] + a0 * u[i] + 4 / dt * vel[i] + acc[i] + c * (a1 * u[i] + vel[i]));
    }
    const next = backSolve(L, rhs);
    for (let i = 0; i < n; i++) {
      const an = a0 * (next[i] - u[i]) - 4 / dt * vel[i] - acc[i];
      vel[i] += dt / 2 * (acc[i] + an);
      acc[i] = an;
    }
    u = next;
    onStep(u, s);
  }
  return true;
}
