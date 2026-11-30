/* Background tessellation: exact geometry and an SVG renderer.
   The maths is specified in sandbox/tessellation/README.md and proved by verify.py there; keep them in step.

   Usage (plain script, works from file://):
     <svg id="tess-bg"></svg>
     <script src="tessellation.js"></script>
     <script>Tessellation.background(document.getElementById('tess-bg'), { unit: 30 });</script>
*/
(function (root) {
  'use strict';

  // k = 1/tau, the real root of k^3 + k^2 + k = 1 (tau = tribonacci constant 1.8392867552...).
  // Newton's method from 0.5 converges to full double precision in a few steps.
  var k = 0.5;
  for (var n = 0; n < 50; n++) k -= (k * k * k + k * k + k - 1) / (3 * k * k + 2 * k + 1);

  var alpha = 1 + k;   // 1.5436890126920764, the doodle's alpha; theta = atan(alpha) = 57.0649 deg

  // One tile, in units of x (the short leg of triangle 3), y pointing up. All values exact in k.
  var P = {
    BL: [0, 0],
    TL: [0, 1 + k],
    T:  [1, 1 + k],
    R:  [(1 + k * k) / 2, 1],
    C:  [(3 + 2 * k + k * k) / 2, 0],
    Q:  [(1 + 2 * k + 3 * k * k) / 2, 1 - k]
  };

  // The three similar right triangles (numbering as on the reMarkable pages)
  var TRIANGLES = [
    ['BL', 'TL', 'T'],   // 3: legs 1 and alpha, right angle at TL
    ['BL', 'R', 'C'],    // 2: legs e and d (= tau), right angle at R, hypotenuse on the base
    ['R', 'T', 'Q']      // 1: legs a (= 1/alpha) and 1, right angle at R
  ];

  // Lines drawn per tile. The diagonal BL-T covers BL-R and R-T; Q-C is shared with the partner tile.
  var EDGES = [['BL', 'C'], ['C', 'Q'], ['Q', 'T'], ['T', 'TL'], ['TL', 'BL'], ['BL', 'T'], ['R', 'Q']];

  // Each tile pairs with a copy turned 180 degrees about the midpoint of Q-C: p -> Q + C - p.
  // The pair repeats on the lattice i*V1 + j*V2.
  var V1 = [(1 + k) * (1 + k) / 2, -(1 + k)];
  var V2 = [-(1 + k * k), -2];

  function partner(p) { return [P.Q[0] + P.C[0] - p[0], P.Q[1] + P.C[1] - p[1]]; }

  // Points of one triangle or edge for tile (i, j, flipped), in tile units, y up
  function place(names, i, j, flipped) {
    var ox = i * V1[0] + j * V2[0], oy = i * V1[1] + j * V2[1];
    return names.map(function (nm) {
      var p = flipped ? partner(P[nm]) : P[nm];
      return [p[0] + ox, p[1] + oy];
    });
  }

  // Lattice indices (i, j) of every tile pair that can touch the box [x0, x1] x [y0, y1] (tile units)
  function pairsCovering(x0, y0, x1, y1) {
    var det = V1[0] * V2[1] - V2[0] * V1[1];
    var lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(function (c) {
      var i = (c[0] * V2[1] - V2[0] * c[1]) / det, j = (V1[0] * c[1] - c[0] * V1[1]) / det;
      lo = [Math.min(lo[0], i), Math.min(lo[1], j)]; hi = [Math.max(hi[0], i), Math.max(hi[1], j)];
    });
    var out = [], m = 3;   // margin: a tile pair reaches up to ~3 lattice steps from its origin
    for (var i = Math.floor(lo[0]) - m; i <= Math.ceil(hi[0]) + m; i++)
      for (var j = Math.floor(lo[1]) - m; j <= Math.ceil(hi[1]) + m; j++) out.push([i, j]);
    return out;
  }

  /* Draw the tessellation as thin lines filling an <svg>.
     opts.unit   px per tile unit x (default 30)
     opts.color  stroke colour (default '#e3e3e3')
     opts.width  stroke width in px (default 1)
     opts.fill   optional {3: colour, 2: colour, 1: colour} to fill the triangles (for previews)
     The pattern is anchored with BL of tile (0, 0) at the top centre of the svg, so it doesn't
     shift sideways when the page is resized.
   Returns a redraw function; opts is read on every draw, so changing opts then calling it updates the
   pattern. */
  function background(svg, opts) {
    opts = opts || {};

    function draw() {
      var unit = opts.unit || 30, color = opts.color || '#e3e3e3', width = opts.width || 1;
      var W = svg.clientWidth || innerWidth, H = svg.clientHeight || innerHeight;
      var ox = W / 2, oy = 0;                       // screen position of the tile origin
      var x0 = -ox / unit, x1 = (W - ox) / unit, y0 = -(H - oy) / unit, y1 = oy / unit;
      var pairs = pairsCovering(x0, y0, x1, y1);
      var f = function (v) { return v.toFixed(3); };
      var sx = function (p) { return f(ox + unit * p[0]) + ' ' + f(oy - unit * p[1]); };

      var fills = '', d = '';
      pairs.forEach(function (ij) {
        [false, true].forEach(function (flip) {
          if (opts.fill) TRIANGLES.forEach(function (t, n) {
            fills += '<path fill="' + opts.fill[3 - n] + '" d="M' + place(t, ij[0], ij[1], flip).map(sx).join('L') + 'Z"/>';
          });
          EDGES.forEach(function (e) {
            var s = place(e, ij[0], ij[1], flip);
            d += 'M' + sx(s[0]) + 'L' + sx(s[1]);
          });
        });
      });
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      svg.innerHTML = fills + '<path fill="none" stroke="' + color + '" stroke-width="' + width +
        '" stroke-linecap="round" d="' + d + '"/>';
    }

    draw();
    var t;
    addEventListener('resize', function () { clearTimeout(t); t = setTimeout(draw, 100); });
    return draw;
  }

  root.Tessellation = {
    k: k, alpha: alpha, points: P, triangles: TRIANGLES, edges: EDGES, V1: V1, V2: V2,
    partner: partner, place: place, pairsCovering: pairsCovering, background: background
  };
})(window);
