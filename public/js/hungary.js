// Magyarország egyszerűsített megyetérképe (kézzel, városok koordinátái alapján rajzolva).
// A határvonalak közös szakaszokból (ív) állnak, így a szomszédos megyék hézag nélkül illeszkednek.
// Böngészőben: window.NerHungary; Node alól (ellenőrzés, tesztek): require().
(function (root) {
  'use strict';

  // Ívek: [hosszúság, szélesség] pontok. Az első 21 az országhatár, nyugatról az óramutató járása szerint.
  const ARCS = {
    b_vas: [[16.37, 46.70], [16.30, 46.80], [16.11, 46.87], [16.30, 47.00], [16.48, 47.08], [16.50, 47.25], [16.43, 47.38], [16.65, 47.46]],
    b_gyor: [[16.65, 47.46], [16.66, 47.60], [16.42, 47.66], [16.53, 47.75], [16.72, 47.73], [16.88, 47.69], [17.07, 47.71], [17.05, 47.87], [17.16, 48.01], [17.35, 47.98], [17.60, 47.83], [17.92, 47.75]],
    b_kom: [[17.92, 47.75], [18.30, 47.74], [18.65, 47.77], [18.80, 47.82]],
    b_pest: [[18.80, 47.82], [18.76, 47.93], [18.83, 48.05]],
    b_nog: [[18.83, 48.05], [19.05, 48.07], [19.30, 48.09], [19.50, 48.17], [19.68, 48.24], [19.90, 48.14], [20.06, 48.18]],
    b_bor: [[20.06, 48.18], [20.30, 48.26], [20.48, 48.50], [20.83, 48.58], [21.10, 48.50], [21.45, 48.57], [21.62, 48.50], [21.73, 48.35], [22.00, 48.38], [22.22, 48.41]],
    b_sza: [[22.22, 48.41], [22.36, 48.24], [22.60, 48.10], [22.88, 48.00], [22.75, 47.83], [22.45, 47.79], [22.30, 47.73], [22.10, 47.65]],
    b_haj: [[22.10, 47.65], [22.00, 47.45], [21.87, 47.25], [21.66, 47.01]],
    b_bek: [[21.66, 47.01], [21.52, 46.85], [21.43, 46.65], [21.30, 46.42], [21.05, 46.25], [20.80, 46.27]],
    b_cso: [[20.80, 46.27], [20.70, 46.16], [20.26, 46.13], [19.95, 46.17], [19.70, 46.18]],
    b_bac: [[19.70, 46.18], [19.55, 46.16], [19.30, 45.99], [19.08, 46.01], [18.90, 45.93], [18.82, 45.91]],
    b_bar: [[18.82, 45.91], [18.65, 45.90], [18.45, 45.75], [18.10, 45.77], [17.87, 45.78], [17.65, 45.84]],
    b_som: [[17.65, 45.84], [17.30, 45.97], [17.10, 46.17], [16.88, 46.32]],
    b_zal: [[16.88, 46.32], [16.60, 46.47], [16.42, 46.62], [16.37, 46.70]],
    vas_zal: [[16.37, 46.70], [16.65, 46.87], [16.95, 47.00], [17.12, 47.02]],
    vas_ves: [[17.12, 47.02], [17.13, 47.18], [17.22, 47.33]],
    vas_gyo: [[17.22, 47.33], [16.95, 47.40], [16.65, 47.46]],
    zal_ves: [[17.12, 47.02], [17.20, 46.88], [17.33, 46.74]],
    zal_som: [[17.33, 46.74], [17.22, 46.60], [17.10, 46.48], [16.88, 46.32]],
    gyo_ves: [[17.22, 47.33], [17.50, 47.40], [17.88, 47.46]],
    gyo_kom: [[17.88, 47.46], [17.84, 47.60], [17.92, 47.75]],
    ves_kom: [[17.88, 47.46], [18.00, 47.37], [18.15, 47.37]],
    ves_fej: [[18.15, 47.37], [18.06, 47.18], [18.18, 46.94]],
    ves_som: [[18.18, 46.94], [17.95, 46.95], [17.70, 46.83], [17.33, 46.74]],
    som_fej: [[18.18, 46.94], [18.27, 46.80]],
    kom_fej: [[18.15, 47.37], [18.38, 47.42], [18.62, 47.53]],
    kom_pes: [[18.62, 47.53], [18.72, 47.66], [18.80, 47.82]],
    fej_pes: [[18.62, 47.53], [18.74, 47.38], [18.88, 47.25], [18.93, 47.02]],
    fej_bac: [[18.93, 47.02], [18.93, 46.82]],
    fej_tol: [[18.93, 46.82], [18.70, 46.86], [18.50, 46.77], [18.27, 46.80]],
    som_tol: [[18.27, 46.80], [18.16, 46.60], [18.10, 46.35]],
    som_bar: [[18.10, 46.35], [17.87, 46.25], [17.80, 46.03], [17.65, 45.84]],
    bar_tol: [[18.10, 46.35], [18.40, 46.29], [18.60, 46.18], [18.82, 46.10]],
    tol_bac: [[18.93, 46.82], [18.98, 46.55], [18.85, 46.32], [18.82, 46.10]],
    bar_bac: [[18.82, 46.10], [18.80, 46.00], [18.82, 45.91]],
    pes_nog: [[18.83, 48.05], [19.05, 47.90], [19.40, 47.80], [19.62, 47.72]],
    nog_hev: [[19.62, 47.72], [19.80, 47.90], [20.00, 48.07]],
    nog_bor: [[20.00, 48.07], [20.06, 48.18]],
    pes_hev: [[19.62, 47.72], [19.68, 47.58]],
    hev_bor: [[20.00, 48.07], [20.33, 48.05], [20.50, 47.88], [20.68, 47.72]],
    hev_jas: [[19.68, 47.58], [20.00, 47.50], [20.35, 47.45], [20.55, 47.56], [20.68, 47.72]],
    bor_jas: [[20.68, 47.72], [20.90, 47.72]],
    bor_haj: [[20.90, 47.72], [21.03, 47.88], [21.22, 48.00]],
    bor_sza: [[21.22, 48.00], [21.42, 48.12], [21.68, 48.15], [21.95, 48.28], [22.22, 48.41]],
    sza_haj: [[21.22, 48.00], [21.38, 47.83], [21.65, 47.75], [21.90, 47.70], [22.10, 47.65]],
    jas_haj: [[20.90, 47.72], [20.97, 47.50], [21.03, 47.33], [21.07, 47.15]],
    haj_bek: [[21.07, 47.15], [21.35, 47.12], [21.66, 47.01]],
    jas_bek: [[21.07, 47.15], [20.85, 47.02], [20.60, 47.00], [20.42, 46.85]],
    jas_cso: [[20.42, 46.85], [20.25, 46.86], [20.08, 46.80]],
    jas_bac: [[20.08, 46.80], [20.12, 46.95], [19.95, 47.02]],
    pes_jas: [[19.68, 47.58], [19.80, 47.35], [20.02, 47.20], [19.95, 47.02]],
    pes_bac: [[18.93, 47.02], [19.25, 47.10], [19.50, 47.08], [19.70, 46.95], [19.95, 47.02]],
    bac_cso: [[20.08, 46.80], [19.92, 46.65], [19.78, 46.45], [19.70, 46.18]],
    cso_bek: [[20.42, 46.85], [20.56, 46.65], [20.60, 46.45], [20.80, 46.27]],
  };
  const BORDER = ['b_vas', 'b_gyor', 'b_kom', 'b_pest', 'b_nog', 'b_bor', 'b_sza', 'b_haj', 'b_bek', 'b_cso', 'b_bac', 'b_bar', 'b_som', 'b_zal'];

  // Megyék: név + a határt sorban kiadó ívek ('-' előtaggal visszafelé).
  const COUNTIES = [
    { id: 'vas', name: 'Vas', arcs: ['b_vas', '-vas_gyo', '-vas_ves', '-vas_zal'] },
    { id: 'gyor', name: 'Győr-Moson-Sopron', arcs: ['b_gyor', '-gyo_kom', '-gyo_ves', 'vas_gyo'] },
    { id: 'komarom', name: 'Komárom-Esztergom', arcs: ['b_kom', '-kom_pes', '-kom_fej', '-ves_kom', 'gyo_kom'] },
    { id: 'pest', name: 'Pest', arcs: ['b_pest', 'pes_nog', 'pes_hev', 'pes_jas', '-pes_bac', '-fej_pes', 'kom_pes'] },
    { id: 'nograd', name: 'Nógrád', arcs: ['b_nog', '-nog_bor', '-nog_hev', '-pes_nog'] },
    { id: 'heves', name: 'Heves', arcs: ['nog_hev', 'hev_bor', '-hev_jas', '-pes_hev'] },
    { id: 'borsod', name: 'Borsod-Abaúj-Zemplén', arcs: ['b_bor', '-bor_sza', '-bor_haj', '-bor_jas', '-hev_bor', 'nog_bor'] },
    { id: 'szabolcs', name: 'Szabolcs-Szatmár-Bereg', arcs: ['b_sza', '-sza_haj', 'bor_sza'] },
    { id: 'hajdu', name: 'Hajdú-Bihar', arcs: ['b_haj', '-haj_bek', '-jas_haj', 'bor_haj', 'sza_haj'] },
    { id: 'jasz', name: 'Jász-Nagykun-Szolnok', arcs: ['hev_jas', 'bor_jas', 'jas_haj', 'jas_bek', 'jas_cso', 'jas_bac', '-pes_jas'] },
    { id: 'bekes', name: 'Békés', arcs: ['b_bek', '-cso_bek', '-jas_bek', 'haj_bek'] },
    { id: 'csongrad', name: 'Csongrád-Csanád', arcs: ['b_cso', '-bac_cso', '-jas_cso', 'cso_bek'] },
    { id: 'bacs', name: 'Bács-Kiskun', arcs: ['b_bac', '-bar_bac', '-tol_bac', '-fej_bac', 'pes_bac', '-jas_bac', 'bac_cso'] },
    { id: 'baranya', name: 'Baranya', arcs: ['b_bar', '-som_bar', 'bar_tol', 'bar_bac'] },
    { id: 'somogy', name: 'Somogy', arcs: ['b_som', '-zal_som', '-ves_som', 'som_fej', 'som_tol', 'som_bar'] },
    { id: 'zala', name: 'Zala', arcs: ['b_zal', 'vas_zal', 'zal_ves', 'zal_som'] },
    { id: 'veszprem', name: 'Veszprém', arcs: ['vas_ves', 'gyo_ves', 'ves_kom', 'ves_fej', 'ves_som', '-zal_ves'] },
    { id: 'fejer', name: 'Fejér', arcs: ['kom_fej', 'fej_pes', 'fej_bac', 'fej_tol', '-som_fej', '-ves_fej'] },
    { id: 'tolna', name: 'Tolna', arcs: ['-fej_tol', 'tol_bac', '-bar_tol', '-som_tol'] },
  ];

  // Vetítés 100 × 63-as nézetbe
  const K = 21.4; const COS = Math.cos((47.2 * Math.PI) / 180);
  const project = ([lon, lat]) => [1 + (lon - 16.11) * COS * K, 1 + (48.58 - lat) * K];
  const r1 = (n) => Math.round(n * 10) / 10;

  function ring(arcs) {
    const pts = [];
    for (const a of arcs) {
      const rev = a[0] === '-';
      const arc = ARCS[rev ? a.slice(1) : a];
      (rev ? arc.slice().reverse() : arc).slice(1).forEach((p) => pts.push(p));
    }
    return pts;
  }
  /** Területsúlyozott középpont és terület (Gauss-féle képlet). */
  function centroid(pts) {
    let a = 0; let x = 0; let y = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; const c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; });
    return { x: x / (3 * a), y: y / (3 * a), area: Math.abs(a / 2) };
  }
  const toPoints = (pts) => pts.map((p) => r1(p[0]) + ',' + r1(p[1])).join(' ');
  const line = (lonlat) => toPoints(lonlat.map(project));

  const shapes = COUNTIES.map((c) => { const pts = ring(c.arcs).map(project); return { id: c.id, name: c.name, pts, points: toPoints(pts), c: centroid(pts) }; });
  const byId = Object.fromEntries(shapes.map((s) => [s.id, s]));
  const outline = ring(BORDER).map(project);

  const norm = (s) => String(s).toLocaleLowerCase('hu').replace(/[.\s]+/g, '');
  /** Megye azonosítója a névből; rövidítés is jó ("Győr", "Szabolcs-Sz.", "Jász-Nagykun"). */
  function findCounty(value) {
    const first = norm(value).split('-')[0];
    if (first.length < 3) return null;
    const hit = COUNTIES.find((c) => norm(c.name).split('-')[0] === first);
    return hit ? hit.id : null;
  }
  const DEFAULT_IDS = ['gyor', 'zala', 'pest', 'szabolcs', 'bekes'];
  /** Az értékekhez tartozó megyék; ismeretlen név egy még szabad alapértelmezett helyet kap. */
  function resolve(values) {
    const ids = values.map(findCounty);
    const free = DEFAULT_IDS.concat(shapes.map((s) => s.id)).filter((id) => !ids.includes(id));
    return ids.map((id) => byId[id || free.shift()]);
  }
  /** A ponthoz legközelebbi megye sorszáma a megadottak közül. */
  function nearest(targets, x, y) {
    let best = 0; let bd = Infinity;
    targets.forEach((t, i) => { const d = Math.hypot(t.c.x - x, t.c.y - y); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  const api = {
    ARCS, COUNTIES, shapes, outline, outlinePoints: toPoints(outline), centroid, findCounty, resolve, nearest,
    width: 100, height: 63,
    danube: line([[17.16, 48.01], [17.60, 47.83], [17.92, 47.75], [18.30, 47.74], [18.80, 47.82], [19.05, 47.78], [19.06, 47.50], [18.90, 47.25], [18.93, 46.82], [18.98, 46.55], [18.85, 46.32], [18.82, 45.91]]),
    tisza: line([[22.60, 48.10], [22.22, 48.41], [21.95, 48.28], [21.68, 48.15], [21.42, 48.12], [21.03, 47.88], [20.68, 47.62], [20.20, 47.18], [20.15, 46.70], [20.17, 46.25], [20.15, 46.14]]),
    balaton: line([[17.27, 46.76], [17.50, 46.84], [17.80, 46.94], [18.05, 47.04], [18.16, 47.01], [18.05, 46.92], [17.75, 46.80], [17.40, 46.70], [17.27, 46.72]]),
    budapest: line([[18.95, 47.53], [19.02, 47.60], [19.13, 47.59], [19.28, 47.50], [19.20, 47.41], [19.04, 47.36], [18.96, 47.43]]),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NerHungary = api;
})(typeof window !== 'undefined' ? window : globalThis);
