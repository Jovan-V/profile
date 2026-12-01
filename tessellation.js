(function (root) {
  'use strict';

  // k = 1/tau, the real root of k^3 + k^2 + k = 1 (tau = tribonacci constant 1.8392867552...).
  // Newton's method from 0.5 converges to full double precision in a few steps.
  var k = 0.5;
  for (var n = 0; n < 50; n++) k -= (k * k * k + k * k + k - 1) / (3 * k * k + 2 * k + 1);

  var alpha = 1 + k;   // 1.5436890126920764; theta = atan(alpha) = 57.0649 deg

  var P = {
    BL: [0, 0],
    TL: [0, 1 + k],
    T:  [1, 1 + k],
    R:  [(1 + k * k) / 2, 1],
    C:  [(3 + 2 * k + k * k) / 2, 0],
    Q:  [(1 + 2 * k + 3 * k * k) / 2, 1 - k]
  };

  var TRIANGLES = [
    ['BL', 'TL', 'T'],
    ['BL', 'R', 'C'],
    ['R', 'T', 'Q']
  ];

  var EDGES = [['BL', 'C'], ['C', 'Q'], ['Q', 'T'], ['T', 'TL'], ['TL', 'BL'], ['BL', 'T'], ['R', 'Q']];

  var V1 = [(1 + k) * (1 + k) / 2, -(1 + k)];
  var V2 = [-(1 + k * k), -2];

  function partner(p) { return [P.Q[0] + P.C[0] - p[0], P.Q[1] + P.C[1] - p[1]]; }

  function place(names, i, j, flipped) {
    var ox = i * V1[0] + j * V2[0], oy = i * V1[1] + j * V2[1];
    return names.map(function (nm) {
      var p = flipped ? partner(P[nm]) : P[nm];
      return [p[0] + ox, p[1] + oy];
    });
  }

  function pairsCovering(x0, y0, x1, y1) {
    var det = V1[0] * V2[1] - V2[0] * V1[1];
    var lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(function (c) {
      var i = (c[0] * V2[1] - V2[0] * c[1]) / det, j = (V1[0] * c[1] - c[0] * V1[1]) / det;
      lo = [Math.min(lo[0], i), Math.min(lo[1], j)]; hi = [Math.max(hi[0], i), Math.max(hi[1], j)];
    });
    var out = [], m = 3;
    for (var i = Math.floor(lo[0]) - m; i <= Math.ceil(hi[0]) + m; i++)
      for (var j = Math.floor(lo[1]) - m; j <= Math.ceil(hi[1]) + m; j++) out.push([i, j]);
    return out;
  }

  function background(svg, opts) {
    opts = opts || {};

    function draw() {
      var unit = opts.unit || 30, color = opts.color || '#e3e3e3', width = opts.width || 1;
      var W = svg.clientWidth || innerWidth, H = svg.clientHeight || innerHeight;
      var ox = W / 2, oy = 0;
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
