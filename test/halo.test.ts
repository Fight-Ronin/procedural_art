/**
 * 015's ice-crystal optics: the prism walk, the orientation samplers, and the
 * arcs the piece draws, held to closed forms and to the numpy prototype.
 *
 * A halo renderer with a wrong refraction sign, a non-uniform rotation sampler
 * or an entry face chosen by the wrong weight still draws arcs — curved, bright,
 * coloured, and in roughly the right places. The eye is the wrong instrument, so
 * every check here is an exact property or a number with a derivation:
 *
 *   1. CAUCHY. The mean cross-section of a convex body over uniform orientations
 *      is a quarter of its surface area. That holds only if the rotation sampler
 *      is uniform; three uniform Euler angles miss it by 14% for a plate, and
 *      that construction is the control.
 *   2. The entry face is chosen with probability proportional to PROJECTED area,
 *      checked at fixed directions against the closed form, with the
 *      area-only rule as the control — a mistake that moves no arc.
 *   3. At n = 1 every photon goes straight through: refraction and the exit
 *      search, with the optics switched off, must be the identity.
 *   4. The circumzenithal arc stands where sin h = sqrt(n^2 - cos^2 e) says, and
 *      above a sun elevation of 32.2 degrees not one photon reaches it. An exact
 *      zero, not a small number.
 *   5. The 22-degree halo's inner edge is the 60-degree prism's minimum
 *      deviation at each wavelength.
 *   6. The parhelia stand off the sun by the Bravais effective index's minimum
 *      deviation (Bravais 1847), which grows with the sun's elevation.
 *   7. The circumzenithal arc again, through the PIECE: orientation sampler,
 *      sky mapping and estimator together.
 *   8. The accumulated field integrates to the Cauchy cross-section times the
 *      scattered fraction, and its shape matches the numpy prototype
 *      (claude/015-prototype-halo.py) band by band.
 *   9. The atmosphere's pieces (A1-A3): Chapman's function against quadrature,
 *      the phase functions' normalisation and shape, the slab's limits and its
 *      textbook form.
 *  10. The composite (11-15). Physics against independent references: the
 *      sky irradiance matches the prototype and the layer dims it as an
 *      independent quadrature says, at 5 degrees and at 1; the cross-section
 *      tally is Cauchy's for tumbling crystals and the closed projected area
 *      for falling ones; the image pass's disc and snow match closed forms.
 *      WIRING CHECKS, which share a formula with the shader on purpose and
 *      would pass a wrong theory: 11 (each photon's light is its cross-section
 *      times transport, with the shader's mean and forward fraction) and 14
 *      (the snow's crystal light is the halo's own radiance integrated). They
 *      hold the plumbing — bins, factors, normalisations — not the physics.
 */
import { PROBE_STAMP_PIXELS, runProbe } from '../tools/lib/probe.ts';
import type { Image } from '../tools/lib/png.ts';
import { launch, type Session } from '../tools/lib/session.ts';
import { check, section } from './harness.ts';

section('halo');

// Must match artwork/015-parhelion/photon.glsl.
const ICE_A = 1.299336;
const ICE_B = 0.003298; // um^2
const nIce = (nm: number) => ICE_A + ICE_B / ((nm * 1e-3) ** 2);
const HEX_AREA = 2 * Math.sqrt(3);
const EDGE = 2 / Math.sqrt(3);
const surface = (h: number) => 2 * HEX_AREA + 6 * EDGE * 2 * h;
const DEG = 180 / Math.PI;
/** Minimum deviation of a prism of apex angle `apex` (radians), degrees. */
const dmin = (n: number, apex: number) =>
  (2 * Math.asin(n * Math.sin(apex / 2)) - apex) * DEG;

/**
 * From the numpy prototype at 550 nm, random orientation, half-height 1,
 * 1e7 photons (/home/claude/015/ref015b.py in the session that wrote this;
 * rerunnable from claude/015-prototype-halo.py). Fractions of the scattered
 * (non-forward, non-lost) cross-section by scattering angle.
 */
const NUMPY = {
  forward: 0.24598,
  lost: 0.003042,
  bands: [
    { lo: 21, hi: 23, frac: 0.07279 },
    { lo: 45, hi: 48, frac: 0.04571 },
    { lo: 100, hi: 116, frac: 0.08319 },
    { lo: 150, hi: 180, frac: 0.03729 },
  ],
};

// The atmosphere, as artwork/015-parhelion/sky.glsl states it.
const RE = 6360e3, RT = 6420e3, HR = 8e3, HM = 1.2e3;
const BETA_M_EXT = 21e-6 / 0.9;
const betaR = (nm: number) => 5.8e-6 * (680 / nm) ** 4;

/**
 * Column density along a ray by brute-force quadrature: the reference for
 * optColumn. To 400 km, not the piece's 60 km top: optColumn is the column of
 * an atmosphere with no top, and from 60 km up the truncation is the whole
 * difference (found by review).
 */
const TOP = RE + 400e3;
function columnNumeric(h: number, mu: number, H: number, steps = 20000): number {
  const r0 = RE + h;
  const disc = r0 * r0 * (mu * mu - 1) + RE * RE;
  if (mu < 0 && disc >= 0) return Infinity;
  const L = -r0 * mu + Math.sqrt(r0 * r0 * (mu * mu - 1) + TOP * TOP);
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps;
    const t = L * u * u, dt = (L * 2 * u) / steps;
    const alt = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * mu) - RE;
    sum += Math.exp(-alt / H) * dt;
  }
  return sum;
}

/** The slab's single scattering, as basics/optics/atmosphere.glsl states it. */
function slab(muS: number, muV: number, tau: number): number {
  if (Math.abs(muS - muV) < 1e-4 * muS) { const m = 0.5 * (muS + muV); return (tau / m) * Math.exp(-tau / m); }
  return (muS / (muS - muV)) * (Math.exp(-tau / muS) - Math.exp(-tau / muV));
}

/** Transmittance through the crystal shell, written out from its geometry. */
function layerT(r: number, mu: number, tauP: number): number {
  const rc = RE + 9e3;
  const b2 = r * r * (1 - mu * mu);
  if (b2 >= rc * rc) return 1;
  const muC = Math.sqrt(1 - b2 / (rc * rc));
  const n = r < rc ? 1 : (mu < 0 ? 2 : 0);
  return Math.exp((-tauP * n) / muC);
}

const PG = 0.76;
const phaseR = (c: number) => (3 / (16 * Math.PI)) * (1 + c * c);
const phaseM = (c: number) =>
  ((3 / (8 * Math.PI)) * (1 - PG * PG) * (1 + c * c)) / ((2 + PG * PG) * (1 + PG * PG - 2 * PG * c) ** 1.5);

/**
 * Single-scattering sky along direction d from height h0, brute force: point
 * samples (no split at the layer), quadrature columns. The independent
 * reference for sky.glsl's phSkyScatter. Returns in-scattered radiance and the
 * ray's air transmittance at each wavelength in `nms`.
 */
function marchSky(d: number[], sun: number[], h0: number, aer: number, tauP: number, nms: number[],
  steps: number, colSteps: number, viewLayer = true): { ins: number[]; T: number[] } {
  const r0 = RE + h0, mu = d[2], rc = RE + 9e3;
  const discG = r0 * r0 * (mu * mu - 1) + RE * RE;
  const ground = mu < 0 && discG >= 0;
  const tEnd = ground ? -r0 * mu - Math.sqrt(discG) : -r0 * mu + Math.sqrt(r0 * r0 * (mu * mu - 1) + RT * RT);
  const beyond = ground || !viewLayer ? 1 : layerT(r0, mu, tauP);
  const c = d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2];
  const ins = new Array(nms.length).fill(0);
  let cumR = 0, cumM = 0;
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps, t = tEnd * u * u, dt = (tEnd * 2 * u) / steps;
    const pp = [t * d[0], t * d[1], r0 + t * d[2]];
    const r = Math.hypot(pp[0], pp[1], pp[2]);
    const alt = r - RE;
    const rhoR = Math.exp(-alt / HR), rhoM = aer * Math.exp(-alt / HM);
    const muSun = (pp[0] * sun[0] + pp[1] * sun[1] + pp[2] * sun[2]) / r;
    const sR = columnNumeric(alt, muSun, HR, colSteps), sM = aer * columnNumeric(alt, muSun, HM, colSteps);
    const lay = layerT(r, muSun, tauP) * (r > rc ? beyond : 1);
    for (let k = 0; k < nms.length; k++) {
      const bR = betaR(nms[k]);
      const tr = Math.exp(-bR * (cumR + 0.5 * rhoR * dt + sR) - BETA_M_EXT * (cumM + 0.5 * rhoM * dt + sM));
      ins[k] += (bR * rhoR * phaseR(c) + 21e-6 * rhoM * phaseM(c)) * tr * lay * dt;
    }
    cumR += rhoR * dt; cumM += rhoM * dt;
  }
  return { ins, T: nms.map((nm) => Math.exp(-betaR(nm) * cumR - BETA_M_EXT * cumM)) };
}

/** artwork/015-parhelion/photon.glsl's phSpectralRgb (unclamped), transcribed. */
function rgbOf(nm: number): number[] {
  const gs = (x: number, m: number, s1: number, s2: number) => { const t = (x - m) / (x < m ? s1 : s2); return Math.exp(-0.5 * t * t); };
  const X = 1.056 * gs(nm, 599.8, 37.9, 31.0) + 0.362 * gs(nm, 442.0, 16.0, 26.7) - 0.065 * gs(nm, 501.1, 20.4, 26.2);
  const Y = 0.821 * gs(nm, 568.8, 46.9, 40.5) + 0.286 * gs(nm, 530.9, 16.3, 31.1);
  const Z = 1.217 * gs(nm, 437.0, 11.8, 36.0) + 0.681 * gs(nm, 459.0, 26.0, 13.8);
  const lin = [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z];
  const norm = [2.726674, 3.447139, 3.605829];
  return lin.map((v, i) => v * norm[i]);
}

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** The halo light's slab factor, delta-scaled as photon.glsl's phPhotonLight. */
function slabDelta(muS: number, muV: number, tau: number, f: number): number {
  return slab(muS, muV, tau * (1 - f)) / (1 - f);
}

// ---------------------------------------------------------------------------
// Probes on basics/: ONE SAMPLE PER PIXEL, aggregated here.
//
// A probe's output is a bit per channel, so the obvious design is a loop of a
// few thousand samples per pixel and a predicate on the mean. SwiftShader runs
// that design at a crawl: a 16x16 probe of 4096 Cauchy samples a pixel did not
// finish in ten minutes, and an 8x8 one took 286 s for its first draw and 44 ms
// for its second, with identical answers. A first draw on a fresh shader is
// pathologically slow in long per-pixel loops, and every probe is a fresh
// shader.
//
// So each pixel draws ONE sample and answers with Bernoulli bits whose means
// are the quantities under test, and the means are taken in Node over 65528
// pixels. A continuous quantity x in [0, xmax] becomes the bit (v < x / xmax)
// for an independent uniform v — unbiased, with mean E[x] / xmax.
// ---------------------------------------------------------------------------

const PROBE = 256;

interface Px { x: number; y: number; bits: [boolean, boolean, boolean] }

/**
 * Every pixel's three bits, with GL coordinates (runProbe's image is flipped:
 * row r is GL row size - 1 - r) and the identity stamp left out.
 */
function pixels(img: Image): Px[] {
  const out: Px[] = [];
  for (let r = 0; r < img.height; r++) {
    for (let x = 0; x < img.width; x++) {
      if (r === img.height - 1 && x < PROBE_STAMP_PIXELS) continue;
      const i = (r * img.width + x) * 4;
      out.push({
        x, y: img.height - 1 - r,
        bits: [img.data[i] > 127, img.data[i + 1] > 127, img.data[i + 2] > 127],
      });
    }
  }
  return out;
}

const mean = (xs: boolean[]) => xs.filter(Boolean).length / Math.max(1, xs.length);

/** Cross-section of the prism along d, the closed form the shader is held to. */
function xsec(d: number[], h: number): number {
  let sum = HEX_AREA * Math.abs(d[2]);   // exactly one basal face faces the beam
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    sum += EDGE * 2 * h * Math.max(0, -(Math.cos(a) * d[0] + Math.sin(a) * d[1]));
  }
  return sum;
}

const s: Session = await launch(5251);
try {
  // --- 1. Cauchy, and the uniform rotation -----------------------------------
  {
    // A convex body's projected area never exceeds half its surface, so
    // x / (S / 2) is a probability and its mean under uniform rotation is
    // exactly one half — for any shape. sigma over 65528 pixels is 0.002.
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'sample/rotation.glsl', 'optics/prism.glsl'],
      decls: `
float halfSurface(float h) { return 0.5 * (2.0 * OPT_HEX_AREA + 12.0 * OPT_HEX_EDGE * h); }
`,
      body: `
vec3 u = hash33(vec3(pix + 0.5, 1.0));
vec3 v = hash33(vec3(pix + 0.5, 2.0));
vec3 down = transpose(smpRotUniform(u)) * vec3(0.0, 0.0, -1.0);
mat3 naive = smpRotAxisAngle(vec3(0.0, 0.0, 1.0), 6.2831853 * u.x)
           * smpRotAxisAngle(vec3(0.0, 1.0, 0.0), 6.2831853 * u.y)
           * smpRotAxisAngle(vec3(0.0, 0.0, 1.0), 6.2831853 * u.z);
vec3 dn = transpose(naive) * vec3(0.0, 0.0, -1.0);
ok = vec3(v.x < optHexPrismCrossSection(down, 0.2) / halfSurface(0.2) ? 1.0 : 0.0,
          v.y < optHexPrismCrossSection(down, 1.0) / halfSurface(1.0) ? 1.0 : 0.0,
          v.z < optHexPrismCrossSection(dn, 0.2) / halfSurface(0.2) ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    const m = [0, 1, 2].map((c) => mean(px.map((p) => p.bits[c])));
    const detail = `plate ${m[0].toFixed(4)}  squat ${m[1].toFixed(4)}  naive plate ${m[2].toFixed(4)} ` +
      `(1/2 is Cauchy; ${px.length} samples)`;
    check('mean cross-section of a uniformly rotated plate is a quarter of its surface (Cauchy, 0.01)',
      Math.abs(m[0] - 0.5) < 0.01, detail);
    check('and of a squat prism', Math.abs(m[1] - 0.5) < 0.01, detail);
    check('three uniform Euler angles miss it (control)', m[2] - 0.5 > 0.04, detail);
  }

  // --- 1b. the WHOLE rotation is Haar-uniform, not just one axis ----------------
  {
    // Check 1 sees only R^T(-z), one row of R — found by review: a frame built
    // from a uniform direction and a cross product with a fixed vector passes it,
    // with every roll about that direction determined by the direction. Haar
    // measure on SO(3) pins the whole matrix: the rotation angle has density
    // (1 - cos t) / pi, so E[trace] = 0 and E[trace^2] = 1. As Bernoulli means,
    // (trace + 1) / 4 averages 1/4 and trace^2 / 9 averages 1/9. Measured in numpy:
    // the cross-product frame gives 0.348 and 0.163, naive Euler 0.250 and 0.139.
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'sample/rotation.glsl'],
      body: `
vec3 u = hash33(vec3(pix + 0.5, 31.0));
vec3 v = hash33(vec3(pix + 0.5, 32.0));
mat3 R = smpRotUniform(u);
float tr = R[0][0] + R[1][1] + R[2][2];
mat3 E = transpose(R) * R - mat3(1.0);
float orth = max(max(length(E[0]), length(E[1])), length(E[2]));
// 3e-3, and the driver is why: SwiftShader's sin and cos are approximations —
// sin^2 + cos^2 misses 1 by more than 1e-5 on 97% of angles — so R^T R misses
// I by up to 2e-3 (measured; 84% of samples over 1e-4). A wrong construction
// misses by order one.
ok = vec3(v.x < (tr + 1.0) / 4.0 ? 1.0 : 0.0,
          v.y < tr * tr / 9.0 ? 1.0 : 0.0,
          (orth < 3.0e-3 && abs(determinant(R) - 1.0) < 3.0e-3) ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    const m1 = mean(px.map((p) => p.bits[0]));
    const m2 = mean(px.map((p) => p.bits[1]));
    const detail = `E[(tr+1)/4] ${m1.toFixed(4)} (1/4)  E[tr^2/9] ${m2.toFixed(4)} (1/9)`;
    check('the rotation angle is Haar-distributed: E[trace] = 0 (0.006)', Math.abs(m1 - 0.25) < 0.006, detail);
    check('and E[trace^2] = 1 (0.006)', Math.abs(m2 - 1 / 9) < 0.006, detail);
    check('and every sample is a proper rotation', px.every((p) => p.bits[2]),
      `${px.filter((p) => !p.bits[2]).length} of ${px.length} not orthonormal with det +1`);
  }

  // --- 2. the entry face goes by projected area ---------------------------------
  {
    // Sixteen fixed directions, polar angle 0..90 degrees off the c-axis at an
    // azimuth of 20 degrees, one per pixel column modulo 16: 4096 entries each,
    // so a fraction's sigma is under 0.008 and 0.035 is four and a half. Blue is
    // the control's choice of face — by area alone among the faces that face
    // the beam — and only directions where the two rules differ by more than
    // 0.1 can show it.
    const H = 0.5;
    const dirOf = (k: number) => {
      const th = ((k + 0.5) / 16) * (Math.PI / 2), ph = (20 * Math.PI) / 180;
      return [-Math.sin(th) * Math.cos(ph), -Math.sin(th) * Math.sin(ph), -Math.cos(th)];
    };
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/prism.glsl'],
      decls: `
const float H = ${H.toFixed(1)};
int areaOnlyFace(vec3 d, float u) {
    float tot = 0.0;
    for (int f = 0; f < 8; ++f) if (dot(optHexNormal(f), d) < 0.0) tot += optHexArea(f, H);
    float run = 0.0;
    int face = -1;
    for (int f = 0; f < 8; ++f) {
        if (dot(optHexNormal(f), d) < 0.0) {
            run += optHexArea(f, H);
            if (face < 0 && u * tot < run) face = f;
        }
    }
    return face;
}
`,
      body: `
float k = mod(pix.x, 16.0);
float th = (k + 0.5) / 16.0 * 1.5707963, ph = radians(20.0);
vec3 d = -vec3(sin(th) * cos(ph), sin(th) * sin(ph), cos(th));
vec3 u = hash33(vec3(pix + 0.5, 5.0));
vec3 p; float x;
int f = optHexPrismEnter(d, H, u, p, x);
vec3 nf = optHexNormal(f);
bool onFace = abs(dot(p, nf) - optHexOffset(f, H)) < 1.0e-4 && dot(nf, d) < 0.0;
bool inside = abs(p.z) <= H + 1.0e-4;
for (int j = 0; j < 6; ++j) inside = inside && dot(p, optHexNormal(j)) <= 1.0 + 1.0e-4;
bool sameX = abs(x - optHexPrismCrossSection(d, H)) < 1.0e-5;
ok = vec3(f >= 6 ? 1.0 : 0.0, (onFace && inside && sameX) ? 1.0 : 0.0, areaOnlyFace(d, u.x) >= 6 ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    let worst = 0, controlCaught = 0, distinguishable = 0;
    const rows: string[] = [];
    for (let k = 0; k < 16; k++) {
      const cls = px.filter((p) => p.x % 16 === k);
      const d = dirOf(k);
      const closed = (HEX_AREA * Math.abs(d[2])) / xsec(d, H);
      let side = 0;
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3;
        if (Math.cos(a) * d[0] + Math.sin(a) * d[1] < 0) side += EDGE * 2 * H;
      }
      const areaRule = HEX_AREA / (HEX_AREA + side);
      const got = mean(cls.map((p) => p.bits[0]));
      const wrong = mean(cls.map((p) => p.bits[2]));
      worst = Math.max(worst, Math.abs(got - closed));
      if (Math.abs(areaRule - closed) > 0.1) {
        distinguishable++;
        if (Math.abs(wrong - closed) > 0.035) controlCaught++;
      }
      if (k % 5 === 0) rows.push(`${(((k + 0.5) / 16) * 90).toFixed(0)} deg: ${got.toFixed(3)} vs ${closed.toFixed(3)}`);
    }
    check('the entry face is chosen with probability proportional to projected area (0.035)',
      worst < 0.035, `worst ${worst.toFixed(4)}; ${rows.join('; ')}`);
    check('and the entry point lies on that face, which faces the beam',
      px.every((p) => p.bits[1]), `${px.filter((p) => !p.bits[1]).length} of ${px.length} off the face`);
    check('choosing by area alone fails the same threshold (control)',
      distinguishable > 0 && controlCaught === distinguishable,
      `${controlCaught} of ${distinguishable} distinguishable directions caught`);
  }

  // --- 2b. and the entry POINT is uniform on its face ------------------------------
  {
    // Check 2 sees only which face — found by review: an unfolded triangle
    // sampler (b2 = u (1 - b1)) still lands every point on the face. Straight
    // down, every photon enters the top hexagon, where a uniform point has
    // E[r^2] = (5/12) R^2 for circumradius R (the unfolded sampler: 0.527 R^2).
    // Head-on along -x, photons enter side faces, where the lateral and vertical
    // offsets are each uniform and |2 s| and |z| / halfH average 1/2.
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/prism.glsl'],
      body: `
float H = 0.6;
vec3 v = hash33(vec3(pix + 0.5, 41.0));
vec3 p; float x;
optHexPrismEnter(vec3(0.0, 0.0, -1.0), H, hash33(vec3(pix + 0.5, 42.0)), p, x);
float r2 = dot(p.xy, p.xy) / (OPT_HEX_EDGE * OPT_HEX_EDGE);
vec3 q; float x2;
int f = optHexPrismEnter(vec3(-1.0, 0.0, 0.0), H, hash33(vec3(pix + 0.5, 43.0)), q, x2);
vec3 nf = optHexNormal(f);
float lateral = abs(2.0 * dot(q, vec3(-nf.y, nf.x, 0.0)) / OPT_HEX_EDGE);
ok = vec3(v.x < r2 ? 1.0 : 0.0, v.y < lateral ? 1.0 : 0.0, v.z < abs(q.z) / H ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    const m = [0, 1, 2].map((c) => mean(px.map((p) => p.bits[c])));
    const detail = `basal E[r^2/R^2] ${m[0].toFixed(4)} (5/12 = 0.4167)  side lateral ${m[1].toFixed(4)}  side height ${m[2].toFixed(4)} (1/2)`;
    check('entry points are uniform on the hexagon (E[r^2] = 5/12 R^2, 0.008)', Math.abs(m[0] - 5 / 12) < 0.008, detail);
    check('and on the side faces, across and up (0.008)',
      Math.abs(m[1] - 0.5) < 0.008 && Math.abs(m[2] - 0.5) < 0.008, detail);
  }

  // --- 3. with the optics switched off, the prism is the identity ---------------
  {
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/prism.glsl'],
      body: `
vec3 r = hash33(vec3(pix + 0.5, 3.0));
float z = r.x * 2.0 - 1.0, a = r.y * 6.2831853;
vec3 d = vec3(sqrt(max(0.0, 1.0 - z * z)) * vec2(cos(a), sin(a)), z);
float h = 0.1 + 2.0 * r.z;
uint rng = hashU22(uvec2(pix)).x;
vec3 o; float xs;
bool v1 = optHexPrismTrace(d, 1.0, h, hash33(vec3(pix, 9.0)), rng, o, xs);
vec3 q; float x2;
bool v2 = optHexPrismTrace(d, 1.31, h, hash33(vec3(pix, 11.0)), rng, q, x2);
// 1e-3, NOT 1e-4, AND THE REASON IS THE DRIVER. SwiftShader's normalize() is a
// fast reciprocal square root good to about 2.5e-4: measured on refraction at
// eta = 1, where the transmitted vector equals the incident one to 1e-7 before
// normalising and differs by up to 3e-4 after — 23% of pixels over 1e-4, none
// over 3e-4. The first version of this check read that as photons deviating.
ok = vec3((v1 && length(o - d) < 1.0e-3 && !any(isnan(o))) ? 1.0 : 0.0,
          (!v2 || (abs(length(q) - 1.0) < 1.0e-3 && !any(isnan(q)))) ? 1.0 : 0.0,
          v2 ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    const lost = 1 - mean(px.map((p) => p.bits[2]));
    check('at n = 1 every photon leaves along the direction it came in',
      px.every((p) => p.bits[0]), `${px.filter((p) => !p.bits[0]).length} of ${px.length} deviated`);
    check('at ice\'s index every photon that leaves has a unit direction',
      px.every((p) => p.bits[1]), `${px.filter((p) => !p.bits[1]).length} of ${px.length} not unit`);
    check('and fewer than 0.5% are still inside after the bounce limit', lost < 0.005,
      `${(lost * 100).toFixed(2)}% lost (the prototype: 0.30% for a squat prism)`);
  }

  // --- 3b. the exit search finds the NEAREST face -----------------------------------
  {
    // Check 3 at n = 1 cannot see the exit search — found by review: refraction
    // at eta = 1 returns the incident direction for any face, so a search that
    // picked the farthest face would pass it. Here a random interior point and
    // direction: the hit point must lie on the returned face and inside every
    // other face's plane. The control picks the farthest candidate instead.
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/prism.glsl'],
      decls: `
int farthest(vec3 p, vec3 d, float h, out float tOut) {
    tOut = -1.0; int face = -1;
    for (int f = 0; f < 8; ++f) {
        vec3 n = optHexNormal(f); float nd = dot(n, d);
        if (nd > 1.0e-7) { float t = (optHexOffset(f, h) - dot(p, n)) / nd; if (t > tOut) { tOut = t; face = f; } }
    }
    return face;
}
bool onAndInside(vec3 q, int f, float h) {
    bool ok1 = abs(dot(q, optHexNormal(f)) - optHexOffset(f, h)) < 1.0e-4;
    for (int k = 0; k < 8; ++k) ok1 = ok1 && dot(q, optHexNormal(k)) <= optHexOffset(k, h) + 1.0e-4;
    return ok1;
}
`,
      body: `
vec3 r = hash33(vec3(pix + 0.5, 51.0));
vec3 w = hash33(vec3(pix + 0.5, 52.0));
float h = 0.2 + 1.8 * r.z;
float rad = 0.95 * sqrt(r.x), ang = 6.2831853 * r.y;
vec3 p = vec3(rad * cos(ang), rad * sin(ang), (2.0 * w.z - 1.0) * 0.95 * h);
float z = 2.0 * w.x - 1.0, a = 6.2831853 * w.y;
vec3 d = vec3(sqrt(max(0.0, 1.0 - z * z)) * vec2(cos(a), sin(a)), z);
float t; int f = optHexPrismExit(p, d, h, t);
float t2; int g = farthest(p, d, h, t2);
ok = vec3((f >= 0 && t >= 0.0 && onAndInside(p + t * d, f, h)) ? 1.0 : 0.0,
          onAndInside(p + t2 * d, g, h) ? 1.0 : 0.0,
          1.0);
`,
    }, PROBE);
    const px = pixels(img);
    const bad = px.filter((p) => !p.bits[0]).length;
    const ctl = px.filter((p) => !p.bits[1]).length;
    check('the exit point lies on the returned face and inside every other', bad === 0, `${bad} of ${px.length} wrong`);
    check('and choosing the farthest candidate fails it (control)', ctl > px.length / 2,
      `${ctl} of ${px.length} caught`);
  }

  // --- 4. the circumzenithal arc's exact cutoff -----------------------------------
  {
    // Exactly vertical plates, free spin, n at 550 nm, one photon per pixel.
    // The window is within 3 degrees of the sun's azimuth and more than 10
    // degrees above the sun (and above 50). The lower half of the canvas puts
    // the sun between 33 and 45 degrees, and NOT ONE photon may land in it. The
    // first version ran the sun to 60 with a fixed window above 50, which then
    // contained the sun itself and everything scattered a few degrees from it.
    // The upper half puts the sun between 10 and 30, where the arc exists;
    // every photon landing there must sit on the closed form — the arc is a
    // circle of constant elevation, so this is an identity per photon, not a
    // mean.
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/prism.glsl', 'sample/rotation.glsl'],
      decls: `
const float N550 = ${nIce(550).toFixed(6)};
`,
      body: `
bool high = pix.y < 0.5 * n;
float elev = high ? 33.0 + 12.0 * (pix.x + 0.5) / n : 10.0 + 20.0 * (pix.x + 0.5) / n;
float e = radians(elev);
vec3 sun = vec3(cos(e), 0.0, sin(e));
vec3 u = hash33(vec3(pix + 0.5, 7.0));
mat3 R = smpRotAxisAngle(vec3(0.0, 0.0, 1.0), 6.2831853 * u.x);
uint rng = hashU22(uvec2(pix) + 17u).x;
vec3 o; float xs;
bool v = optHexPrismTrace(transpose(R) * (-sun), N550, 0.2, hash33(vec3(pix + 0.5, 8.0)), rng, o, xs);
vec3 sky = -(R * o);
// atan, not asin: scale-invariant against normalize()'s length error (found
// by review; the 0.05-degree identity would otherwise flake near 30 degrees).
float el = degrees(atan(sky.z, length(sky.xy)));
float az = degrees(atan(sky.y, sky.x));
bool landed = v && abs(az) < 3.0 && el > max(50.0, elev + 10.0);
float ce = cos(e);
float predicted = degrees(asin(sqrt(max(N550 * N550 - ce * ce, 0.0))));
ok = vec3(high && landed ? 0.0 : 1.0,
          (!high && landed && abs(el - predicted) >= 0.05) ? 0.0 : 1.0,
          (!high && landed) ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    const landedLow = px.filter((p) => p.bits[2]).length;
    check('above a sun elevation of 32.2 degrees no photon reaches the circumzenithal arc',
      px.every((p) => p.bits[0]), `${px.filter((p) => !p.bits[0]).length} landed`);
    check('below it every photon on the arc stands at sin h = sqrt(n^2 - cos^2 e) (0.05 degrees)',
      px.every((p) => p.bits[1]) && landedLow > 50,
      `${px.filter((p) => !p.bits[1]).length} off the closed form, of ${landedLow} on the arc`);
  }

  // --- A1. Chapman's function against quadrature ------------------------------------
  {
    // 108 cases: both scale heights, seven altitudes up to the 60 km the sky
    // march reaches, zenith to just below the horizontal. The reference is a
    // 20000-step quadrature here in Node with no top; the shader's closed form
    // must match it to 0.3% (float64 measured 0.13% worst). The control is the
    // flat-earth secant, H e^(-h/H) / mu, which must fail near the horizon —
    // the only place the curvature matters, and the only place a low sun's
    // light passes.
    const cases: { h: number; mu: number; H: number; ref: number }[] = [];
    for (const H of [HR, HM]) {
      for (const h of [0, 300, 3000, 9000, 20000, 40000, 60000]) {
        for (const mu of [1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.0, -0.02]) {
          const ref = columnNumeric(h, mu, H);
          if (Number.isFinite(ref)) cases.push({ h, mu, H, ref });
        }
      }
    }
    const img = await runProbe(s, {
      includes: ['optics/atmosphere.glsl'],
      decls: `
const int NC = ${cases.length};
const float CH[${cases.length}] = float[](${cases.map((c) => c.h.toFixed(1)).join(', ')});
const float CMU[${cases.length}] = float[](${cases.map((c) => c.mu.toFixed(4)).join(', ')});
const float CHS[${cases.length}] = float[](${cases.map((c) => c.H.toFixed(1)).join(', ')});
const float CREF[${cases.length}] = float[](${cases.map((c) => c.ref.toExponential(7)).join(', ')});
`,
      body: `
int k = int(mod(pix.x + pix.y * n, float(NC)));
float got = optColumn(CH[k], CMU[k], CHS[k], 6360.0e3);
float secantCol = CHS[k] * exp(-CH[k] / CHS[k]) / max(CMU[k], 1.0e-6);
bool nearHorizon = CMU[k] <= 0.05;
ok = vec3(abs(got / CREF[k] - 1.0) < 3.0e-3 ? 1.0 : 0.0,
          (!nearHorizon || abs(secantCol / CREF[k] - 1.0) > 3.0e-3) ? 1.0 : 0.0,
          optColumn(CH[k], -0.2, CHS[k], 6360.0e3) > 1.0e29 ? 1.0 : 0.0);
`,
    }, 64);
    const px = pixels(img);
    check('Chapman\'s function matches quadrature along every ray, horizon included (0.3%)',
      px.every((p) => p.bits[0]), `${px.filter((p) => !p.bits[0]).length} of ${px.length} off, ${cases.length} cases`);
    check('the flat-earth secant fails the same bound near the horizon (control)', px.every((p) => p.bits[1]),
      `${px.filter((p) => !p.bits[1]).length} near-horizon cases where the secant passed`);
    check('a ray into the ground carries no column through', px.every((p) => p.bits[2]));
  }

  // --- A2. the phase functions are normalised ------------------------------------------
  {
    // cos(theta) uniform on [-1, 1] and the bit (v < p / pmax): its mean is
    // 1 / (4 pi pmax) exactly when p integrates to one over the sphere.
    const g = 0.76;
    const pmaxR = (2 * 3) / (16 * Math.PI);
    const pmaxM = ((3 / (8 * Math.PI)) * (1 - g * g) * 2) / ((2 + g * g) * (1 - g) ** 3);
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/atmosphere.glsl'],
      body: `
vec3 u = hash33(vec3(pix + 0.5, 61.0));
float c = 2.0 * u.x - 1.0;
ok = vec3(u.y < optPhaseRayleigh(c) / ${pmaxR.toFixed(9)} ? 1.0 : 0.0,
          u.z < optPhaseCornetteShanks(c, ${g}) / ${pmaxM.toFixed(9)} ? 1.0 : 0.0, 1.0);
`,
    }, PROBE);
    const px = pixels(img);
    const mR = mean(px.map((p) => p.bits[0])) * 4 * Math.PI * pmaxR;
    const mM = mean(px.map((p) => p.bits[1])) * 4 * Math.PI * pmaxM;
    check('the Rayleigh phase function integrates to one (1%)', Math.abs(mR - 1) < 0.01, mR.toFixed(4));
    check('and Cornette-Shanks at g = 0.76 (8%: its peak makes the estimate noisy)', Math.abs(mM - 1) < 0.08, mM.toFixed(4));
  }

  // --- A2b. and shaped as their closed forms say ------------------------------------
  {
    // Normalisation says nothing about the shape: a constant 1 / (4 pi) passes
    // it. Three properties that do: Rayleigh's forward / sideways ratio is
    // exactly 2; Cornette-Shanks' forward / backward ratio is ((1 + g) / (1 - g))^3;
    // and its asymmetry parameter <cos theta> is 3g (4 + g^2) / (5 (2 + g^2))
    // (Cornette & Shanks 1992) — 0.810 at g = 0.76, against Henyey-Greenstein's
    // 0.76. The last by the same Bernoulli bit on (1 + cos) / 2.
    const g = 0.76;
    const pmaxM = ((3 / (8 * Math.PI)) * (1 - g * g) * 2) / ((2 + g * g) * (1 - g) ** 3);
    const fb = ((1 + g) / (1 - g)) ** 3;
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/atmosphere.glsl'],
      body: `
vec3 u = hash33(vec3(pix + 0.5, 67.0));
float c = 2.0 * u.x - 1.0;
float pm = optPhaseCornetteShanks(c, ${g});
ok = vec3(u.y < pm * 0.5 * (1.0 + c) / ${pmaxM.toFixed(9)} ? 1.0 : 0.0,
          abs(optPhaseRayleigh(1.0) / optPhaseRayleigh(0.0) - 2.0) < 1.0e-4 ? 1.0 : 0.0,
          abs(optPhaseCornetteShanks(1.0, ${g}) / optPhaseCornetteShanks(-1.0, ${g}) / ${fb.toFixed(6)} - 1.0) < 1.0e-3 ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    const asym = 2 * mean(px.map((q) => q.bits[0])) * 4 * Math.PI * pmaxM - 1;
    const want = (3 * g * (4 + g * g)) / (5 * (2 + g * g));
    check('the phase functions have their closed shapes: Rayleigh forward / sideways = 2, ' +
      'Cornette-Shanks forward / backward = ((1+g)/(1-g))^3',
      px.every((q) => q.bits[1] && q.bits[2]));
    check('and Cornette-Shanks\' asymmetry is 3g(4+g^2)/(5(2+g^2)), not g (0.03)',
      Math.abs(asym - want) < 0.03 && Math.abs(asym - g) > 0.03, `${asym.toFixed(4)} vs ${want.toFixed(4)} (HG ${g})`);
  }

  // --- A3. the slab's limits -----------------------------------------------------------
  {
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/atmosphere.glsl'],
      body: `
vec3 u = hash33(vec3(pix + 0.5, 71.0));
float muS = 0.05 + 0.95 * u.x, muV = 0.05 + 0.95 * u.y;
float thin = optSlabSingleScatter(muS, muV, 1.0e-4) / (1.0e-4 / muV);
float tau = 0.6 * u.z;
float at = optSlabSingleScatter(muS, muS, tau);
float near = optSlabSingleScatter(muS, muS * (1.0 + 3.0e-4), tau);
float grazing = optSlabSingleScatter(muS, 1.0e-6, tau);
ok = vec3(abs(thin - 1.0) < 3.0e-3 ? 1.0 : 0.0,
          abs(near - at) <= 2.0e-3 * max(at, 1.0e-6) ? 1.0 : 0.0,
          (grazing >= 0.0 && grazing <= 1.0) ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    check('the slab\'s thin limit is tau / muV (0.3%)', px.every((p) => p.bits[0]),
      `${px.filter((p) => !p.bits[0]).length} off`);
    check('and it is continuous where muS = muV', px.every((p) => p.bits[1]), `${px.filter((p) => !p.bits[1]).length} off`);
    check('and finite at the horizon, never above one', px.every((p) => p.bits[2]), `${px.filter((p) => !p.bits[2]).length} off`);
  }


  // --- A3b. the slab against its textbook form, and where that form overflows ---------
  {
    // Where the textbook form is well conditioned — tau of at least 0.2 and
    // the two cosines a tenth apart — the rewritten one must agree with it to
    // 0.2%. The textbook form is asymmetric in muS and muV, so this is what
    // catches an attenuation taken from the wrong leg. And at a sun on the
    // horizon over a line of sight well above it, y is near -1500: the first
    // version's g(y) overflowed there and returned NaN.
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/atmosphere.glsl'],
      body: `
vec3 u = hash33(vec3(pix + 0.5, 73.0));
float muS = 0.1 + 0.9 * u.x, muV = 0.1 + 0.9 * u.y, tau = 0.2 + 0.4 * u.z;
float book = muS / (muS - muV) * (exp(-tau / muS) - exp(-tau / muV));
bool apart = abs(muS - muV) > 0.1;
float muVl = 0.05 + 0.95 * u.y, tl = 0.05 + 0.55 * u.z;
float low = optSlabSingleScatter(0.0, muVl, tl);       // muS clamps to 1e-4
float lowRef = 1.0e-4 / muVl * exp(-tl / muVl);        // the limit, to O(muS / muV)
float high = optSlabSingleScatter(0.05 + 0.95 * u.x, 0.0, 0.05 + 0.55 * u.z);
ok = vec3((!apart || abs(optSlabSingleScatter(muS, muV, tau) / book - 1.0) < 2.0e-3) ? 1.0 : 0.0,
          abs(low / lowRef - 1.0) < 0.01 ? 1.0 : 0.0,
          (high >= 0.0 && high <= 1.0) ? 1.0 : 0.0);
`,
    }, PROBE);
    const px = pixels(img);
    check('the slab matches its textbook form where that is well conditioned (0.2%)', px.every((p) => p.bits[0]),
      `${px.filter((p) => !p.bits[0]).length} off`);
    check('and a sun on the horizon gives its limit (muS / muV) e^(-tau / muV), not NaN (1%)',
      px.every((p) => p.bits[1] && p.bits[2]),
      `${px.filter((p) => !p.bits[1]).length} sun-on-horizon, ${px.filter((p) => !p.bits[2]).length} grazing off`);
  }

  check('no console errors from the probes', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));
} finally {
  await s.close();
}

// ---------------------------------------------------------------------------
// The piece itself: run the scatter pass and read the accumulated field.
// A fresh session, for the reason crystal.test.ts gives: the probes above write
// and delete temporary pieces, and the dev server's reload can land late.
// ---------------------------------------------------------------------------

interface Field { width: number; height: number; a: number[]; frames: number; elLo: number; elHi: number }

/**
 * The achromatic channel of the accumulator, divided by the frame count: the
 * orientation-averaged cross-section in apothem^2 per steradian, per texel.
 */
async function field(
  p: Session, values: Record<string, number>, grid: number, w: number, h: number, frame: number,
): Promise<Field> {
  const out = await p.page.evaluate(([values, grid, w, h, frame]) => {
    const pa = window.__pa;
    const res = pa.loadValues({ ...(values as Record<string, unknown>), uDecay: 1 });
    pa.setPassSize('halo', grid as number);
    pa.setPassSize('accum', grid as number);
    pa.seekTo(w as number, h as number, frame as number);
    const st = pa.passState('accum');
    const a = new Array(st.width * st.height);
    for (let i = 0; i < a.length; i++) a[i] = st.data[4 * i + 3];
    return { width: st.width, height: st.height, a, unknown: res.unknown, changed: res.changed };
  }, [values, grid, w, h, frame] as const);
  if (out.unknown.length || out.changed.length) {
    throw new Error(`parameters did not land: unknown ${out.unknown}, changed ${out.changed}`);
  }
  const frames = frame + 1;
  return {
    width: out.width, height: out.height, a: out.a.map((v: number) => v / frames), frames,
    elLo: values.uElLo, elHi: values.uElHi,
  };
}

/** Texel centre -> (azimuth, elevation) in radians, and the texel's solid angle. */
function texel(f: Field, i: number, j: number): { az: number; el: number; dOmega: number } {
  const short = Math.min(f.width, f.height);
  const k = ((f.elHi - f.elLo) / DEG) / (f.height / short); // radians per art unit
  const ax = (i + 0.5 - f.width / 2) / short;
  const ay = (j + 0.5 - f.height / 2) / short;
  const el = ay * k + (0.5 * (f.elLo + f.elHi)) / DEG;
  const kt = k / short;
  return { az: ax * k, el, dOmega: kt * kt * Math.cos(el) };
}

/** Density per steradian against scattering angle, in `bin`-degree bins. */
function byScatteringAngle(f: Field, sunDeg: number, bin: number): { at: number[]; density: number[] } {
  const e = sunDeg / DEG;
  const sun = [Math.cos(e), 0, Math.sin(e)];
  const nb = Math.ceil(180 / bin);
  const wsum = new Array(nb).fill(0);
  const osum = new Array(nb).fill(0);
  for (let j = 0; j < f.height; j++) {
    for (let i = 0; i < f.width; i++) {
      const t = texel(f, i, j);
      const s = [Math.cos(t.el) * Math.cos(t.az), Math.cos(t.el) * Math.sin(t.az), Math.sin(t.el)];
      const c = Math.max(-1, Math.min(1, s[0] * sun[0] + s[1] * sun[1] + s[2] * sun[2]));
      const b = Math.min(nb - 1, Math.floor((Math.acos(c) * DEG) / bin));
      wsum[b] += f.a[j * f.width + i] * t.dOmega;
      osum[b] += t.dOmega;
    }
  }
  return {
    at: wsum.map((_, b) => (b + 0.5) * bin),
    density: wsum.map((w, b) => (osum[b] > 0 ? w / osum[b] : 0)),
  };
}

/** First bin centre in [lo, hi] where the profile reaches half its maximum there. */
function innerEdge(at: number[], v: number[], lo: number, hi: number): number {
  let peak = 0;
  for (let b = 0; b < at.length; b++) if (at[b] >= lo && at[b] <= hi) peak = Math.max(peak, v[b]);
  for (let b = 0; b < at.length; b++) if (at[b] >= lo && at[b] <= hi && v[b] >= 0.5 * peak) return at[b];
  return NaN;
}

const RANDOM = { uPlates: 0, uColumns: 0, uTiltLog: 0, uSplat: 2 };
const PLATES = { uPlates: 1, uColumns: 0, uTiltLog: Math.log10(0.2), uSplat: 2 };

const p = await launch(5253);
try {
  await p.open('?p=015');
  const err = await p.page.evaluate(() => window.__pa.error);
  if (!check('015 compiles', !err, err ?? '')) throw new Error(err ?? 'compile');

  // --- 5. the 22-degree halo's inner edge, per wavelength ---------------------------
  {
    const t0 = Date.now();
    const edges: Record<number, number> = {};
    for (const nm of [450, 650]) {
      const f = await field(p, { ...RANDOM, uSun: 20, uMono: nm, uElLo: 0, uElHi: 50 }, 500, 500, 500, 39);
      const prof = byScatteringAngle(f, 20, 0.1);
      edges[nm] = innerEdge(prof.at, prof.density, 15, 30);
    }
    const pred = { 450: dmin(nIce(450), Math.PI / 3), 650: dmin(nIce(650), Math.PI / 3) };
    const detail = `450 nm ${edges[450].toFixed(2)} vs ${pred[450].toFixed(2)}, ` +
      `650 nm ${edges[650].toFixed(2)} vs ${pred[650].toFixed(2)} (${((Date.now() - t0) / 1000).toFixed(0)}s)`;
    check('the 22-degree halo\'s inner edge is the 60-degree minimum deviation (within 0.3)',
      Math.abs(edges[450] - pred[450]) < 0.3 && Math.abs(edges[650] - pred[650]) < 0.3, detail);
    // The half-maximum criterion and the splat bias both edges the same way, so
    // their DIFFERENCE is the sharper test of the dispersion.
    const dEdge = edges[450] - edges[650];
    const dPred = pred[450] - pred[650];
    check('and blue sits outside red by the dispersion of ice (within 0.15)',
      Math.abs(dEdge - dPred) < 0.15, `${dEdge.toFixed(2)} vs ${dPred.toFixed(2)} degrees`);
  }

  // --- 6. the parhelia, and the Bravais effective index ------------------------------
  {
    const rows: string[] = [];
    let worst = 0;
    for (const e of [15, 28]) {
      const f = await field(p, { ...PLATES, uSun: e, uMono: 650, uElLo: 0, uElHi: 50 }, 500, 1000, 500, 29);
      const bin = 0.1;
      const nb = 600; // |az| 0 .. 60
      const prof = new Array(nb).fill(0);
      for (let j = 0; j < f.height; j++) {
        for (let i = 0; i < f.width; i++) {
          const t = texel(f, i, j);
          if (Math.abs(t.el * DEG - e) >= 0.6) continue;
          const b = Math.floor(Math.abs(t.az * DEG) / bin);
          if (b < nb) prof[b] += f.a[j * f.width + i] * t.dOmega;
        }
      }
      const at = prof.map((_, b) => (b + 0.5) * bin);
      const edge = innerEdge(at, prof, 5, 50);
      const n = nIce(650);
      const er = e / DEG;
      const nb2 = Math.sqrt(n * n - Math.sin(er) ** 2) / Math.cos(er);
      const pred = dmin(nb2, Math.PI / 3);
      worst = Math.max(worst, Math.abs(edge - pred));
      rows.push(`sun ${e}: ${edge.toFixed(2)} vs ${pred.toFixed(2)}`);
    }
    check('the parhelia stand off the sun by the Bravais minimum deviation (within 0.25)',
      worst < 0.25, rows.join('; '));
  }

  // --- 7. the circumzenithal arc, through the piece -------------------------------------
  {
    const e = 20;
    const f = await field(p, { ...PLATES, uSun: e, uMono: 550, uElLo: 0, uElHi: 90 }, 600, 600, 600, 29);
    let w = 0, we = 0;
    for (let j = 0; j < f.height; j++) {
      for (let i = 0; i < f.width; i++) {
        const t = texel(f, i, j);
        if (Math.abs(t.az * DEG) < 3 && t.el * DEG > 50) {
          const x = f.a[j * f.width + i] * t.dOmega;
          w += x;
          we += x * t.el * DEG;
        }
      }
    }
    const n = nIce(550);
    const pred = Math.asin(Math.sqrt(n * n - Math.cos(e / DEG) ** 2)) * DEG;
    const got = we / w;
    check('the circumzenithal arc stands where the closed form puts it, through the piece (within 0.3)',
      w > 0 && Math.abs(got - pred) < 0.3, `${got.toFixed(2)} vs ${pred.toFixed(2)} degrees`);
  }

  // --- 9. columns: the upper tangent arc touches the 22-degree halo -------------------------
  // --- 10. and the tilt spread reaches both crystal classes -----------------------------------
  {
    // Columns lying flat with their axes across the sun's vertical plane see a
    // true 60-degree prism in that plane, so the upper tangent arc's apex is the
    // minimum deviation itself, straight above the sun. Every check before this
    // ran plates or random crystals only — found by review: tipping the columns
    // about their own axis (a spin, which changes nothing) passed everything.
    //
    // Then the tilt spread, for each class: going from 0.2 to 3 degrees has to
    // smear the arc it draws, so the density in a fixed window on it falls. The
    // two runs draw the SAME random numbers — the tilt is |N(0,1)| times sigma
    // whatever sigma is — so a spread wired to nothing, or applied about the
    // wrong axis, gives the same field to the last bit and a ratio of exactly 1.
    // Measured: 0.894 for the columns' apex window and 0.613 for the parhelia.
    // The bound is 0.98, not something halfway: the no-op is exactly 1, the
    // runs are deterministic, and the column apex is a minimum-deviation edge
    // that the tilt broadens only gently.
    const e = 15;
    const apex = async (tiltDeg: number) => {
      const f = await field(p, { uPlates: 0, uColumns: 1, uTiltLog: Math.log10(tiltDeg), uSplat: 2,
        uSun: e, uMono: 550, uElLo: 0, uElHi: 50 }, 500, 500, 500, 29);
      const bin = 0.1, prof = new Array(400).fill(0), area = new Array(400).fill(0);
      for (let j = 0; j < f.height; j++) {
        for (let i = 0; i < f.width; i++) {
          const t = texel(f, i, j);
          if (Math.abs(t.az * DEG) >= 0.5) continue;
          const b = Math.floor((t.el * DEG - e) / bin);
          if (b >= 0 && b < 400) { prof[b] += f.a[j * f.width + i] * t.dOmega; area[b] += t.dOmega; }
        }
      }
      const dens = prof.map((w, b) => (area[b] > 0 ? w / area[b] : 0));
      const at = dens.map((_, b) => (b + 0.5) * bin);
      // The window: the first degree above the minimum deviation, where the
      // sharp arc piles up.
      const lo = Math.floor(dmin(nIce(550), Math.PI / 3) / bin);
      let w = 0, o = 0;
      for (let b = lo; b < lo + 10; b++) { w += prof[b]; o += area[b]; }
      return { edge: innerEdge(at, dens, 15, 30), window: w / o };
    };
    const sharp = await apex(0.2);
    const smeared = await apex(3);
    const pred = dmin(nIce(550), Math.PI / 3);
    check('the upper tangent arc\'s apex stands one minimum deviation above the sun (within 0.3)',
      Math.abs(sharp.edge - pred) < 0.3, `${sharp.edge.toFixed(2)} vs ${pred.toFixed(2)} degrees above`);
    check('and a wider tilt spread smears it (window density ratio below 0.98)',
      smeared.window < 0.98 * sharp.window,
      `${sharp.window.toFixed(2)} at 0.2 degrees, ${smeared.window.toFixed(2)} at 3: ratio ${(smeared.window / sharp.window).toFixed(3)}`);

    const parhelion = async (tiltDeg: number) => {
      const f = await field(p, { ...PLATES, uTiltLog: Math.log10(tiltDeg), uSun: e, uMono: 550, uElLo: 0, uElHi: 50 },
        500, 1000, 500, 29);
      let w = 0, o = 0;
      for (let j = 0; j < f.height; j++) {
        for (let i = 0; i < f.width; i++) {
          const t = texel(f, i, j);
          const az = Math.abs(t.az * DEG);
          if (Math.abs(t.el * DEG - e) < 0.5 && az > 22 && az < 26) { w += f.a[j * f.width + i] * t.dOmega; o += t.dOmega; }
        }
      }
      return w / o;
    };
    const pSharp = await parhelion(0.2);
    const pSmeared = await parhelion(3);
    check('and for plates: a wider tilt spread smears the parhelia (ratio below 0.98)',
      pSmeared < 0.98 * pSharp,
      `${pSharp.toFixed(2)} at 0.2 degrees, ${pSmeared.toFixed(2)} at 3: ratio ${(pSmeared / pSharp).toFixed(3)}`);
  }

  // --- 8. the field integrates to Cauchy, and has the prototype's shape ----------------
  {
    const t0 = Date.now();
    const f = await field(p, { ...RANDOM, uSun: 20, uMono: 550, uElLo: -90, uElHi: 90 }, 720, 1440, 720, 39);
    let total = 0;
    for (let j = 0; j < f.height; j++) {
      for (let i = 0; i < f.width; i++) total += f.a[j * f.width + i] * texel(f, i, j).dOmega;
    }
    const expected = (surface(1) / 4) * (1 - NUMPY.forward - NUMPY.lost);
    check('the field integrates to a quarter of the surface times the scattered fraction (1%)',
      Math.abs(total / expected - 1) < 0.01,
      `${total.toFixed(4)} vs ${expected.toFixed(4)} apothem^2 (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

    const prof = byScatteringAngle(f, 20, 0.25);
    const rows: string[] = [];
    let ok = true;
    for (const band of NUMPY.bands) {
      // density times the bin's solid angle on the sphere, which the full-sphere
      // canvas covers exactly
      let w = 0;
      prof.at.forEach((a, b) => {
        if (a >= band.lo && a < band.hi) {
          const t0r = (a - 0.125) / DEG, t1r = (a + 0.125) / DEG;
          w += prof.density[b] * 2 * Math.PI * (Math.cos(t0r) - Math.cos(t1r));
        }
      });
      const frac = w / total;
      const rel = Math.abs(frac / band.frac - 1);
      ok = ok && rel < 0.05;
      rows.push(`${band.lo}-${band.hi}: ${frac.toFixed(4)} vs ${band.frac.toFixed(4)}`);
    }
    check('and matches the numpy prototype band by band (5%)', ok, rows.join('; '));

    // ISOTROPY, which does not share the texel solid angle with the shader.
    // Review pointed out that the integral above divides by the same dOmega
    // the shader multiplies by, so an error in the cos(elevation) factor common
    // to both would cancel. Random crystals scatter as a function of the
    // scattering angle ONLY, so the mean density in one band must be the same
    // high in the sky and low down — a wrong solid-angle factor would make it
    // depend on elevation.
    let wHi = 0, oHi = 0, wLo = 0, oLo = 0;
    const e = 20 / DEG;
    for (let j = 0; j < f.height; j++) {
      for (let i = 0; i < f.width; i++) {
        const t = texel(f, i, j);
        const c = Math.cos(t.el) * Math.cos(t.az) * Math.cos(e) + Math.sin(t.el) * Math.sin(e);
        const ang = Math.acos(Math.max(-1, Math.min(1, c))) * DEG;
        if (ang < 60 || ang >= 120) continue;
        const x = f.a[j * f.width + i] * t.dOmega;
        if (Math.abs(t.el * DEG) >= 45) { wHi += x; oHi += t.dOmega; } else { wLo += x; oLo += t.dOmega; }
      }
    }
    const ratio = (wHi / oHi) / (wLo / oLo);
    check('random crystals scatter the same at every elevation (60-120 degrees, 2%)',
      Math.abs(ratio - 1) < 0.02, `density above 45 degrees / below: ${ratio.toFixed(4)}`);
  }

  // --- 11. the halo light is the cross-section carried through the atmosphere -----------
  {
    // At one wavelength, every photon's .rgb is its .a times the same factor:
    // transmittance sun -> cirrus -> eye, the slab's geometry delta-scaled,
    // over the population's mean cross-section. So .rgb / .a at a texel IS that
    // factor, computed here independently — quadrature columns, the textbook
    // slab — at texels across the sky, with the mean and the forward fraction
    // read from the xsec pass (checked on their own in 13). At two
    // wavelengths, so that the Rayleigh coefficient's lambda^-4 is in the loop
    // and not only its value at one. This is the wiring of the composite,
    // checked without looking at a picture.
    //
    // NOT BELOW 8 DEGREES. A texel's ratio is the light factor averaged over
    // the photons that landed in it (and its splat neighbours), weighted by
    // where they landed, while the reference is the factor at the texel's
    // centre. Near the horizon the factor changes fast — the slab goes as
    // 1 / muV, a third of a percent per tenth of a degree at 3 degrees up — and
    // the first version, with a texel at 3 degrees, read 1.7% from that
    // weighting alone while every texel from 8 degrees up agrees to 0.2%.
    const e = 5, tau = 0.15, aer = 0.3, obs = 300;
    const rows: string[] = [];
    let worst = 0, n = 0;
    for (const nm of [550, 450]) {
      const out = await p.page.evaluate(([e, tau, aer, obs, nm]) => {
        const pa = window.__pa;
        pa.loadValues({ uSun: e, uMono: nm, uTau: tau, uAerosol: aer, uObs: obs, uDecay: 1, uElLo: -6, uElHi: 50,
          uPlates: 0.6, uColumns: 0.4, uTiltLog: 0, uSplat: 2 });
        pa.setPassSize('halo', 280);
        pa.setPassSize('accum', 280);
        pa.seekTo(1000, 280, 9);
        const st = pa.passState('accum');
        const x = pa.passState('xsec');
        return { width: st.width, height: st.height, data: st.data, x: Array.from(x.data.slice(0, 4)) };
      }, [e, tau, aer, obs, nm] as const);
      const meanX = out.x[1], f = out.x[0] / out.x[1];
      const fd: Field = { width: out.width, height: out.height, a: [], frames: 10, elLo: -6, elHi: 50 };
      const sun = [Math.cos(e / DEG), 0, Math.sin(e / DEG)];
      for (const [elDeg, azDeg] of [[8, 30], [8, 60], [15, 10], [22, -40], [35, 80], [45, -5], [12, -90], [28, 45]]) {
        // the texel at that direction
        const short = Math.min(fd.width, fd.height);
        const k = ((50 + 6) / DEG) / (fd.height / short);
        const i = Math.floor(((azDeg / DEG) / k) * short + fd.width / 2);
        const j = Math.floor((((elDeg - 22) / DEG) / k) * short + fd.height / 2);
        const idx = 4 * (j * fd.width + i);
        const a = out.data[idx + 3];
        if (!(a > 0)) continue;
        const t = texel(fd, i, j);
        // geometry at the cirrus, as the shader computes it
        const sd = [Math.cos(t.el) * Math.cos(t.az), -Math.cos(t.el) * Math.sin(t.az), Math.sin(t.el)];
        const r0 = RE + obs, rc = RE + 9e3, mu0 = sd[2];
        const tc = -r0 * mu0 + Math.sqrt(r0 * r0 * (mu0 * mu0 - 1) + rc * rc);
        const pc = [tc * sd[0], tc * sd[1], r0 + tc * sd[2]];
        const up = pc.map((x) => x / rc);
        const muS = up[0] * sun[0] + up[1] * sun[1] + up[2] * sun[2];
        const muV = up[0] * sd[0] + up[1] * sd[1] + up[2] * sd[2];
        const cSR = columnNumeric(9e3, muS, HR), cSM = aer * columnNumeric(9e3, muS, HM);
        const cER = columnNumeric(obs, mu0, HR) - columnNumeric(9e3, muV, HR);
        const cEM = aer * (columnNumeric(obs, mu0, HM) - columnNumeric(9e3, muV, HM));
        const trans = Math.exp(-betaR(nm) * (cSR + cER) - BETA_M_EXT * (cSM + cEM));
        const want = (trans * slabDelta(muS, muV, tau, f)) / meanX;
        const got = out.data[idx] / a;
        worst = Math.max(worst, Math.abs(got / want - 1));
        n++;
        if (rows.length < 3 || (nm === 450 && rows.length < 4)) rows.push(`${nm} nm (${elDeg},${azDeg}) ${got.toExponential(3)} vs ${want.toExponential(3)}`);
      }
    }
    check('the halo light is the cross-section times transmittance and slab, texel by texel, at two wavelengths (0.5%)',
      n >= 12 && worst < 0.005, `worst ${(worst * 100).toFixed(3)}% over ${n} texels; ${rows.join('; ')}`);
  }

  /** The xsec pass's tally at these settings: mean cross-section, forward and lost fractions. */
  const xsecAt = async (values: Record<string, number>) => {
    const x = await p.page.evaluate((values) => {
      const pa = window.__pa;
      const res = pa.loadValues(values as Record<string, unknown>);
      pa.seekTo(64, 64, 0);
      const st = pa.passState('xsec');
      return { d: Array.from(st.data.slice(0, 4)), unknown: res.unknown };
    }, values);
    if (x.unknown.length) throw new Error(`unknown parameters ${x.unknown}`);
    return { meanX: x.d[1], f: x.d[0] / x.d[1], lost: x.d[2] / x.d[1], count: x.d[3] };
  };

  // --- 12. the sky's irradiance on the snow, against the numpy prototype ------------------
  {
    // The prototype integrates the same single-scattering sky with a
    // transmittance TABLE and a 48 x 96 hemisphere (claude/015-prototype-land.py);
    // the shader uses Chapman's closed form and 8 x 8. Two implementations of
    // one integral, at the shader's bin centres, Mie x 0.3 — and no crystal
    // layer, which the prototype does not have; 12b checks the layer.
    const NUMPY_E: Record<number, number[]> = {
      5: [0.0221, 0.0268, 0.0282, 0.0272, 0.0248, 0.022, 0.0192, 0.0168],
      15: [0.0545, 0.0535, 0.0478, 0.0409, 0.0344, 0.0288, 0.0243, 0.0207],
    };
    const rows: string[] = [];
    let worst = 0;
    for (const e of [5, 15]) {
      const ev = await p.page.evaluate((e) => {
        const pa = window.__pa;
        pa.loadValues({ uSun: e, uAerosol: 0.3, uTau: 0 });
        pa.seekTo(64, 64, 0);
        const st = pa.passState('irradiance');
        return Array.from(st.data.slice(0, 8));
      }, e);
      ev.forEach((v: number, b: number) => { worst = Math.max(worst, Math.abs(v / NUMPY_E[e][b] - 1)); });
      rows.push(`sun ${e}: ${ev.map((v: number) => v.toFixed(4)).join(' ')}`);
    }
    check('the clear sky\'s irradiance matches the prototype\'s at every wavelength (1.5%)', worst < 0.015,
      `worst ${(worst * 100).toFixed(2)}%; ${rows.join('; ')}`);
  }

  // --- 12b. and the crystal layer dims it as an independent quadrature says --------------
  {
    // The irradiance under a layer of depth tau over the clear sky's, bin by
    // bin, against the same ratio from a quadrature here in Node: a 24 x 48
    // hemisphere instead of 8 x 8, 320 steps instead of 24, point samples
    // instead of the split at the layer, brute-force columns instead of
    // Chapman, and the layer's transmittance written out from the shell
    // geometry (layerT) rather than taken from phCirrusTrans. The ratio,
    // because both share the discretisation of the clear sky to first order and
    // the layer is what is under test. At 5 degrees, and at 1, where the first
    // split read a sample above the shell as no layer at all (found by
    // review). The control: the layer dimming only the sun beam, not the sky
    // beyond it — the half of the fix that is easy to forget.
    const tau = 0.15, aer = 0.3;
    const nms = Array.from({ length: 8 }, (_, b) => 380 + 43.75 * (b + 0.5));
    const rows: string[] = [];
    let worst = 0, ctlBest = Infinity;
    for (const e of [5, 1]) {
      const xs = await xsecAt({ uSun: e, uPlates: 0.6, uColumns: 0.4, uTiltLog: -0.30103, uMono: 0 });
      const tauP = tau * (1 - xs.f);
      const get = (t: number) => p.page.evaluate(([e, t]) => {
        const pa = window.__pa;
        pa.loadValues({ uSun: e, uAerosol: 0.3, uTau: t, uPlates: 0.6, uColumns: 0.4, uTiltLog: -0.30103, uMono: 0 });
        pa.seekTo(64, 64, 0);
        return Array.from(pa.passState('irradiance').data.slice(0, 8));
      }, [e, t] as const);
      const clear = await get(0), cloudy = await get(tau);
      const sun = [Math.cos(e / DEG), 0, Math.sin(e / DEG)];
      const E = (tp: number, viewLayer: boolean) => {
        const out = new Array(8).fill(0);
        const NE = 24, NA = 48;
        for (let a = 0; a < NE; a++) {
          const mu = (a + 0.5) / NE, ce = Math.sqrt(1 - mu * mu);
          for (let b = 0; b < NA; b++) {
            const phi = (Math.PI * (b + 0.5)) / NA;
            const d = [ce * Math.cos(phi), ce * Math.sin(phi), mu];
            const w = mu * (1 / NE) * (Math.PI / NA) * 2;
            const m = marchSky(d, sun, 0, aer, tp, nms, 320, 200, viewLayer);
            for (let k = 0; k < 8; k++) out[k] += m.ins[k] * w;
          }
        }
        return out;
      };
      const e0 = E(0, true), e1 = E(tauP, true), eCtl = E(tauP, false);
      for (let k = 0; k < 8; k++) {
        const got = cloudy[k] / clear[k], want = e1[k] / e0[k], ctl = eCtl[k] / e0[k];
        worst = Math.max(worst, Math.abs(got / want - 1));
        ctlBest = Math.min(ctlBest, Math.abs(got / ctl - 1));
        if (k % 4 === 0) rows.push(`sun ${e}, ${nms[k].toFixed(0)} nm ${got.toFixed(4)} vs ${want.toFixed(4)} (ctl ${ctl.toFixed(4)})`);
      }
    }
    check('the layer dims the sky\'s irradiance as an independent quadrature says, at 5 and 1 degrees (1%)',
      worst < 0.01, `worst ${(worst * 100).toFixed(2)}%; ${rows.join('; ')}`);
    check('and dimming only the sun beam, not the sky beyond, misses it (control)', ctlBest > 0.01,
      `closest bin ${(ctlBest * 100).toFixed(2)}% off the control`);
  }

  // --- 13. the cross-section tally ----------------------------------------------------------
  {
    // Tumbling crystals: the mean projected area is a quarter of the surface
    // (Cauchy), whatever the sun, and the forward fraction is the numpy
    // prototype's. Falling ones have closed forms of their own. A plate face-down
    // and free to spin shows its hexagon at sin e and its rim at cos e times the
    // hexagon's mean width, which for a convex polygon is its perimeter over pi
    // (Cauchy again, in the plane):
    //
    //     plate:  A sin e + 2h cos e P / pi
    //
    // A column lying flat at a random azimuth phi to the sun shows its two ends
    // at |cos e cos phi| and its sides at sqrt(1 - cos^2 e cos^2 phi) times the
    // same mean width, averaged over phi here in Node. 32768 fixed photons, so
    // 0.5% on the mean and 0.01 on the fraction (both about four standard errors).
    const P = 6 * EDGE, A = HEX_AREA;
    const plateX = (e: number, h: number) => A * Math.sin(e) + ((2 * h * Math.cos(e) * P) / Math.PI);
    const columnX = (e: number, h: number) => {
      let sum = 0;
      const n = 20000;
      for (let i = 0; i < n; i++) {
        const c = Math.cos(e) * Math.cos((Math.PI * (i + 0.5)) / n);
        sum += A * Math.abs(c) + ((2 * h * Math.sqrt(1 - c * c) * P) / Math.PI);
      }
      return sum / n;
    };
    const rnd = await xsecAt({ uSun: 12, uPlates: 0, uColumns: 0, uTiltLog: 0, uMono: 550 });
    const quarter = surface(1) / 4;
    check('the tally\'s mean cross-section for tumbling crystals is a quarter of the surface (Cauchy, 0.5%)',
      Math.abs(rnd.meanX / quarter - 1) < 0.005, `${rnd.meanX.toFixed(4)} vs ${quarter.toFixed(4)}; count ${rnd.count.toFixed(4)}`);
    check('and its forward fraction is the numpy prototype\'s (0.01)', Math.abs(rnd.f - NUMPY.forward) < 0.01,
      `${rnd.f.toFixed(4)} vs ${NUMPY.forward}; lost ${rnd.lost.toFixed(4)} vs ${NUMPY.lost}`);
    const rows: string[] = [];
    let worst = 0;
    for (const e of [5, 20]) {
      const pl = await xsecAt({ uSun: e, uPlates: 1, uColumns: 0, uTiltLog: -1, uMono: 550 });
      const co = await xsecAt({ uSun: e, uPlates: 0, uColumns: 1, uTiltLog: -1, uMono: 550 });
      const wp = plateX(e / DEG, 0.2), wc = columnX(e / DEG, 2.0);
      worst = Math.max(worst, Math.abs(pl.meanX / wp - 1), Math.abs(co.meanX / wc - 1));
      rows.push(`sun ${e}: plates ${pl.meanX.toFixed(4)} vs ${wp.toFixed(4)} (f ${pl.f.toFixed(3)}), ` +
        `columns ${co.meanX.toFixed(4)} vs ${wc.toFixed(4)} (f ${co.f.toFixed(3)})`);
    }
    check('and for falling plates and columns it is the closed projected area, not the quarter-surface (0.5%)',
      worst < 0.005, `worst ${(worst * 100).toFixed(2)}%; ${rows.join('; ')}; quarter-surfaces ` +
      `${(surface(0.2) / 4).toFixed(3)}, ${(surface(2) / 4).toFixed(3)}`);
  }

  // --- 14. the crystals' light on the snow is the halo's radiance, integrated ---------------
  {
    // points-down.vert sums xsec * light * mu over its own photons; the halo
    // field is the same light per steradian. On a 4:1 canvas from the horizon to
    // the zenith the panorama covers the whole upper hemisphere, so the field
    // times sin(el) summed over the canvas is the same irradiance by another
    // route — different photons, a splat, the estimator's solid angles. Mono at
    // 550 nm and an observer at 2 m, since the tally's observer is the ground.
    // 3%: the tally's own sampling error is about 1%.
    const e = 5;
    const vals = { uSun: e, uMono: 550, uTau: 0.15, uAerosol: 0.3, uObs: 2, uDecay: 1, uElLo: 0, uElHi: 90,
      uPlates: 0.6, uColumns: 0.4, uTiltLog: -0.30103, uSplat: 2 };
    const frames = 16;
    const out = await p.page.evaluate(([vals, frames]) => {
      const pa = window.__pa;
      pa.loadValues(vals as Record<string, unknown>);
      pa.setPassSize('halo', 120);
      pa.setPassSize('accum', 120);
      pa.seekTo(1200, 300, (frames as number) - 1);
      const st = pa.passState('accum');
      const rgb = new Array(st.width * st.height);
      for (let i = 0; i < rgb.length; i++) rgb[i] = st.data[4 * i];
      const dn = pa.passState('down');
      return { width: st.width, height: st.height, rgb, down: Array.from(dn.data.slice(0, 8)) };
    }, [vals, frames] as const);
    const fd: Field = { width: out.width, height: out.height, a: [], frames, elLo: 0, elHi: 90 };
    let viaHalo = 0;
    for (let j = 0; j < fd.height; j++) {
      for (let i = 0; i < fd.width; i++) {
        const t = texel(fd, i, j);
        viaHalo += (out.rgb[j * fd.width + i] / frames) * Math.sin(t.el) * t.dOmega;
      }
    }
    const viaTally = out.down.reduce((a: number, b: number) => a + b, 0) / 8;
    check('the crystals\' light on the snow is the halo\'s radiance integrated over the sky (3%)',
      Math.abs(viaTally / viaHalo - 1) < 0.03,
      `${viaTally.toExponential(4)} vs ${viaHalo.toExponential(4)} on a ${fd.width}x${fd.height} grid`);

    // And the spectrum lands in the right bins: each non-mono bin against a
    // mono run at its centre. A bin's tally averages over its 44 nm, so 5%.
    const spec = await p.page.evaluate((vals) => {
      const pa = window.__pa;
      pa.loadValues({ ...(vals as Record<string, unknown>), uMono: 0 });
      pa.seekTo(64, 64, 0);
      return Array.from(pa.passState('down').data.slice(0, 8));
    }, vals);
    const rows: string[] = [];
    let worst = 0;
    for (const b of [0, 3, 7]) {
      const nm = 380 + 43.75 * (b + 0.5);
      const mono = await p.page.evaluate(([vals, nm]) => {
        const pa = window.__pa;
        pa.loadValues({ ...(vals as Record<string, unknown>), uMono: nm });
        pa.seekTo(64, 64, 0);
        return Array.from(pa.passState('down').data.slice(0, 8));
      }, [vals, nm] as const);
      const m = mono.reduce((a: number, v: number) => a + v, 0) / 8;
      worst = Math.max(worst, Math.abs(spec[b] / m - 1));
      rows.push(`bin ${b}: ${spec[b].toExponential(3)} vs ${m.toExponential(3)}`);
    }
    check('and each wavelength bin holds its own wavelengths\' light (5%)', worst < 0.05,
      `worst ${(worst * 100).toFixed(2)}%; ${rows.join('; ')}`);
  }

  // --- 15. the image pass's disc and snow, against closed forms -----------------------------
  {
    // main.frag read back as radiance: no tonemap, a known exposure, 16-bit
    // output, sRGB undone here. The image's eight jittered bins average, over
    // pixels and samples, to the spectrum integrated against the colour
    // matching fit — so each expected value is that integral, taken here.
    //
    // THE DISC: the beam at the eye over the disc's solid angle, through the
    // air from the OBSERVER's height and through the layer at the shell's own
    // cosine with the delta-scaled depth. Read where it can be read: a clear
    // disc is 14000 times the solar irradiance per steradian, so it is taken
    // at a sun of 7 degrees — just above the highest ridge, 5.95 — under the
    // thickest layer, 8 stops down, through the tanh curve, which is undone
    // here channel by channel. Controls, each a bug the first version had: the
    // column from the ground, the full depth tau instead of tau (1 - f), and
    // the flat cosine sun.z. The halo's light near the sun sits in the same
    // pixels, under 1% of the disc's here, so 2%.
    //
    // THE SNOW, looking straight down from 300 m: albedo / pi times the beam at
    // the ground, the sky's irradiance and the crystals', seen through 300 m of
    // air, plus that air's own scattering (marchSky). Control: without the
    // crystals' light.
    const tau = 0.15, aer = 0.3, obs = 300;
    const base = { uAerosol: aer, uObs: obs, uPlates: 0.6, uColumns: 0.4, uTiltLog: -0.30103, uMono: 0,
      uDecay: 0.97, uDisplayTonemap: 0 };
    let sun = [1, 0, 0];
    const read = (vals: Record<string, number>, w: number, h: number, spp: number,
      tile = { x: 0, y: 0, w, h }) =>
      p.page.evaluate(([vals, w, h, spp, tile]) => {
        const pa = window.__pa;
        const res = pa.loadValues(vals as Record<string, unknown>);
        pa.seekTo(w as number, h as number, 0);
        const px = pa.renderTile16(w as number, h as number, tile as { x: number; y: number; w: number; h: number },
          0, 1, spp as number);
        const x = Array.from(pa.passState('xsec').data.slice(0, 4));
        const irr = Array.from(pa.passState('irradiance').data.slice(0, 8));
        const dn = Array.from(pa.passState('down').data.slice(0, 8));
        return { px, x, irr, dn, unknown: [...res.unknown, ...res.changed] };
      }, [vals, w, h, spp, tile] as const);
    const lin = (px: number[], idx: number[], stops: number, tanh = false) => [0, 1, 2].map((c) =>
      idx.reduce((a, i) => {
        const v = srgbToLinear(px[4 * i + c] / 65535);
        return a + (tanh ? Math.atanh(Math.min(v, 1 - 1e-6)) : v);
      }, 0) / idx.length / 2 ** stops);
    const NL = 8 * 24;
    const lam = Array.from({ length: NL }, (_, i) => 380 + (350 * (i + 0.5)) / NL);
    const integrate = (L: (nm: number, bin: number) => number) => {
      const acc = [0, 0, 0];
      lam.forEach((nm, i) => { const c = rgbOf(nm), v = L(nm, Math.floor(i / 24)); for (let k = 0; k < 3; k++) acc[k] += (v * c[k]) / NL; });
      return acc;
    };
    const omega = Math.PI * 0.0047124 ** 2;
    const rc = RE + 9e3;
    const muC = (r: number) => Math.sqrt(1 - (r * r * (1 - sun[2] * sun[2])) / (rc * rc));
    const airT = (h: number, nm: number) =>
      Math.exp(-betaR(nm) * columnNumeric(h, sun[2], HR) - BETA_M_EXT * aer * columnNumeric(h, sun[2], HM));

    // Disc: 900 x 900 over elevations -5..10, so a pixel is 1/60 degree, and
    // only the 3 x 3 tile at the sun is rendered — well inside a disc 16 pixels
    // in radius.
    sun = [Math.cos(7 / DEG), 0, Math.sin(7 / DEG)];
    const W = 900, stops = -8, tauD = 0.6;
    const tile = { x: 449, y: 179, w: 3, h: 3 };
    const centre = Array.from({ length: 9 }, (_, i) => i);
    const disc = await read({ ...base, uSun: 7, uTau: tauD, uElLo: -5, uElHi: 10, uDisplayExposure: stops,
      uDisplayTonemap: 3 }, W, W, 32, tile);
    if (disc.unknown.length) throw new Error(`parameters did not land: ${disc.unknown}`);
    const fD = disc.x[0] / disc.x[1];
    const gotD = lin(disc.px, centre, stops, true);
    const discL = (h: number, depth: number, mu: number) =>
      integrate((nm) => (airT(h, nm) * Math.exp(-depth / mu)) / omega);
    const wantD = discL(obs, tauD * (1 - fD), muC(RE + obs));
    const ctlD = [discL(0, tauD * (1 - fD), muC(RE + obs)), discL(obs, tauD, muC(RE + obs)),
      discL(obs, tauD * (1 - fD), sun[2])];
    const errD = Math.max(...[0, 1, 2].map((c) => Math.abs(gotD[c] / wantD[c] - 1)));
    const errDCtl = Math.min(...ctlD.map((w) => Math.max(...[0, 1, 2].map((c) => Math.abs(gotD[c] / w[c] - 1)))));
    check('the sun\'s disc is the beam through the air from the eye and the layer, delta-scaled at the shell\'s cosine (2%)',
      errD < 0.02 && errDCtl > 0.1,
      `rgb ${gotD.map((v) => v.toExponential(3)).join(' ')} vs ` +
      `${wantD.map((v) => v.toExponential(3)).join(' ')}, ` +
      `f = ${fD.toFixed(4)}; closest control ${(errDCtl * 100).toFixed(0)}% off`);

    // Snow below the eye: a 16 x 16 canvas over elevations -90..10 (the top of
    // the band cannot go below 10), read in its bottom four rows, -90..-65.
    // The first version asked for -90..-80, the bound clamped to 10 without a
    // word, and the top row looked at the sun.
    sun = [Math.cos(5 / DEG), 0, Math.sin(5 / DEG)];
    const N = 16, sstops = 4;
    const snow = await read({ ...base, uSun: 5, uTau: tau, uElLo: -90, uElHi: 10, uDisplayExposure: sstops }, N, N, 16);
    if (snow.unknown.length) throw new Error(`parameters did not land: ${snow.unknown}`);
    const tauP = tau * (1 - snow.x[0] / snow.x[1]);
    const rowsUsed: number[] = [];
    const k = (100 / DEG) / N; // radians per pixel
    const dirs: number[][] = [];
    for (let j = 12; j < N; j++) {
      for (let i = 0; i < N; i++) {
        rowsUsed.push(j * N + i);
        const az = (i + 0.5 - N / 2) * k, el = 10 / DEG - (j + 0.5) * k;
        dirs.push([Math.cos(el) * Math.cos(az), -Math.cos(el) * Math.sin(az), Math.sin(el)]);
      }
    }
    const gotS = lin(snow.px, rowsUsed, sstops);
    const marches = dirs.map((d) => marchSky(d, sun, obs, aer, tauP, lam, 64, 4000));
    const beamGnd = (nm: number) => sun[2] * airT(0, nm) * layerT(RE, sun[2], tauP);
    const snowL = (withDown: boolean) => integrate((nm, bin) => {
      const li = lam.indexOf(nm);
      let v = 0;
      for (const m of marches) {
        v += m.ins[li] + (0.85 / Math.PI) * m.T[li] * (beamGnd(nm) + snow.irr[bin] + (withDown ? snow.dn[bin] : 0));
      }
      return v / marches.length;
    });
    const wantS = snowL(true), ctlS = snowL(false);
    const errS = Math.max(...wantS.map((w, c) => Math.abs(gotS[c] / w - 1)));
    const errSCtl = Math.min(...ctlS.map((w, c) => Math.abs(gotS[c] / w - 1)));
    check('the snow is albedo / pi times beam, sky and crystals, through the air below the eye (1.5%)',
      errS < 0.015 && errSCtl > 0.03,
      `worst ${(errS * 100).toFixed(2)}%, rgb ${gotS.map((v) => v.toFixed(5)).join(' ')} vs ` +
      `${wantS.map((v) => v.toFixed(5)).join(' ')}; without the crystals ${(errSCtl * 100).toFixed(1)}% off`);
  }

  check('no console errors from the piece', p.consoleErrors.length === 0, p.consoleErrors.join('\n'));
} finally {
  await p.close();
}
