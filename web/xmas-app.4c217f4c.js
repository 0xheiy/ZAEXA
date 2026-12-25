/* لایه‌ی سبکِ کریسمسِ ۲۰۲۶ برای اپ، /pairs و /report. بلوکِ ZX-XMAS آن را بعد از بالا آمدنِ اپ و فقط تا ۲ ژانویه می‌خواند. */
(function (root) {
  'use strict';
  var X = (root.ZxXmas = root.ZxXmas || {}),
    A = root.ZxXmasArt;
  if (X.app || !A || !A.sit) return;
  var d = document,
    H = d.documentElement,
    reduce = !!(root.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches),
    dead = false,
    off = [];
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function mix(a, b, t) {
    return a + (b - a) * t;
  }
  function ss(a, b, x) {
    x = clamp((x - a) / (b - a), 0, 1);
    return x * x * (3 - 2 * x);
  }
  function isDark() {
    return H.dataset.theme === 'dark';
  }
  function guard(f) {
    return function (e) {
      if (dead) return;
      try {
        f(e);
      } catch (x) {
        kill();
      }
    };
  }
  function listen(t, k, f, o) {
    f = guard(f);
    t.addEventListener(k, f, o);
    off.push(function () {
      t.removeEventListener(k, f, o);
    });
  }
  function watch(el, o, f) {
    var m = new MutationObserver(guard(f));
    m.observe(el, o);
    off.push(function () {
      m.disconnect();
    });
  }
  /* یک حلقه برای هر چیزِ متحرک؛ وقتی کاری نمانده هیچ فریمی خواسته نمی‌شود */
  var jobs = [],
    raf = 0,
    last = 0;
  function run(j) {
    if (jobs.indexOf(j) < 0) jobs.push(j);
    if (!raf && !dead) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }
  var tick = guard(function (now) {
    raf = 0;
    var dt = clamp((now - last) / 1000 || 0.016, 0, 0.05);
    last = now;
    jobs = jobs.filter(function (j) {
      return j(dt) !== false;
    });
    if (jobs.length) raf = requestAnimationFrame(tick);
  });

  /* عکس‌ها: آویزها همان اول؛ نیم‌تنه و دستِ یتی (X.done) فقط بعد از یک سواپِ موفق خوانده می‌شود */
  var P = {},
    FIT = root.ZxOrnFit || {};
  function pics(names, ok) {
    var left = names.length;
    names.forEach(function (n) {
      var i = new Image();
      i.onload = guard(function () {
        P[n] = i;
        if (!--left) ok();
      });
      i.src = A[n];
    });
  }
  if (root.ZxOrnFit)
    pics(Object.keys(FIT), function () {
      if (balls) balls.draw();
    });

  /* ---- آویزها از لبه‌ی بالای صفحه: یک ردیف کنارِ لوگو و یک ردیف بینِ منو و دکمه‌ها ---- */
  var LOGO =
      'M1056.93 82.82L389.82 697.98L408.48 694.32L621.13 638.16C646.93 630.71 675.01 625.48 699.85 615.12L1366.9 0L1348.37 3.6L1137.12 59.38C1110.83 66.97 1082.25 72.29 1056.93 82.82ZM378.38 44.36C426.561 87.253 471.142 135.016 522.445 174.137C524.394 175.623 526.685 176.598 529.109 176.951C574.206 183.521 620.65 179.966 666.08 183.49C674.53 184.08 683.243 185.448 691.645 187.571C697.323 189.003 718.554 196.673 731.434 209.913L742.615 222.148L752.319 234.384C752.319 234.384 766.844 256.476 770.443 267.07C774.105 264.275 823.385 219.888 823.385 219.888L875.68 171.21C835.31 115.75 781.34 66.41 712.93 50.3C695.18 45.82 676.7 46.55 658.55 45.86L378.38 44.36ZM1378.38 653.58C1330.2 610.687 1285.61 562.548 1234.31 523.404C1232.36 521.916 1230.07 520.941 1227.64 520.589C1182.55 514.049 1136.11 517.984 1090.68 514.46C1082.04 513.721 1075.63 512.848 1065.68 509.95C1048.59 503.01 1039.64 497.104 1025.92 486.019C1025.92 486.019 1017.18 477.823 1015.11 475.626C1013.05 473.429 1008.13 468.78 1004.44 463.848C1000.76 458.915 993.452 448.451 985.684 429.962C979.248 435.335 930 481.5 930 481.5L881.08 526.74C921.45 582.2 975.42 631.54 1043.83 647.65C1061.58 652.13 1080.06 651.4 1098.2 652.08L1378.38 653.58Z',
    MARK = null;
  function ramp(c, x0, y0, x1, y1) {
    var g = c.createLinearGradient(x0, y0, x1, y1);
    [
      [0, '#22EFF6'],
      [0.22, '#22D2F5'],
      [0.42, '#43B5F7'],
      [0.58, '#7396F8'],
      [0.78, '#9C82F9'],
      [1, '#C56CF5']
    ].forEach(function (k) {
      g.addColorStop(k[0], k[1]);
    });
    return g;
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function rg(c, x0, y0, r0, x1, y1, r1, L) {
    var g = c.createRadialGradient(x0, y0, r0, x1, y1, r1);
    L.forEach(function (k) {
      g.addColorStop(k[0], k[1]);
    });
    return g;
  }
  /* a soft-edged patch without canvas blur: nested fills */
  function patch(c, draw, a, n) {
    for (var i = 0; i < n; i++) {
      c.globalAlpha = (a / n) * 1.25;
      draw(1 - (i / n) * 0.34);
      c.fill();
    }
    c.globalAlpha = 1;
  }
  function glass(c, x, y, r, a, dark) {
    var T = c.globalAlpha;
    c.save();
    c.translate(x, y);
    if (!dark) {
      c.fillStyle = rg(c, r * 0.06, r * 0.12, r * 0.8, r * 0.06, r * 0.12, r * 1.2, [
        [0, 'rgba(40,48,96,.30)'],
        [1, 'rgba(40,48,96,0)']
      ]);
      c.fillRect(-r * 1.6, -r * 1.6, r * 3.4, r * 3.4);
    }
    c.save();
    c.beginPath();
    c.arc(0, 0, r, 0, 7);
    c.clip();
    c.save();
    c.rotate(a);
    c.fillStyle = ramp(c, -r * 0.96, r * 0.3, r * 0.96, -r * 0.3);
    c.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
    var k = (r * 1.56) / 1000;
    c.save();
    c.scale(k, k);
    c.translate(-878.38, -349);
    c.fillStyle = '#fff';
    c.fill((MARK = MARK || new Path2D(LOGO)));
    c.restore();
    c.restore();
    /* form: light from the upper left, night on the lower right */
    c.fillStyle = rg(c, -r * 0.42, -r * 0.52, 0, -r * 0.42, -r * 0.52, r * 1.25, [
      [0, 'rgba(255,255,255,.34)'],
      [0.45, 'rgba(255,255,255,.08)'],
      [1, 'rgba(255,255,255,0)']
    ]);
    c.fillRect(-r, -r, r * 2, r * 2);
    c.fillStyle = rg(
      c,
      -r * 0.34,
      -r * 0.44,
      r * 0.62,
      -r * 0.1,
      -r * 0.14,
      r * 1.34,
      dark
        ? [
            [0, 'rgba(9,6,34,0)'],
            [0.45, 'rgba(9,6,34,.20)'],
            [0.82, 'rgba(9,6,34,.66)'],
            [1, 'rgba(9,6,34,.82)']
          ]
        : [
            [0, 'rgba(24,18,70,0)'],
            [0.5, 'rgba(24,18,70,.12)'],
            [1, 'rgba(24,18,70,.52)']
          ]
    );
    c.fillRect(-r, -r, r * 2, r * 2);
    /* the rim catches the sky: teal on one side, orchid on the other */
    c.fillStyle = rg(c, -r * 0.1, -r * 0.08, r * 0.86, 0, 0, r * 1.02, [
      [0, 'rgba(120,235,255,0)'],
      [0.55, 'rgba(150,215,255,.10)'],
      [1, dark ? 'rgba(165,220,255,.58)' : 'rgba(255,255,255,.60)']
    ]);
    c.fillRect(-r, -r, r * 2, r * 2);
    c.fillStyle = rg(c, -r * 0.13, -r * 0.13, r * 0.82, 0, 0, r * 1.02, [
      [0, 'rgba(214,132,251,0)'],
      [0.5, 'rgba(214,132,251,.10)'],
      [1, 'rgba(226,156,255,.52)']
    ]);
    c.fillRect(-r, -r, r * 2, r * 2);
    /* window and strip light */
    c.save();
    c.rotate(-0.6);
    c.fillStyle = '#fff';
    patch(
      c,
      function (k) {
        var w = r * 0.4 * k,
          h = r * 0.25 * k;
        c.beginPath();
        c.moveTo(-w, -r * 0.7 - h * 0.7);
        c.quadraticCurveTo(0, -r * 0.7 - h * 1.55, w, -r * 0.7 - h * 0.7);
        c.quadraticCurveTo(w * 0.96, -r * 0.7 + h * 0.3, w * 0.78, -r * 0.7 + h);
        c.quadraticCurveTo(0, -r * 0.7 + h * 0.36, -w * 0.78, -r * 0.7 + h);
        c.quadraticCurveTo(-w * 0.96, -r * 0.7 + h * 0.3, -w, -r * 0.7 - h * 0.7);
        c.closePath();
      },
      0.85,
      5
    );
    c.restore();
    c.strokeStyle = 'rgba(238,232,255,.62)';
    c.lineWidth = r * 0.055;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(0, 0, r * 0.86, -0.34, 0.4);
    c.stroke();
    c.fillStyle = rg(c, 0, -r * 1.02, 0, 0, -r * 1.02, r * 0.42, [
      [0, 'rgba(8,6,28,.55)'],
      [1, 'rgba(8,6,28,0)']
    ]);
    c.fillRect(-r, -r, r * 2, r);
    c.restore();
    /* cap and ring */
    c.rotate(a);
    var w = r * 0.19,
      y0 = -r * 0.985,
      h = r * 0.2,
      g = c.createLinearGradient(-w, 0, w, 0);
    (dark
      ? [
          [0, '#6d6890'],
          [0.22, '#f4f2ff'],
          [0.42, '#aaa5c8'],
          [0.7, '#dedaf2'],
          [1, '#5c5780']
        ]
      : [
          [0, '#8d8aa8'],
          [0.22, '#ffffff'],
          [0.42, '#b9b6cf'],
          [0.7, '#efedf9'],
          [1, '#7f7c9a']
        ]
    ).forEach(function (k) {
      g.addColorStop(k[0], k[1]);
    });
    c.fillStyle = g;
    rr(c, -w, y0 - h, w * 2, h * 1.12, r * 0.045);
    c.fill();
    c.strokeStyle = 'rgba(40,34,80,.35)';
    c.lineWidth = Math.max(0.5, r * 0.016);
    for (var i = -2; i <= 2; i++) {
      c.beginPath();
      c.moveTo(i * w * 0.36, y0 - h * 0.86);
      c.lineTo(i * w * 0.36, y0 + h * 0.02);
      c.stroke();
    }
    c.strokeStyle = dark ? '#c9c5e6' : '#8e8ba8';
    c.lineWidth = Math.max(1, r * 0.042);
    c.beginPath();
    c.arc(0, y0 - h - r * 0.075, r * 0.085, 0, 7);
    c.stroke();
    c.restore();
    c.globalAlpha = T;
  }

  /* [نام، چقدر پایین بیاید، بزرگی]؛ در هر جای خالی از اولِ ردیف تا جایی که بینشان هوا بماند. تک‌جا مالِ گویِ زائکساست */
  var ROWS = [
      [
        ['star', 0.12, 0.96],
        ['zx', 0.55, 1],
        ['flake', 0.1, 0.92],
        ['cane', 0.95, 1],
        ['teal', 0.22, 0.92],
        ['stocking', 0.9, 1],
        ['bell', 0.15, 1]
      ],
      [
        ['bell', 0.35, 1],
        ['gift', 0.95, 1.04],
        ['gold', 0.2, 0.92],
        ['tree', 0.85, 0.96],
        ['pink', 0.2, 0.92],
        ['star', 0.8, 0.92]
      ]
    ],
    S0 = 46,
    R0 = 20;
  var balls = null;
  function ballStart() {
    var head = d.querySelector('header'),
      logo = head && head.querySelector('.logo');
    if (!logo) return;
    var c = d.createElement('canvas'),
      k = c.getContext('2d'),
      B = [],
      X0 = 0,
      S = 0,
      T = 0,
      t = 0;
    c.className = 'zxBall';
    c.setAttribute('aria-hidden', 'true');
    d.body.append(c);
    /* جاهای خالیِ هدر را می‌سنجد: بینِ لوگو و دکمه‌ی بعدی، و بینِ منو و دکمه‌های سمتِ راست؛ جا نباشد چیزی نیست */
    function place() {
      var g0 = logo.getBoundingClientRect().right,
        hh = head.getBoundingClientRect(),
        z = clamp(hh.height / 72, 0.7, 1),
        old = B,
        deep = 0,
        E = [],
        G = [];
      head.querySelectorAll('a,button,.nav,.chip').forEach(function (e) {
        if (logo.contains(e) || !e.getClientRects().length) return;
        var b = e.getBoundingClientRect();
        if (b.top < hh.top + 60 && b.bottom > hh.top && b.right > g0) E.push([b.left, b.right]);
      });
      E.sort(function (a, b) {
        return a[0] - b[0];
      });
      E.forEach(function (e, i) {
        if (!G.length && e[0] - g0 >= 34) G.push([g0, e[0], 0]);
        else if (i && G.length < 2 && e[0] - g0 >= 54) G.push([g0, e[0], 1]);
        g0 = Math.max(g0, e[1]);
      });
      B = [];
      if (hh.height > 40)
        G.forEach(function (g) {
          var w = g[1] - g[0],
            air = clamp(10 + (w - 175) * 0.09, 10, 30),
            L = [],
            sum = 0,
            x = g[0],
            n;
          ROWS[g[2]].some(function (q) {
            var zx = q[0] === 'zx',
              f = FIT[q[0]],
              s = zx ? 0 : S0 * q[2] * z;
            if (!zx && !f) return true;
            var hw = zx ? R0 * z : f[2] * s;
            if ((w - sum - 2 * hw) / (L.length + 2) < air) return true;
            sum += 2 * hw;
            L.push({ q: q, f: f, s: s, hw: hw });
          });
          if (!g[2] && L.length < 2) {
            n = Math.min(R0 * z, (w - 15) / 2);
            if (n < 8.5) return;
            sum = 2 * n;
            L = [{ q: ROWS[0][1], f: null, s: 0, hw: n }];
          }
          n = (w - sum) / (L.length + 1);
          L.forEach(function (e) {
            var q = e.q,
              f = e.f,
              s = e.s,
              r = s ? 0 : e.hw,
              F = s ? [f[0] * s, f[4] * s] : [1.36 * r, r],
              up = F[0] + 4,
              id = g[2] + q[0],
              o = old.filter(function (e) {
                return e.id === id;
              })[0] || { id: id, a: 0, w: 0, z: reduce ? 1 : 0, v: 0 };
            x += n + e.hw;
            o.k = q[0];
            o.s = s;
            o.h = s ? f[0] : 0;
            o.e = s ? f[1] : 0;
            o.hw = e.hw;
            o.r = s ? Math.max(e.hw, (f[3] + f[4]) * s * 0.45) : r;
            o.x = x;
            o.dn = F[1];
            o.l = up + q[1] * Math.max(0, hh.height - 5 - F[1] - up);
            deep = Math.max(deep, o.l + F[1]);
            B.push(o);
            x += e.hw;
          });
        });
      c.hidden = !B.length;
      if (!B.length) return;
      X0 = Math.floor(B[0].x - 46);
      S = Math.ceil(B[B.length - 1].x + 46 - X0);
      T = Math.ceil(deep + 12);
      var q = Math.min(3, root.devicePixelRatio || 1);
      c.style.left = X0 + 'px';
      c.style.width = S + 'px';
      c.style.height = T + 'px';
      c.width = Math.round(S * q);
      c.height = Math.round(T * q);
      k.setTransform(q, 0, 0, q, 0, 0);
      draw();
    }
    function draw() {
      var dark = isDark();
      k.clearRect(0, 0, S, T);
      B.forEach(function (o) {
        if (o.z < 0.02 || (o.s && !P[o.k])) return;
        var len = o.l * o.z,
          X = o.x - X0,
          sn = Math.sin(o.a),
          cs = Math.cos(o.a),
          end = len - (o.s ? o.s * o.h : o.r * 1.36);
        k.strokeStyle = dark ? 'rgba(200,196,226,.72)' : 'rgba(112,118,142,.75)';
        k.lineWidth = 1.05;
        k.beginPath();
        k.moveTo(X, -2);
        k.lineTo(X + sn * end, cs * end);
        k.stroke();
        if (!o.s) {
          glass(k, X + sn * len, cs * len, o.r, -o.a, dark);
          return;
        }
        k.save();
        if (!dark) {
          var q = c.width / S;
          k.shadowColor = 'rgba(40,48,96,.30)';
          k.shadowBlur = 5 * q;
          k.shadowOffsetX = q;
          k.shadowOffsetY = 2.5 * q;
        }
        k.translate(X + sn * len, cs * len);
        k.rotate(-o.a);
        k.drawImage(P[o.k], -(0.5 + o.e) * o.s, -o.s / 2, o.s, o.s);
        k.restore();
      });
    }
    function step(dt) {
      var n = Math.ceil(dt / 0.009),
        h = dt / n,
        i,
        busy = 0;
      t += dt;
      for (i = 0; i < n; i++) {
        B.forEach(function (o, m) {
          if (t < m * 0.09) return;
          o.v += ((1 - o.z) * 88 - o.v * 9.5) * h;
          o.z += o.v * h;
          o.w += (-Math.sin(o.a) * (1500 / Math.max(26, o.l * o.z)) - o.w * 1.25) * h;
          o.a = clamp(o.a + o.w * h, -0.7, 0.7);
        });
        /* همسایه‌ها به هم می‌خورند، از هم رد نمی‌شوند */
        for (var a = 0; a < B.length; a++)
          for (var b = a + 1; b < B.length; b++) {
            var A = B[a],
              C = B[b],
              dx = C.x + Math.sin(C.a) * C.l * C.z - A.x - Math.sin(A.a) * A.l * A.z,
              dy = Math.cos(C.a) * C.l * C.z - Math.cos(A.a) * A.l * A.z,
              gap = Math.hypot(dx, dy) - A.r - C.r - 1;
            if (gap < 0 && A.z > 0.6 && C.z > 0.6) {
              A.w += (gap * 20) / A.l;
              C.w -= (gap * 20) / C.l;
            }
          }
      }
      draw();
      B.forEach(function (o) {
        busy = Math.max(busy, Math.abs(o.w) + Math.abs(o.a) * 4 + Math.abs(o.v) + Math.abs(1 - o.z));
      });
      if (busy < 0.014) {
        B.forEach(function (o) {
          o.a = o.w = o.v = 0;
          o.z = 1;
        });
        draw();
        return false;
      }
    }
    function push(o, w) {
      if (reduce || c.hidden) return;
      o.w += clamp(w, -3.2, 3.2);
      run(step);
    }
    balls = {
      list: function () {
        return B;
      },
      el: c,
      push: push,
      draw: guard(draw)
    };
    place();
    if (!reduce) {
      B.forEach(function (o, i) {
        o.a = i % 2 ? -0.18 : 0.2;
      });
      run(step);
    }
    var px = null,
      sy = scrollY;
    listen(
      root,
      'pointermove',
      function (e) {
        if (px !== null && e.clientY < T + 30)
          B.forEach(function (o) {
            var q = Math.hypot(e.clientX - o.x - Math.sin(o.a) * o.l, e.clientY - o.l),
              z = o.r * 1.3 + 10;
            if (q < z) push(o, clamp(e.clientX - px, -24, 24) * 0.085 * (1 - q / z));
          });
        px = e.clientX;
      },
      { passive: true }
    );
    listen(
      root,
      'scroll',
      function () {
        var n = scrollY,
          v = n - sy;
        sy = n;
        if (Math.abs(v) > 14)
          B.forEach(function (o, i) {
            push(o, clamp(v, -70, 70) * 0.009 * (i % 2 ? -1 : 1));
          });
      },
      { passive: true }
    );
    listen(root, 'hashchange', function () {
      B.forEach(function (o, i) {
        push(o, 1.5 * (i % 2 ? -1 : 1));
      });
    });
    listen(root, 'resize', place);
    if (root.ResizeObserver) {
      var ro = new ResizeObserver(guard(place));
      [].forEach.call(head.children, function (e) {
        ro.observe(e);
      });
      off.push(function () {
        ro.disconnect();
      });
    }
    watch(H, { attributes: true, attributeFilter: ['data-theme'] }, draw);
    off.push(function () {
      c.remove();
    });
  }

  /* ---- بعد از سواپِ موفق: یتی از پشتِ کادرِ «You paid» سر بلند می‌کند، دست تکان می‌دهد و همان‌جا می‌ماند ---- */
  var LOOK = [0, -24, 12, 0, 24, -12, 0],
    arrived = 0,
    waiting = [];
  function doneArt(go) {
    if (arrived === 2) return go();
    waiting.push(go);
    if (arrived || !X.done) return;
    arrived = 1;
    var j = d.createElement('script');
    j.src = X.done;
    j.async = true;
    j.onload = guard(function () {
      pics(['bust0', 'bust1', 'bust2', 'bust3', 'bust4', 'paw', 'wave'], function () {
        arrived = 2;
        waiting.splice(0).forEach(function (f) {
          f();
        });
      });
    });
    j.onerror = function () {
      arrived = 0;
      waiting = [];
    };
    d.body.append(j);
  }
  function doneMount(el) {
    if (!el.hidden && el.querySelector('.sdLegs') && !el.querySelector('.zxDone'))
      doneArt(
        guard(function () {
          doneShow(el);
        })
      );
  }
  function doneShow(el) {
    var legs = el.querySelector('.sdLegs');
    if (el.hidden || !legs || legs.querySelector('.zxDone')) return;
    var box = legs.getBoundingClientRect(),
      free = box.right;
    if (!box.width) return;
    /* فقط اگر کنارِ عنوان جا هست؛ روی هیچ نوشته‌ای نمی‌افتد */
    [].forEach.call(el.querySelectorAll('h3,.sdSub'), function (e) {
      var g = d.createRange();
      g.selectNodeContents(e);
      free = Math.min(free, box.right - g.getBoundingClientRect().right);
    });
    var U = clamp((free - 12) / 2.05, 0, 48);
    if (U < 30) return;
    var w = Math.round(U * 2.05),
      h = Math.round(U * 1.72) + 12,
      c = d.createElement('canvas'),
      q = Math.min(3, root.devicePixelRatio || 1),
      k,
      t = 0,
      y = h - 12,
      x = w * 0.44;
    c.className = 'zxDone';
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'width:' + w + 'px;height:' + h + 'px';
    c.width = w * q;
    c.height = h * q;
    k = c.getContext('2d');
    k.setTransform(q, 0, 0, q, 0, 0);
    legs.append(c);
    function pic(n, a, b, s) {
      if (P[n]) k.drawImage(P[n], a, b, s, s);
    }
    function body(yaw) {
      var u = clamp(yaw / 12 + 2, 0, 4),
        i = Math.min(3, Math.floor(u)),
        f = ss(0.38, 0.62, u - i),
        s = 1.95 * U,
        g = k.globalAlpha;
      if (f < 0.999) pic('bust' + i, -s / 2, (-s * 323) / 400, s);
      if (f > 0.001) {
        k.globalAlpha = g * f;
        pic('bust' + (i + 1), -s / 2, (-s * 323) / 400, s);
        k.globalAlpha = g;
      }
    }
    /* v: وضعِ دستی که سلام می‌دهد (src/wave.js) یا null. تن پشتِ لبه‌ی کادر بریده می‌شود، دست از شانه کامل است */
    function draw(u, yaw, nod, v, pl, pr) {
      var dark = isDark(),
        W0 = root.ZxWaveFit,
        up = v ? v.up : 0;
      k.clearRect(0, 0, w, h);
      function pose(f) {
        k.save();
        k.translate(x - Math.max(0.05 * U, x + W0.reach * U - w + 1) * up, y + (1 - u) * 1.3 * U - 0.15 * U * up);
        k.rotate(nod - 0.052 * up - (v ? 0.013 * v.sw : 0));
        f();
        k.restore();
      }
      if (u > 0.01) {
        k.save();
        k.beginPath();
        k.rect(0, 0, w, y);
        k.clip();
        pose(function () {
          body(yaw);
        });
        k.restore();
      }
      k.fillStyle = dark ? '#e9e6ff' : '#ffffff';
      if (!dark) {
        k.shadowColor = 'rgba(80,90,150,.45)';
        k.shadowBlur = 2.5 * q;
        k.shadowOffsetY = q;
      }
      var a0 = x - 0.86 * U,
        a1 = x + 0.92 * U;
      k.beginPath();
      k.moveTo(a0, y + 1.8);
      k.bezierCurveTo(a0 + 6, y - 3.6, a0 + 16, y - 3.4, a0 + 24, y - 3);
      k.bezierCurveTo(mix(a0, a1, 0.45), y - 4.8, mix(a0, a1, 0.6), y - 2.6, a1 - 14, y - 3.6);
      k.bezierCurveTo(a1 - 6, y - 3.8, a1, y - 1, a1, y + 1.8);
      k.bezierCurveTo(a1 - 5, y + 4.4, a1 - 10, y + 1.8, a1 - 15, y + 2.2);
      k.bezierCurveTo(a1 - 19, y + 6, a1 - 24, y + 4.6, a1 - 27, y + 1.8);
      k.lineTo(a0 + 20, y + 1.8);
      k.bezierCurveTo(a0 + 16, y + 4.8, a0 + 9, y + 4.4, a0, y + 1.8);
      k.closePath();
      k.fill();
      k.shadowColor = 'transparent';
      k.shadowBlur = 0;
      k.shadowOffsetY = 0;
      function hand(f, z, dy, al) {
        if (z < 0.01 || al < 0.01) return;
        var s = 0.62 * 0.6 * U;
        k.save();
        k.globalAlpha = al;
        k.translate(x + f * 0.6 * U, y + 1 - dy);
        k.scale(f * z, z);
        pic('paw', -s / 2, -s * 0.5, s);
        k.restore();
      }
      hand(-1, pl, 0, 1);
      if (v)
        pose(function () {
          k.translate((0.6 - W0.h[0][0]) * U * (1 - v.r), 0);
          root.ZxWave(k, P.wave, v.r, v.ph, U, 1);
        });
      hand(1, pr, v ? v.r * 0.5 * U : 0, v ? 1 - ss(0.02, 0.1, v.r) : 1);
    }
    function rise(a, b, t) {
      var z = clamp((t - a) / (b - a), 0, 1) - 1;
      return z * z * (2.1 * z + 1.1) + 1;
    }
    function pop(a, t) {
      return t < a ? 0 : t < a + 0.16 ? 1.2 * ss(a, a + 0.16, t) : mix(1.2, 1, ss(a + 0.16, a + 0.32, t));
    }
    if (reduce) {
      draw(1, 0, 0, null, 1, 1);
      return;
    }
    run(function (dt) {
      if (!c.isConnected || el.hidden) return false;
      t += dt;
      var s = t - 1.15,
        v = root.ZxWave.time(s - 1.05),
        g = s - 1.05 - root.ZxWave.over - 0.3,
        i = Math.floor(g / 1.7),
        yaw = g < 0 ? 0 : mix(i ? LOOK[(i - 1) % 7] : 0, LOOK[i % 7] || 0, ss(0, 0.26, g - i * 1.7));
      if (s < 0) return;
      if (i > 6) {
        draw(1, 0, 0, null, 1, 1);
        return false;
      }
      draw(s < 0.3 ? 0 : rise(0.3, 1.05, s), yaw, -yaw * 0.0011 + Math.sin(s * 1.1) * 0.01 * ss(1, 2, s), v, pop(0, s), pop(0.16, s));
    });
  }
  ['swapDone', 'solSwapDone'].forEach(function (id) {
    var e = d.getElementById(id);
    if (e) {
      watch(e, { childList: true, attributes: true, attributeFilter: ['hidden'] }, function () {
        doneMount(e);
      });
    }
  });

  /* ---- جاهای خالی: یتی با گوی نشسته است. فقط این جمله‌ها؛ پیامِ خطا، نامعلوم و هر چیزی که عدد یا حکم دارد هرگز ---- */
  var SPOTS = [
    ['folioBody', '.empty.intro', /^(Connect a wallet to see what you hold|Your Solana portfolio)/, ''],
    ['venueBody', '.empty', /^Enter an amount and we will quote/, 'zxSide'],
    ['safetyBody', '.empty', /^Pick a token to/, 'zxSide'],
    ['tokList', '.empty', /^Nothing found/, ''],
    ['flowBody', '.fbMsg', /^No (new pairs are in the list|established tokens are listed)/, ''],
    ['emptyState', null, /^Nothing collected yet/, '']
  ];
  var fits =
    root.ResizeObserver &&
    new ResizeObserver(
      guard(function (L) {
        L.forEach(function (x) {
          if (x.target.zxLook) x.target.zxLook();
        });
      })
    );
  SPOTS.forEach(function (s) {
    var box = d.getElementById(s[0]);
    if (!box) return;
    function look() {
      var e = s[1] ? box.querySelector(s[1]) : box;
      if (!e || !s[2].test(e.textContent.trim())) return;
      /* کنارِ متن: فقط اگر متن با او هم در یک خط می‌ماند، تا کارت یک پیکسل هم بلندتر نشود */
      if (s[3] && innerWidth > 720) {
        e.classList.remove('zxSit', s[3]);
        var g = d.createRange();
        g.selectNodeContents(e);
        if (!e.offsetWidth || e.clientWidth - g.getBoundingClientRect().width < 140) return;
      }
      e.classList.add('zxSit');
      if (s[3]) e.classList.add(s[3]);
    }
    look();
    watch(box, { childList: true }, look);
    if (s[3] && fits) {
      box.zxLook = look;
      fits.observe(box);
    }
  });
  off.push(function () {
    if (fits) fits.disconnect();
  });

  var st = d.createElement('style');
  st.textContent =
    '.zxBall{position:fixed;top:0;z-index:31;pointer-events:none}.zxBall[hidden]{display:none}' +
    '.swapDone .sdLegs{position:relative}.zxDone{position:absolute;right:6px;bottom:calc(100% - 12px);pointer-events:none;z-index:1}' +
    '.zxSit::before{content:"";display:block;flex:none;width:118px;height:123px;margin:0 auto 14px;background:url(' +
    A.sit +
    ') 50% 0/500% 100% no-repeat;pointer-events:none}' +
    '@media(min-width:721px){.zxSit.zxSide{position:relative;padding-left:106px;padding-right:16px}.zxSit.zxSide::before{position:absolute;left:18px;bottom:0;margin:0;width:78px;height:81.2px}}' +
    '@media(max-width:720px){.zxSit::before{width:100px;height:104px}}' +
    '@media(prefers-reduced-motion:no-preference){.zxSit::before{animation:zxLook 13s step-end 3s infinite}}' +
    '@keyframes zxLook{0%{background-position-x:50%}16%{background-position-x:25%}16.8%{background-position-x:0}34%{background-position-x:25%}34.8%{background-position-x:50%}58%{background-position-x:75%}58.8%{background-position-x:100%}74%{background-position-x:75%}74.8%{background-position-x:50%}100%{background-position-x:50%}}';
  d.head.append(st);
  off.push(function () {
    st.remove();
    d.querySelectorAll('.zxDone').forEach(function (e) {
      e.remove();
    });
    d.querySelectorAll('.zxSit').forEach(function (e) {
      e.classList.remove('zxSit', 'zxSide');
    });
  });

  function kill() {
    if (dead) return;
    dead = true;
    X.app = null;
    if (raf) cancelAnimationFrame(raf);
    jobs = [];
    off.forEach(function (f) {
      try {
        f();
      } catch (e) {}
    });
  }
  X.app = {
    kill: kill,
    balls: function () {
      return balls;
    },
    busy: function () {
      return jobs.length;
    }
  };
  guard(ballStart)();
})(window);
