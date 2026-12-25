/* لایه‌ی کریسمسِ ۲۰۲۶، صفحه‌ی معرفی. بی‌کتابخانه، بی‌درخواستِ بیرونی. بلوکِ ZX-XMAS در web/landing.html آن را بعد از بارشدنِ صفحه و فقط تا ۲ ژانویه می‌خواند.
   نامِ فایل هشِ محتواست (کشِ یک‌ساله)؛ بعد از هر ویرایش نام و بلوکِ ZX-XMAS با هم عوض می‌شوند. */
/* Zaexa winter layer: aurora, a price chart you can ski, and the mark as a tiny resort. No library, no request. */
(function (root) {
  'use strict';
  var RAMP = [
    [0, '#22EFF6'],
    [0.22, '#22D2F5'],
    [0.42, '#43B5F7'],
    [0.58, '#7396F8'],
    [0.78, '#9C82F9'],
    [1, '#C56CF5']
  ];
  var MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
  var PAL = {
    dark: {
      ahead: 'rgba(226,224,255,.62)',
      flake: '#ffffff',
      txt2: '#f0eef7',
      card: '#131020',
      line: '#302842',
      amber: '#FFC46B',
      smoke: '#d9d4ff',
      spray: '#ffffff',
      vol: 'rgba(168,150,255,.20)',
      wire: 'rgba(190,184,240,.55)'
    },
    light: {
      ahead: 'rgba(104,116,166,.55)',
      flake: '#aab6dc',
      txt2: '#14161a',
      card: '#ffffff',
      line: '#d6dae1',
      amber: '#F2A33A',
      smoke: '#8e98bd',
      spray: '#a9b6e0',
      vol: 'rgba(115,150,248,.16)',
      wire: 'rgba(86,98,150,.60)'
    }
  };
  function isDark() {
    return root.document ? document.documentElement.dataset.theme === 'dark' : true;
  }
  function ramp(c, x0, y0, x1, y1, a) {
    var g = c.createLinearGradient(x0, y0, x1, y1);
    RAMP.forEach(function (s) {
      g.addColorStop(s[0], a == null ? s[1] : hexA(s[1], a));
    });
    return g;
  }
  function hexA(h, a) {
    var n = parseInt(h.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function lin(c, x0, y0, x1, y1, list) {
    var g = c.createLinearGradient(x0, y0, x1, y1);
    list.forEach(function (k, i) {
      g.addColorStop(i / (list.length - 1), k);
    });
    return g;
  }
  function rnd(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  function noise(x, s) {
    var i = Math.floor(x),
      f = x - i,
      u = f * f * (3 - 2 * f);
    return rnd(i + s * 57) * (1 - u) + rnd(i + 1 + s * 57) * u;
  }
  function mix(a, b, t) {
    return a + (b - a) * t;
  }
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function ss(a, b, x) {
    x = clamp((x - a) / (b - a), 0, 1);
    return x * x * (3 - 2 * x);
  }

  /* ---------- aurora: thin vertical rays standing on slow curtains ---------- */
  function auroraStrip() {
    var s = document.createElement('canvas');
    s.width = 2;
    s.height = 128;
    var c = s.getContext('2d'),
      g = c.createLinearGradient(0, 0, 0, 128);
    [
      [0, '#C56CF5', 0],
      [0.22, '#C56CF5', 0.1],
      [0.48, '#9C82F9', 0.3],
      [0.7, '#5fa3f8', 0.55],
      [0.86, '#22D2F5', 0.92],
      [0.935, '#5ff7f2', 1],
      [1, '#22EFF6', 0]
    ].forEach(function (k) {
      g.addColorStop(k[0], hexA(k[1], k[2]));
    });
    c.fillStyle = g;
    c.fillRect(0, 0, 2, 128);
    return s;
  }
  var RIB = [
    { y: 0.4, h: 0.62, a: 0.62, f: 3.1, g: 7.3, s: 0.1, q: 0.16, p: 0.4, A: 0.085, B: 0.03, seed: 3, l: 0.3, r: 1.18 },
    { y: 0.27, h: 0.46, a: 0.42, f: 2.2, g: 5.6, s: -0.07, q: 0.12, p: 2.1, A: 0.07, B: 0.024, seed: 9, l: -0.12, r: 0.74 },
    { y: 0.56, h: 0.4, a: 0.3, f: 2.7, g: 8.2, s: 0.06, q: -0.11, p: 4.4, A: 0.06, B: 0.022, seed: 17, l: 0.46, r: 1.3 }
  ];
  function drawAurora(c, w, h, t, strip, gain, n) {
    c.clearRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    n = Math.round(w);
    RIB.forEach(function (r) {
      for (var i = 0; i < n; i++) {
        var u = i / n,
          e = ss(r.l, r.l + 0.3, u) * (1 - ss(r.r - 0.34, r.r, u));
        if (e <= 0.01) continue;
        var y = (r.y + r.A * Math.sin(u * r.f * 2 + t * r.s * 2 + r.p) + r.B * Math.sin(u * r.g * 2 - t * r.q * 2 + r.p * 2)) * h,
          uw = u + 0.02 * noise(u * 11, r.seed + 6),
          k = 0.42 + 0.58 * noise(u * 9 + t * 0.1 + r.seed, r.seed),
          f1 = noise(uw * 33 + t * 0.26, r.seed + 5),
          f2 = noise(uw * 83 - t * 0.34, r.seed + 8),
          f3 = noise(uw * 151 + t * 0.2, r.seed + 11),
          fine = 0.46 + 0.54 * (f1 * 0.56 + f2 * 0.3 + f3 * 0.14),
          H = r.h * h * k * (0.66 + 0.34 * f1);
        c.globalAlpha = Math.min(1, r.a * gain * e * (0.34 + 0.66 * noise(u * 6 - t * 0.13, r.seed + 2)) * fine * 1.22);
        c.drawImage(strip, 0, 0, 2, 128, i, y - H, 1, H * 1.07);
      }
    });
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  var GL = {};
  function glow(c, x, y, r, col, a) {
    var g = GL[col];
    if (!g) {
      g = GL[col] = document.createElement('canvas');
      g.width = g.height = 64;
      var k = g.getContext('2d'),
        q = k.createRadialGradient(32, 32, 0, 32, 32, 32);
      q.addColorStop(0, hexA(col, 1));
      q.addColorStop(0.35, hexA(col, 0.42));
      q.addColorStop(1, hexA(col, 0));
      k.fillStyle = q;
      k.fillRect(0, 0, 64, 64);
    }
    var A = c.globalAlpha;
    c.globalAlpha = A * a;
    c.drawImage(g, x - r, y - r, r * 2, r * 2);
    c.globalAlpha = A;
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
  /* a sleigh with nobody in it. origin: the sleigh, facing right; about 190 units long */
  var DEER =
      'M2 0C1 -7 5 -11 11 -11C18 -11 24 -12 28 -15L33 -23C34 -26 37 -28 40 -27L47 -24.5C48 -23.5 47.5 -22 46 -21.8L40.5 -21C39 -17 38 -12 35 -9C36 -6 40 -3.6 45 -4.4L46 -2.6C40 0 34 -1.6 31.4 -5C28 -4 22 -4 17 -5C14 -3 10 0 9 6L3.6 10.6L2 9.2L5.4 4.6C5 1 6 -2 6.6 -4C4.6 -3 3 -2 2 0Z',
    ANT = 'M37 -27C35 -33 30 -35 28 -40M35.4 -32C38 -34 38 -37 37 -40M31.6 -35.6C28.6 -36 26 -35 24 -36.6',
    dP,
    aP;
  function sleigh(c, t, col, tail) {
    dP = dP || new Path2D(DEER);
    aP = aP || new Path2D(ANT);
    c.fillStyle = col;
    c.strokeStyle = col;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(-26, 11);
    c.lineTo(20, 11);
    c.quadraticCurveTo(31, 11, 32, 1);
    c.moveTo(-14, 11);
    c.lineTo(-11, 5);
    c.moveTo(12, 11);
    c.lineTo(11, 5);
    c.stroke();
    c.beginPath();
    c.moveTo(-27, -14);
    c.bezierCurveTo(-27, -2, -22, 6, -10, 6);
    c.lineTo(12, 6);
    c.bezierCurveTo(21, 6, 25, -1, 24, -9);
    c.bezierCurveTo(19, -6, 13, -3, 4, -5);
    c.bezierCurveTo(-6, -7, -14, -9, -18, -17);
    c.bezierCurveTo(-20, -21, -27, -20, -27, -14);
    c.closePath();
    c.fill();
    c.lineWidth = 0.9;
    c.globalAlpha *= 0.8;
    c.beginPath();
    c.moveTo(24, -6);
    c.quadraticCurveTo(90, -14, 172, -20);
    c.stroke();
    c.globalAlpha /= 0.8;
    for (var i = 0; i < 3; i++) {
      c.save();
      c.translate(46 + i * 43, -2 - i * 5 + Math.sin(t * 5.2 - i * 1.1) * 2.4);
      c.rotate(-0.06 + Math.sin(t * 5.2 - i * 1.1 + 1) * 0.045);
      c.scale(0.86, 0.86);
      c.fill(dP);
      c.lineWidth = 2;
      c.stroke(aP);
      c.restore();
      if (i === 2) glow(c, 46 + i * 43 + 41, -22 - i * 5 + Math.sin(t * 5.2 - i * 1.1) * 2.4, 13, '#C56CF5', 0.95);
    }
  }

  root.ZxWinter = {
    RAMP: RAMP,
    PAL: PAL,
    MONO: MONO,
    isDark: isDark,
    ramp: ramp,
    hexA: hexA,
    lin: lin,
    rnd: rnd,
    noise: noise,
    mix: mix,
    clamp: clamp,
    ss: ss,
    auroraStrip: auroraStrip,
    drawAurora: drawAurora,
    glow: glow,
    sleigh: sleigh,
    rr: rr
  };
})(window);

/* عکس‌ها. هر فایلِ عکس یک اسکریپتِ هم‌دامنه است که ZxXmasArt را با data URI پر می‌کند؛ همه پیش از اولین نقاشی
   رمزگشایی می‌شوند. اگر یکی نرسد یا رمزگشایی نشود bad() صدا زده می‌شود و صفحه همان صفحه‌ی همیشگی می‌ماند. */
(function (root) {
  'use strict';
  var I = {},
    WAIT = 20000;
  function script(src, ok, bad) {
    var s = document.createElement('script'),
      t = setTimeout(function () {
        end(false);
      }, WAIT);
    function end(y) {
      if (!s) return;
      clearTimeout(t);
      s.onload = s.onerror = null;
      s = null;
      (y ? ok : bad)();
    }
    s.src = src;
    s.async = true;
    s.onload = function () {
      end(true);
    };
    s.onerror = function () {
      end(false);
    };
    document.body.appendChild(s);
  }
  function decode(ok, bad) {
    var A = root.ZxXmasArt || {},
      left = 1,
      failed = false;
    function one() {
      if (!--left && !failed) ok();
    }
    Object.keys(A).forEach(function (k) {
      var i = new Image();
      left++;
      i.onload = function () {
        I[k] = i;
        (i.decode ? i.decode() : Promise.resolve()).then(one, one);
      };
      i.onerror = function () {
        if (!failed) {
          failed = true;
          bad();
        }
      };
      i.src = A[k];
      delete A[k];
    });
    one();
  }
  root.ZxPics = {
    img: I,
    load: function (files, ok, bad) {
      var left = files.length,
        over = false;
      function no() {
        if (!over) {
          over = true;
          bad && bad();
        }
      }
      files.forEach(function (f) {
        script(
          f,
          function () {
            if (!over)
              decode(function () {
                if (!--left && !over) {
                  over = true;
                  ok();
                }
              }, no);
          },
          no
        );
      });
    }
  };
})(window);

/* یتی و وسایلِ صحنه: برشِ رندرهای سه‌بعدی. عددها همان دوربینِ رندرند. */
(function (root) {
  'use strict';
  var I = root.ZxPics.img,
    TILT = Math.cos((7 * Math.PI) / 180);
  function ss(a, b, x) {
    x = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  }
  /* دو قابِ همسایه فقط وقتی در هم محو می‌شوند که از یک حالت به حالتِ بعد می‌رود */
  function pair(c, name, n, u, x, y, s) {
    u = Math.max(0, Math.min(n - 1, u));
    var i = Math.min(n - 2, Math.floor(u)),
      f = ss(0.38, 0.62, u - i),
      g = c.globalAlpha,
      A = I[name + i],
      B = I[name + (i + 1)];
    if (!A || !B) return;
    if (f < 0.999) c.drawImage(A, x, y, s, s);
    if (f > 0.001) {
      c.globalAlpha = g * f;
      c.drawImage(B, x, y, s, s);
      c.globalAlpha = g;
    }
  }
  root.ZxYeti = {
    /* U: پیکسل در هر واحد؛ قدش حدودِ ۲٫۱۵ واحد است. v: ‎-1 دست‌ها بالا، 0 سُر خوردن، 1 جمع‌شده. مبدأ: وسطِ چوب‌ها روی برف */
    side: function (c, v, U) {
      var s = 3.1 * U;
      pair(c, 'side', 7, (v + 1) * 3, -s / 2, (-s * 394) / 440, s);
    },
    /* هُل‌دادن با باتوم. u: ۰ نوکِ باتوم‌ها جلوی پا توی برف، ۴ دست‌ها پشت، ۵ برگشتن در هوا، ۶ همان حالتِ سُر خوردن، ۷ دوباره ۰ */
    push: function (c, u, U) {
      if (!I.push0) return false;
      I.push6 = I.side3;
      I.push7 = I.push0;
      var s = 3.1 * U;
      pair(c, 'push', 8, u, -s / 2, (-s * 394) / 440, s);
      return true;
    },
    /* فقط پاها و چوب‌ها از چاله‌ی برف بیرون‌اند؛ u از ۰ تا ۳ لگد می‌زند. مبدأ: وسطِ چاله روی خطِ برف */
    legs: function (c, u, U) {
      var s = 3 * U;
      pair(c, 'leg', 4, u, -s / 2 - 0.06 * U, -s / 2 - 0.6575 * U, s);
    },
    /* yaw به درجه؛ مبدأ: وسطِ لبه‌ای که پشتش ایستاده */
    front: function (c, yaw, U) {
      var s = 1.95 * U;
      pair(c, 'front', 7, yaw / 12 + 3, -s / 2, (-s * 323) / 400, s);
    },
    paw: function (c, f, U) {
      var s = 0.62 * U;
      if (!I.paw) return;
      c.save();
      c.scale(f, 1);
      c.drawImage(I.paw, -s / 2, -s * 0.5, s, s);
      c.restore();
    },
    arm: function (c, U) {
      var s = 1.5 * U;
      if (I.arm) c.drawImage(I.arm, -s / 2, (-s * (200 + (0.65 * 400) / 1.5)) / 400, s, s);
    }
  };
  /* هر وسیله: ارتفاعِ دوربین، اندازه‌ی عکس به واحد، جابه‌جاییِ افقی */
  var M = {
    tree1: [0.98, 2.4, 0],
    tree2: [0.79, 1.95, 0],
    xmasa: [1.33, 3.1, 0],
    xmasb: [1.33, 3.1, 0],
    cabin: [0.98, 3.3, 0],
    lamp: [1.36, 3.0, 0],
    pot: [0.52, 1.75, 0],
    flagon: [1.28, 3.4, 0.62],
    flagoff: [1.28, 3.4, 0.62],
    gift: [0.44, 1.35, 0],
    bulb: [-0.28, 1.15, 0],
    pine: [0.98, 2.4, 0],
    xta: [1.33, 3.1, 0],
    xtb: [1.33, 3.1, 0],
    snowman: [1.24, 2.95, 0],
    snowhat: [1.24, 2.95, 0],
    gb: [0.44, 1.35, 0]
  };
  root.ZxSet = {
    img: I,
    /* s: پیکسل در هر واحد؛ (x,y) جایی که وسیله می‌ایستد */
    put: function (c, k, x, y, s, rot, al) {
      var m = M[k] || M[k.replace(/\d$/, '')],
        i = I[k],
        z = m[1] * s,
        g = c.globalAlpha;
      if (!i) return;
      if (al != null) c.globalAlpha = g * al;
      if (rot) {
        c.save();
        c.translate(x, y);
        c.rotate(rot);
        c.drawImage(i, -z * 0.5 - m[2] * s, -z * 0.5 - m[0] * TILT * s, z, z);
        c.restore();
      } else c.drawImage(i, x - z * 0.5 - m[2] * s, y - z * 0.5 - m[0] * TILT * s, z, z);
      if (al != null) c.globalAlpha = g;
    },
    /* نواری که از پهلو تکرار می‌شود؛ روی پیکسلِ کاملِ دستگاه تا درز پیدا نشود */
    strip: function (c, k, off, W, y, w, D) {
      var i = I[k];
      if (!i) return;
      w = Math.round(w * D) / D;
      y = Math.round(y * D) / D;
      var h = Math.round(((w * i.height) / i.width) * D) / D,
        x = Math.round(-(((off % w) + w) % w) * D) / D;
      for (; x < W; x += w) c.drawImage(i, x, y, w, h);
    }
  };
})(window);

/* Glass balls on threads: the brand ball and the three chains. Decals turn with the ball, the light does not. */
(function (root) {
  'use strict';
  var Z = root.ZxWinter,
    G = {
      mark: 'M1056.93 82.82L389.82 697.98L408.48 694.32L621.13 638.16C646.93 630.71 675.01 625.48 699.85 615.12L1366.9 0L1348.37 3.6L1137.12 59.38C1110.83 66.97 1082.25 72.29 1056.93 82.82ZM378.38 44.36C426.561 87.253 471.142 135.016 522.445 174.137C524.394 175.623 526.685 176.598 529.109 176.951C574.206 183.521 620.65 179.966 666.08 183.49C674.53 184.08 683.243 185.448 691.645 187.571C697.323 189.003 718.554 196.673 731.434 209.913L742.615 222.148L752.319 234.384C752.319 234.384 766.844 256.476 770.443 267.07C774.105 264.275 823.385 219.888 823.385 219.888L875.68 171.21C835.31 115.75 781.34 66.41 712.93 50.3C695.18 45.82 676.7 46.55 658.55 45.86L378.38 44.36ZM1378.38 653.58C1330.2 610.687 1285.61 562.548 1234.31 523.404C1232.36 521.916 1230.07 520.941 1227.64 520.589C1182.55 514.049 1136.11 517.984 1090.68 514.46C1082.04 513.721 1075.63 512.848 1065.68 509.95C1048.59 503.01 1039.64 497.104 1025.92 486.019C1025.92 486.019 1017.18 477.823 1015.11 475.626C1013.05 473.429 1008.13 468.78 1004.44 463.848C1000.76 458.915 993.452 448.451 985.684 429.962C979.248 435.335 930 481.5 930 481.5L881.08 526.74C921.45 582.2 975.42 631.54 1043.83 647.65C1061.58 652.13 1080.06 651.4 1098.2 652.08L1378.38 653.58Z',
      base: 'M54.921 110.034C85.359 110.034 110.034 85.402 110.034 55.017C110.034 24.6319 85.359 0 54.921 0C26.0432 0 2.35281 22.1714 0 50.3923H72.8467V59.6416H3.9565e-07C2.35281 87.8625 26.0432 110.034 54.921 110.034Z',
      sol: 'M100.48 69.3817L83.8068 86.8015C83.4444 87.1799 83.0058 87.4816 82.5185 87.6878C82.0312 87.894 81.5055 88.0003 80.9743 88H1.93563C1.55849 88 1.18957 87.8926 0.874202 87.6912C0.558829 87.4897 0.31074 87.2029 0.160416 86.8659C0.0100923 86.529 -0.0359181 86.1566 0.0280382 85.7945C0.0919944 85.4324 0.263131 85.0964 0.520422 84.8278L17.2061 67.408C17.5676 67.0306 18.0047 66.7295 18.4904 66.5234C18.9762 66.3172 19.5002 66.2104 20.0301 66.2095H99.0644C99.4415 66.2095 99.8104 66.3169 100.126 66.5183C100.441 66.7198 100.689 67.0067 100.84 67.3436C100.99 67.6806 101.036 68.0529 100.972 68.415C100.908 68.7771 100.737 69.1131 100.48 69.3817ZM83.8068 34.3032C83.4444 33.9248 83.0058 33.6231 82.5185 33.4169C82.0312 33.2108 81.5055 33.1045 80.9743 33.1048H1.93563C1.55849 33.1048 1.18957 33.2121 0.874202 33.4136C0.558829 33.6151 0.31074 33.9019 0.160416 34.2388C0.0100923 34.5758 -0.0359181 34.9482 0.0280382 35.3103C0.0919944 35.6723 0.263131 36.0083 0.520422 36.277L17.2061 53.6968C17.5676 54.0742 18.0047 54.3752 18.4904 54.5814C18.9762 54.7875 19.5002 54.8944 20.0301 54.8952H99.0644C99.4415 54.8952 99.8104 54.7879 100.126 54.5864C100.441 54.3849 100.689 54.0981 100.84 53.7612C100.99 53.4242 101.036 53.0518 100.972 52.6897C100.908 52.3277 100.737 51.9917 100.48 51.723L83.8068 34.3032ZM1.93563 21.7905H80.9743C81.5055 21.7907 82.0312 21.6845 82.5185 21.4783C83.0058 21.2721 83.4444 20.9704 83.8068 20.592L100.48 3.17219C100.737 2.90357 100.908 2.56758 100.972 2.2055C101.036 1.84342 100.99 1.47103 100.84 1.13408C100.689 0.79713 100.441 0.510296 100.126 0.308823C99.8104 0.107349 99.4415 1.24074e-05 99.0644 0L20.0301 0C19.5002 0.000878397 18.9762 0.107699 18.4904 0.313848C18.0047 0.519998 17.5676 0.821087 17.2061 1.19848L0.524723 18.6183C0.267681 18.8866 0.0966198 19.2223 0.0325185 19.5839C-0.0315829 19.9456 0.0140624 20.3177 0.163856 20.6545C0.31365 20.9913 0.561081 21.2781 0.875804 21.4799C1.19053 21.6817 1.55886 21.7896 1.93563 21.7905Z',
      rh: ['M6.5 17.5c.6-4.6 3.7-8.4 9.6-9.6-.4 5.6-3.9 9.2-8.4 9.6', 'M6.5 17.5 13 11']
    },
    P2 = {},
    mix = Z.mix;
  function path(k, d) {
    return P2[k] || (P2[k] = new Path2D(d));
  }
  var BALL = {
    zx: {
      base: function (c, r) {
        return Z.ramp(c, -r * 0.96, r * 0.3, r * 0.96, -r * 0.3);
      },
      wt: 0.4,
      decal: function (c, r) {
        var s = (r * 1.56) / 1000;
        c.save();
        c.scale(s, s);
        c.translate(-878.38, -349);
        c.fillStyle = '#fff';
        c.fill(path('m', G.mark));
        c.restore();
      }
    },
    base: {
      base: function () {
        return '#0a4bff';
      },
      wt: 0.3,
      decal: function (c, r) {
        c.save();
        var s = (r * 1.0) / 55;
        c.scale(s, s);
        c.translate(-55, -55);
        c.fillStyle = '#fff';
        c.beginPath();
        c.arc(55, 55, 54, 0, 7);
        c.fill();
        c.fillStyle = '#0052FF';
        c.fill(path('b', G.base));
        c.restore();
      }
    },
    sol: {
      base: function () {
        return '#16161f';
      },
      wt: 0.1,
      decal: function (c, r) {
        var s = (r * 1.16) / 101;
        c.save();
        c.scale(s, s);
        c.translate(-50.5, -44);
        var g = c.createLinearGradient(8.5, 90, 89, -3);
        [
          [0.08, '#9945FF'],
          [0.3, '#8752F3'],
          [0.5, '#5497D5'],
          [0.6, '#43B4CA'],
          [0.72, '#28E0B9'],
          [0.97, '#19FB9B']
        ].forEach(function (k) {
          g.addColorStop(k[0], k[1]);
        });
        c.fillStyle = g;
        c.fill(path('s', G.sol));
        c.restore();
      }
    },
    rh: {
      base: function () {
        return '#00c805';
      },
      wt: 0.4,
      decal: function (c, r) {
        var s = (r * 1.42) / 12;
        c.save();
        c.scale(s, s);
        c.translate(-11.6, -12.6);
        c.fillStyle = '#fff';
        c.fill(path('r1', G.rh[0]));
        c.strokeStyle = '#00C805';
        c.lineWidth = 1.2;
        c.lineCap = 'round';
        c.stroke(path('r2', G.rh[1]));
        c.restore();
      }
    }
  };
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
  function glass(c, x, y, r, a, kind, dark) {
    var B = BALL[kind],
      T = c.globalAlpha;
    c.save();
    c.translate(x, y);
    if (!dark) {
      c.fillStyle = rg(c, r * 0.16, r * 0.22, r * 0.7, r * 0.16, r * 0.22, r * 1.38, [
        [0, 'rgba(40,48,96,.26)'],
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
    c.fillStyle = B.base(c, r);
    c.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
    B.decal(c, r);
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
      0.9 - B.wt * 0.12,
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
    Z.rr(c, -w, y0 - h, w * 2, h * 1.12, r * 0.045);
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
  /* the string of four. o: list of {k,x,l,r,d} — pivot x, thread length to the ball centre, radius, delay */
  root.ZxOrn = function () {
    var L = [],
      t = 0,
      px = null,
      py = 0,
      api = {};
    api.set = function (list) {
      L = list.map(function (o, i) {
        var q = L[i] || { a: 0, w: 0, z: 0, v: 0 };
        return Object.assign(q, o);
      });
      api.list = L;
    };
    api.push = function (x, y, vx) {
      L.forEach(function (o) {
        var X = o.x + Math.sin(o.a) * o.l * o.z,
          Y = o.y0 + Math.cos(o.a) * o.l * o.z,
          d = Math.hypot(x - X, y - Y);
        if (d < o.r * 1.9) o.w += (Z.clamp(vx, -26, 26) * 0.016 * (1 - d / (o.r * 1.9)) * 60) / Math.max(60, o.l);
      });
    };
    api.shake = function (v) {
      L.forEach(function (o, i) {
        o.w += Z.clamp(v, -60, 60) * 0.0032 * (i % 2 ? 1 : -1) * (1 + 0.3 * Math.sin(i * 4));
      });
    };
    api.reset = function () {
      t = 0;
      L.forEach(function (o) {
        o.a = o.w = o.z = o.v = 0;
      });
    };
    api.step = function (dt) {
      t += dt;
      var n = Math.ceil(dt / 0.009),
        h = dt / n;
      for (var k = 0; k < n; k++)
        L.forEach(function (o, i) {
          if (t < o.d) return;
          /* drop on a springy thread, then swing */ var f = (1 - o.z) * 88 - o.v * 9.5;
          o.v += f * h;
          o.z += o.v * h;
          var len = Math.max(40, o.l * o.z);
          o.w += (-Math.sin(o.a) * (1500 / len) - o.w * 0.42 + Math.sin(t * 0.7 + i * 1.9) * 0.03 + Math.sin(t * 1.3 + i * 3.1) * 0.018) * h;
          o.a += o.w * h;
          if (o.a > 1) {
            o.a = 1;
            o.w *= -0.4;
          }
          if (o.a < -1) {
            o.a = -1;
            o.w *= -0.4;
          }
        });
      /* neighbours bump instead of passing through each other */
      for (var a = 0; a < L.length; a++)
        for (var b = a + 1; b < L.length; b++) {
          var A = L[a],
            B = L[b],
            ax = A.x + Math.sin(A.a) * A.l * A.z,
            ay = Math.cos(A.a) * A.l * A.z,
            bx = B.x + Math.sin(B.a) * B.l * B.z,
            by = Math.cos(B.a) * B.l * B.z,
            d = Math.hypot(ax - bx, ay - by),
            m = A.r + B.r + 2;
          if (A.z > 0.6 && B.z > 0.6 && d < m) {
            var s = ax < bx ? 1 : -1,
              q = (m - d) * 0.1;
            A.w -= (s * q * 60) / A.l;
            B.w += (s * q * 60) / B.l;
          }
        }
    };
    api.draw = function (c, dark) {
      L.forEach(function (o) {
        if (o.z <= 0.01 && t < o.d) return;
        var len = o.l * o.z,
          X = o.x + Math.sin(o.a) * len,
          Y = o.y0 + Math.cos(o.a) * len,
          k = o.r * 1.36;
        c.strokeStyle = dark ? 'rgba(200,196,226,.72)' : 'rgba(112,118,142,.75)';
        c.lineWidth = 1.15;
        c.beginPath();
        c.moveTo(o.x, o.y0 - 2);
        c.lineTo(X - Math.sin(o.a) * k, Y - Math.cos(o.a) * k);
        c.stroke();
        glass(c, X, Y, o.r, -o.a, o.k, dark);
      });
    };
    return api;
  };
  root.ZxOrn.glass = glass;
})(window);

/* The chart you can ski. Runs by itself; a click or tap hands over the skis. */
(function (root) {
  'use strict';
  var Z = root.ZxWinter,
    YE = root.ZxYeti,
    ST = root.ZxSet,
    ss = Z.ss,
    mix = Z.mix,
    clamp = Z.clamp,
    rnd = Z.rnd,
    noise = Z.noise,
    PI = Math.PI;
  function ln(x, s) {
    var i = Math.floor(x),
      f = x - i;
    return rnd(i + s * 91) * (1 - f) + rnd(i + 1 + s * 91) * f;
  }
  var SN = {};
  function snowSheet(dark) {
    var k = dark ? 'd' : 'l';
    if (SN[k]) return SN[k];
    var N = 64,
      cv = (SN[k] = document.createElement('canvas'));
    cv.width = N;
    cv.height = 256;
    var c = cv.getContext('2d'),
      R = Z.RAMP;
    function col(u) {
      for (var i = 1; i < R.length; i++)
        if (u <= R[i][0]) {
          var a = R[i - 1],
            b = R[i],
            f = (u - a[0]) / (b[0] - a[0]),
            A = parseInt(a[1].slice(1), 16),
            B = parseInt(b[1].slice(1), 16);
          return [16, 8, 0].map(function (s) {
            return mix((A >> s) & 255, (B >> s) & 255, f);
          });
        }
      return [197, 108, 245];
    }
    for (var i = 0; i < N; i++) {
      var q = col(i / (N - 1)),
        m = dark ? 0.36 : 0.07,
        w = dark ? [214, 216, 255] : [255, 255, 255],
        r = q
          .map(function (v, j) {
            return Math.round(mix(w[j], v, m));
          })
          .join(','),
        r2 = q
          .map(function (v, j) {
            return Math.round(mix(dark ? [120, 112, 214][j] : [255, 255, 255][j], v, dark ? 0.34 : 0.15));
          })
          .join(','),
        g = c.createLinearGradient(0, 0, 0, 256);
      (dark
        ? [
            [0, r, 0.84],
            [0.045, r, 0.64],
            [0.16, r2, 0.36],
            [0.36, r2, 0.14],
            [1, r2, 0]
          ]
        : [
            [0, r, 1],
            [0.25, r, 1],
            [0.6, r2, 0.92],
            [1, r2, 0.55]
          ]
      ).forEach(function (k) {
        g.addColorStop(k[0], 'rgba(' + k[1] + ',' + k[2] + ')');
      });
      c.fillStyle = g;
      c.fillRect(i, 0, 1, 256);
    }
    return cv;
  }
  /* بافتِ برف: عکسِ کوچک، بزرگ‌شده، با چند دانه‌ی براق */
  function grain(i) {
    var g = document.createElement('canvas');
    g.width = 512;
    g.height = 256;
    var k = g.getContext('2d');
    k.drawImage(i, 0, 0, 512, 256);
    for (var n = 0; n < 130; n++) {
      k.fillStyle = 'rgba(255,255,255,' + (0.47 + 0.53 * rnd(n + 900)).toFixed(2) + ')';
      k.fillRect(Math.floor(rnd(n + 3) * 512), Math.floor(rnd(n + 500) * 256), 1, 1);
    }
    return g;
  }
  root.ZxSlope = function (cv, opt) {
    opt = opt || {};
    var c = cv.getContext('2d'),
      W = 0,
      H = 0,
      D = 1,
      p,
      dark,
      t = 0,
      mode = 'auto',
      cy = 0,
      camReady = false,
      P = [],
      FL = [],
      trail = [],
      pots = [],
      gates = [],
      gifts = [],
      gFrom = -1e9,
      sxFrom = 0,
      sxT = 9,
      U = 52,
      K = 0.58,
      seed = opt.seed || 3,
      from = -1e9;
    var G = 0.1,
      base = 280,
      GR = 980,
      J = 405,
      slow = 1,
      overT = 0,
      api = {},
      best = 0,
      lite = false;
    var S = {
      x: 0,
      y: 0,
      v: 280,
      vy: 0,
      air: false,
      a: 0,
      rot: 0,
      rv: 0,
      pose: 0.2,
      hold: false,
      ht: 0,
      d: 0,
      exits: 0,
      flips: 0,
      gifts: 0,
      land: 0,
      ft: 3,
      fr: 3,
      hole: 0,
      again: false,
      leg: 0,
      legTo: 0,
      pu: -1,
      px: 0,
      pt: 0,
      pw: 0,
      why: ''
    };
    function h(x) {
      return G * x + (noise(x / 560, seed) - 0.5) * 136 + (noise(x / 215, seed + 1) - 0.5) * 44 + (noise(x / 88, seed + 2) - 0.5) * 9;
    }
    function sl(x) {
      return (h(x + 3) - h(x - 3)) / 6;
    }
    /* long skis: the slope they lie on, and how far a dip or a crest lifts them */
    function sk(x) {
      var e = 0.7 * U;
      return (h(x + e) - h(x - e)) / (2 * e);
    }
    function lift(x) {
      var k = sk(x),
        y0 = h(x),
        m = 0,
        i,
        e;
      for (i = -3; i <= 3; i++) {
        e = i * 0.3 * U;
        m = Math.min(m, h(x + e) - k * e - y0);
      }
      return m;
    }
    function size() {
      var r = cv.getBoundingClientRect();
      W = Math.max(1, r.width);
      H = Math.max(1, r.height);
      D = Math.min(W < 700 ? 2 : 1.75, root.devicePixelRatio || 1);
      if (opt.dpr) D = opt.dpr;
      if (lite) D = Math.min(D, 1);
      cv.width = Math.round(W * D);
      cv.height = Math.round(H * D);
      G = clamp(118 / W, 0.08, 0.15);
      base = W < 700 ? 235 : 290;
      U = opt.u || (W < 700 ? 42 : 56);
      K = 0.58;
      FL = [];
      for (var i = 0, n = Math.round(clamp((W * H) / 9500, 26, 80)); i < n; i++)
        FL.push([rnd(i + 1) * W, rnd(i + 77) * H, 0.6 + rnd(i + 31) * 1.7, 0.5 + rnd(i + 9) * 0.9]);
      S.y = h(S.x);
      camReady = false;
    }
    function theme() {
      dark = Z.isDark();
      p = Z.PAL[dark ? 'dark' : 'light'];
    }
    function reset(keep) {
      if (!keep) S.x += 0;
      S.hole = 0;
      S.again = false;
      S.pu = -1;
      S.pw = 0;
      S.d = 0;
      S.exits = 0;
      S.flips = 0;
      S.gifts = 0;
      S.air = false;
      S.vy = 0;
      S.rot = 0;
      S.rv = 0;
      S.a = Math.atan(sl(S.x));
      S.y = h(S.x);
      S.v = base;
      S.why = '';
      overT = 0;
      slow = 1;
      from = S.x + (mode === 'play' ? 260 : 0);
      pots = pots.filter(function (q) {
        return q.x < S.x - 40;
      });
      gates = gates.filter(function (q) {
        return q.x < S.x - 40;
      });
      gifts = gifts.filter(function (q) {
        return q.x < S.x - 40;
      });
      gFrom = S.x + 90;
    }
    var CELL = 232,
      POLE = 122,
      VIL = 2900;
    function lit(i) {
      return noise(i / 3.7, seed + 30) > 0.4 && !inVillage(i * CELL);
    }
    function hang(i) {
      return lit(i) && lit(i + 1) && rnd(i * 4.7 + seed) < 0.62;
    }
    /* a flag needs clear air: no lamp post through it, no present in front of it */
    function crowded(l) {
      var i = Math.round((l + 20) / CELL),
        j = Math.round((l + 20) / CELL - 0.5);
      return (lit(i) && Math.abs(i * CELL - l - 26) < 46) || (hang(j) && Math.abs((j + 0.5) * CELL - l - 26) < 62);
    }
    function inVillage(x) {
      var m = (((x - VC) % VIL) + VIL) % VIL;
      return m < 410 || m > VIL - 350;
    }
    var VC = 700;
    function feed() {
      var end = S.x + W * 1.1,
        g0 = Math.max(gFrom, gifts.length ? gifts[gifts.length - 1].x + 1 : S.x - W * 0.5);
      for (var i = Math.ceil((g0 - CELL * 0.5) / CELL); i * CELL + CELL * 0.5 < end; i++) {
        var gx = i * CELL + CELL * 0.5;
        if (hang(i)) gifts.push({ x: gx, y: (h(i * CELL) + h((i + 1) * CELL)) / 2 - POLE + 22 + 30, k: Math.floor(rnd(i + 66) * 5), up: 1 });
        else if (rnd(i * 2.9 + seed) < 0.34 && !inVillage(gx))
          for (var j = 0; j < 3; j++) gifts.push({ x: gx - 34 + j * 34, y: h(gx - 34 + j * 34) - 1, k: Math.floor(rnd(i * 5 + j) * 5), up: 0 });
      }
      while (gifts.length && gifts[0].x < S.x - W) gifts.shift();
      var l = Math.max(from, pots.length ? pots[pots.length - 1].x : S.x + 240);
      while (l < end) {
        var k = Math.round(l) * 0.137,
          gap = mode === 'play' ? mix(820, 430, ss(0, 14000, S.d)) : 1050;
        l += gap * (0.75 + 0.6 * rnd(k));
        for (var j = 0; j < 14 && (sl(l) < -0.04 || nearCabin(l) || nearGate(l)); j++) l += 28;
        pots.push({ x: l });
      }
      l = gates.length ? gates[gates.length - 1].x : S.x + W * 0.3;
      while (l < end) {
        l += 1350 * (0.85 + 0.4 * rnd(l * 0.071));
        for (
          j = 0;
          j < 40 &&
          (inVillage(l) ||
            crowded(l) ||
            pots.some(function (q) {
              return Math.abs(q.x - l) < 170;
            }));
          j++
        )
          l += 34;
        gates.push({ x: l, on: 0 });
      }
      while (pots.length && pots[0].x < S.x - W) pots.shift();
      while (gates.length && gates[0].x < S.x - W) gates.shift();
    }
    /* no tree right behind a flag or a pot */
    function open(x) {
      return (
        !gates.some(function (g) {
          return x > g.x - 46 && x < g.x + 104;
        }) &&
        !pots.some(function (g) {
          return Math.abs(g.x - x) < 54;
        })
      );
    }
    function nearGate(x) {
      return gates.some(function (g) {
        return Math.abs(g.x - x) < 170;
      });
    }
    function nearCabin(x) {
      return (
        inVillage(x) ||
        gifts.some(function (g) {
          return !g.up && Math.abs(g.x - x) < 46;
        })
      );
    }
    /* he turns around his belly, 1.1 units above the snow */
    function com() {
      var r = Math.atan(sk(S.x)),
        C = 1.1 * U;
      return [S.x + C * Math.sin(r), S.y - C * Math.cos(r)];
    }
    function airtime() {
      var y = S.y,
        vy = S.vy,
        x = S.x,
        q = 0;
      while (q < 3) {
        q += 0.02;
        vy += GR * 0.02;
        y += vy * 0.02;
        x += S.v * 0.02;
        if (y >= h(x)) break;
      }
      return q;
    }
    function jump(k) {
      if (S.air) return false;
      S.vy = sl(S.x) * S.v - J * (k || 1);
      S.y -= 1;
      S.air = true;
      S.pose = -1;
      S.rot = 0;
      S.rv = 0;
      puff(9, 0.9);
      return true;
    }
    function puff(n, k) {
      for (var i = 0; i < n; i++)
        P.push({
          x: S.x - 0.5 * U + Math.random() * U,
          y: h(S.x) - 1,
          vx: S.v * (0.25 + 0.5 * Math.random()) * k - 60 * Math.random(),
          vy: -(40 + 150 * Math.random()) * k,
          l: 0,
          m: 0.35 + 0.45 * Math.random(),
          r: 0.8 + 1.7 * Math.random()
        });
    }
    /* زمین‌خوردن: با کله می‌رود توی برف. چرخش طوری حساب می‌شود که درست لحظه‌ی رسیدن وارونه باشد؛ بعد فقط پاها و چوب‌ها بیرون می‌مانند */
    function fail(why) {
      if (mode !== 'play') {
        S.a = Math.atan(sl(S.x));
        return;
      }
      mode = 'over';
      S.why = why;
      overT = 0;
      slow = 0.3;
      best = Math.max(best, pct());
      S.air = true;
      S.v = Math.max(S.v * 0.9, U * 4.6);
      S.vy = Math.min(0, sl(S.x) * S.v) - 330;
      var T = airtime(),
        k = PI * (2 * Math.round((S.a / PI - 1) / 2) + 1);
      if (k < S.a && S.a - k > 0.75 * PI) k += 2 * PI;
      S.rv = (k + Math.atan(sk(S.x + S.v * T)) - S.a) / T;
      puff(26, 1.3);
      if (opt.on) opt.on('over', api.state());
    }
    function take(o) {
      o.got = t || 0.001;
      for (var i = 0; i < 16; i++) {
        var an = (i / 16) * 6.28;
        P.push({
          x: o.x,
          y: o.y - 8,
          vx: S.v * 0.55 + Math.cos(an) * (60 + 90 * Math.random()),
          vy: Math.sin(an) * (60 + 90 * Math.random()) - 60,
          l: 0,
          m: 0.4 + 0.35 * Math.random(),
          r: 1 + 1.5 * Math.random(),
          c: ['#FFC46B', '#22D2F5', '#C56CF5', '#ffffff'][i % 4]
        });
      }
      if (mode === 'play') {
        S.gifts++;
        if (opt.on) opt.on('gift', api.state());
      }
    }
    function plunge() {
      S.y = h(S.x);
      S.air = false;
      S.vy = S.rv = 0;
      S.hole = 0.001;
      S.leg = S.legTo = 0;
      gifts.forEach(function (o) {
        if (!o.got && Math.abs(o.x - S.x) < 1.9 * U) take(o);
      });
      for (var i = 0; i < 52; i++)
        P.push({
          x: S.x + (Math.random() - 0.5) * U,
          y: S.y - 2,
          vx: S.v * 0.4 + (Math.random() - 0.5) * 330,
          vy: -(60 + 300 * Math.random()),
          l: 0,
          m: 0.5 + 0.6 * Math.random(),
          r: 0.9 + 2.6 * Math.random()
        });
    }
    /* لگد می‌زند، نفس می‌گیرد، دوباره لگد می‌زند */
    var KICK = [0, 3, 0, 3, 0, 3, 1, 1, 1, 1, 0, 3, 0, 3, 2, 2, 2, 2, 2, 2, 2];
    function pct() {
      return 100 * (1 - Math.exp(-S.d / 13000));
    }
    /* one clean picture at a time: he changes pose in a tenth of a second and never rests between two */
    function frame(dt) {
      var q = (S.pose + 1) * 3;
      if (Math.abs(q - S.ft) > 0.62) S.ft = Math.round(q);
      S.fr += clamp(S.ft - S.fr, -dt * 18, dt * 18);
    }
    /* باتوم: در جای صاف و سربالایی نوکِ هر دو را جلوی پا می‌زند توی برف، از کنارشان رد می‌شود (نوکِ باتوم سرِ جایش می‌ماند) و
    سرعت می‌گیرد؛ در سرازیری جمع می‌شود. TIP: وقتی به قابِ ۰ تا ۴ می‌رسد چقدر جلو رفته */
    var TIP = [0, 0.52, 1, 1.45, 2.1];
    function flat() {
      return (h(S.x + 1.5 * U) - h(S.x - 0.5 * U)) / (2 * U) < 0.17;
    }
    function tips(x, n) {
      for (var i = 0; i < n; i++)
        P.push({
          x: x + (Math.random() - 0.5) * 8,
          y: h(x) - 1,
          vx: S.v * 0.12 + (Math.random() - 0.5) * 70,
          vy: -(24 + 70 * Math.random()),
          l: 0,
          m: 0.25 + 0.3 * Math.random(),
          r: 0.6 + 1.2 * Math.random()
        });
    }
    function plant() {
      S.pu = 0;
      S.px = S.x;
      S.pt = 0;
      tips(S.x + 0.5 * U, 6);
    }
    function pole(dt) {
      if (S.air || mode === 'over' || mode === 'wait') {
        S.pu = -1;
        S.pw = 0;
        return;
      }
      if (S.pu < 0) {
        S.pw = flat() && S.land < 0.2 ? S.pw + dt : 0;
        if (S.pw > 0.16 && Math.abs(S.fr - 3) < 0.3) plant();
        return;
      }
      if (S.pu < 4) {
        var d = (S.x - S.px) / U,
          i = 0;
        while (i < 3 && d > TIP[i + 1]) i++;
        S.pu = Math.min(4, i + (d - TIP[i]) / (TIP[i + 1] - TIP[i]));
        S.v = Math.min(base * 1.5, S.v + 120 * dt);
        if (S.pu >= 4) tips(S.x - 1.5 * U, 5);
        return;
      }
      S.pt += dt;
      S.pu = 4 + 2 * clamp((S.pt - 0.09) / 0.26, 0, 1) + clamp((S.pt - 0.46) / 0.13, 0, 1);
      if (S.pt > 0.36 && S.pt < 0.46 && !flat()) {
        S.pu = -1;
        S.pw = 0;
      } else if (S.pu >= 7) plant();
    }
    function step(dt) {
      dt = Math.min(dt, 0.05);
      t += dt;
      frame(dt);
      pole(dt * (mode === 'over' ? slow : 1));
      if (mode === 'wait') {
        feed();
        fxSnow(dt, 0);
        for (var k = P.length; k--;) {
          P[k].l += dt;
          if (P[k].l > P[k].m) P.splice(k, 1);
        }
        cam(dt);
        return;
      }
      if (mode === 'over') {
        overT += dt;
        slow = mix(slow, 1, 1 - Math.exp(-dt * 2.2));
        S.pose = mix(S.pose, -1, 1 - Math.exp(-dt * 6));
      }
      var q = dt * slow,
        n = Math.max(1, Math.ceil(q / 0.0085)),
        i;
      for (i = 0; i < n; i++) sub(q / n);
      if (mode === 'over') again();
      feed();
      fx(q);
      cam(dt);
    }
    function sub(dt) {
      var s = sl(S.x);
      if (mode === 'over') {
        S.x += S.v * dt;
        if (S.hole) {
          S.v *= Math.exp(-dt * 11);
          S.y = h(S.x);
          S.hole += dt;
          S.legTo = S.hole < 0.3 ? 0 : KICK[Math.floor((S.hole - 0.3) / 0.17) % KICK.length];
          S.leg += clamp(S.legTo - S.leg, -dt * 22, dt * 22);
          return;
        }
        S.vy += GR * dt;
        S.y += S.vy * dt;
        S.a += S.rv * dt;
        if (S.vy > 0 && S.y >= h(S.x)) plunge();
        return;
      }
      if (mode === 'play') S.d += S.v * dt;
      if (!S.air) {
        S.v += (s * 640 - (S.v - base) * 0.9) * dt;
        S.v = clamp(S.v, base * 0.76, base * 1.5);
        var vy = s * S.v,
          by = S.y + vy * dt + 0.5 * GR * dt * dt;
        S.x += S.v * dt;
        var gy = h(S.x);
        if (gy > by + 0.35 && S.v > base * 0.98) {
          S.air = true;
          S.vy = vy;
          S.y = by;
          S.rot = 0;
          S.rv = 0;
        } else {
          S.y = gy;
          S.a = mix(S.a, Math.atan(sk(S.x)), 1 - Math.exp(-dt * 14));
        }
        S.land = Math.max(0, S.land - dt * 3);
        S.pose = mix(
          S.pose,
          S.pu >= 0 || S.pw > 0 ? 0 : clamp(0.3 + ((S.v - base) / base) * 1.3 + S.land * 0.6, 0, 1),
          1 - Math.exp(-dt * (S.pu >= 0 || S.pw > 0 ? 16 : 7))
        );
        if (mode === 'auto') {
          var nx = null;
          pots.forEach(function (o) {
            if (o.x > S.x && (nx === null || o.x < nx)) nx = o.x;
          });
          var gg = null;
          gifts.forEach(function (o) {
            if (o.up && !o.got && rnd(Math.round(o.x) * 0.37) < 0.42 && o.x > S.x + 20 && (gg === null || o.x < gg)) gg = o.x;
          });
          if (
            (nx !== null && nx - S.x < S.v * 0.3) ||
            (gg !== null && gg - S.x < S.v * 0.4 && gg - S.x > S.v * 0.3 && (nx === null || nx - gg > 150 || nx < gg - 60))
          ) {
            jump(1);
            var T = airtime();
            if (T > 0.76 && rnd(Math.round(S.x / 40)) < 0.4) S.rv = (-2 * PI) / T;
          }
        }
      } else {
        S.vy += GR * dt;
        S.x += S.v * dt;
        S.y += S.vy * dt;
        if (S.hold) {
          S.ht += dt;
          if (S.ht > 0.11) S.rv = mix(S.rv, -10.8, 1 - Math.exp(-dt * 14));
        } else if (mode === 'play') S.rv = mix(S.rv, 0, 1 - Math.exp(-dt * 9));
        S.a += S.rv * dt;
        S.rot += S.rv * dt;
        if (mode === 'play' && !S.hold) {
          var tg = Math.atan(sl(S.x + S.v * 0.15)) + 2 * PI * Math.round((S.a - Math.atan(s)) / (2 * PI));
          S.a = mix(S.a, tg, 1 - Math.exp(-dt * 5));
        }
        S.pose = mix(S.pose, Math.abs(S.rv) > 2 ? 1 : S.vy < 90 ? -1 : 0.35, 1 - Math.exp(-dt * (Math.abs(S.rv) > 2 ? 13 : 7)));
        var g = h(S.x);
        if (S.y >= g && S.vy > s * S.v - 40) {
          var df = S.a - Math.atan(sl(S.x));
          df -= 2 * PI * Math.round(df / (2 * PI));
          var hard = S.vy - s * S.v;
          S.y = g;
          S.air = false;
          S.land = clamp(hard / 520, 0, 1);
          S.vy = 0;
          puff(Math.round(4 + S.land * 16), 0.5 + S.land * 0.7);
          if (mode === 'play' && Math.abs(df) > 1.12) {
            S.air = true;
            fail('wipeout');
            return;
          }
          S.a -= 2 * PI * Math.round((S.a - Math.atan(sk(S.x))) / (2 * PI));
          var fl = Math.round(Math.abs(S.rot) / (2 * PI));
          if (fl && mode === 'play') {
            S.flips += fl;
            S.v = Math.min(base * 1.5, S.v + 70);
            if (opt.on) opt.on('flip', api.state());
          }
          S.rv = 0;
          S.rot = 0;
        }
      }
      pots.forEach(function (o) {
        if (!o.hit && Math.abs(S.x - o.x) < 0.42 * U && S.y > h(o.x) - 19) {
          if (mode === 'play') {
            o.hit = t;
            fail('honeypot');
          }
        }
      });
      if (mode !== 'over') {
        var cc = com();
        gifts.forEach(function (o) {
          if (!o.got && Math.abs(o.x - cc[0]) < 0.85 * U && Math.abs(o.y - (o.up ? 6 : 9) - cc[1]) < (o.up ? 1.05 : 1.4) * U) take(o);
        });
      }
      gates.forEach(function (o) {
        if (!o.on && S.x > o.x) {
          o.on = t || 0.001;
          if (mode === 'play') {
            S.exits++;
            if (opt.on) opt.on('exit', api.state());
          }
        }
      });
    }
    function fxSnow(dt, v) {
      FL.forEach(function (f) {
        f[0] -= (18 * f[3] + v * 0.1 * f[3]) * dt;
        f[1] += (20 + 22 * f[3]) * dt;
        if (f[1] > H + 4) {
          f[1] = -4;
          f[0] = Math.random() * W;
        }
        if (f[0] < -4) f[0] = W + 4;
      });
    }
    function fx(dt) {
      var i, o;
      for (i = P.length; i--;) {
        o = P[i];
        o.l += dt;
        if (o.l > o.m) {
          P.splice(i, 1);
          continue;
        }
        o.vy += 520 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        var g = h(o.x);
        if (o.y > g) {
          o.y = g;
          o.vy *= -0.2;
          o.vx *= 0.7;
        }
      }
      if (!S.air && mode !== 'over' && Math.random() < dt * (26 + S.v * 0.12))
        P.push({
          x: S.x - 0.95 * U,
          y: h(S.x - 0.95 * U) - 0.5,
          vx: S.v * 0.35 - 40 * Math.random(),
          vy: -(18 + 70 * Math.random()),
          l: 0,
          m: 0.28 + 0.3 * Math.random(),
          r: 0.6 + 1.1 * Math.random()
        });
      var L = trail[trail.length - 1];
      if (mode !== 'over' && (!L || S.x - L[0] > 5)) trail.push([S.x, S.y]);
      while (trail.length && trail[0][0] < S.x - W * 0.5) trail.shift();
      fxSnow(dt, S.v);
    }
    function cam(dt) {
      sxT += dt;
      var home = W * (W < 700 ? 0.3 : 0.35),
        sx = (api.sx = sxT < 3 ? mix(sxFrom, home, ss(0, 3, sxT)) : home),
        tg = h(S.x) * 0.55 + h(S.x + W * 0.16) * 0.45 - H * (opt.line || 0.47),
        i,
        q,
        lim = 1e9;
      var safe = opt.safe && opt.safe(W);
      if (safe)
        for (i = -20; i <= safe[0]; i += 20) {
          q = h(S.x - sx + i) - safe[1];
          if (q < lim) lim = q;
        }
      if (tg > lim) tg = lim;
      if (!camReady) {
        cy = tg;
        camReady = true;
      } else cy = Math.min(lim, mix(cy, tg, 1 - Math.exp(-dt * 2.6)));
    }
    var SP = {};

    /* کله توی برف: اول تا کمر فرو می‌رود (فقط بالای خطِ برف دیده می‌شود)، بعد عکسِ پاها با لبه‌ی چاله جایش را می‌گیرد؛ عکس هنوز نرسیده باشد همان‌طور وارونه می‌ماند */
    function stuck(cx) {
      var q = S.hole,
        E = 1 - Math.pow(1 - clamp(q / 0.14, 0, 1), 3),
        L = ST.img.leg0 ? ss(0.1, 0.145, q) : 0,
        X = S.x - cx,
        w = 2.4 * U,
        r = Math.atan(sk(S.x)),
        x,
        m;
      if (L < 1) {
        c.save();
        c.beginPath();
        c.moveTo(X - w, -60);
        for (x = X - w; x <= X + w; x += 6) c.lineTo(x, h(x + cx) - cy + 1);
        c.lineTo(X + w, -60);
        c.closePath();
        c.clip();
        m = com();
        c.translate(m[0] - cx - Math.sin(r) * E * 1.2 * U, m[1] - cy + Math.cos(r) * E * 1.2 * U);
        c.rotate(S.a);
        c.translate(0, 1.1 * U + 1);
        YE.side(c, S.fr / 3 - 1, U);
        c.restore();
      }
      if (L > 0) {
        c.save();
        c.globalAlpha = L;
        c.translate(X, h(S.x) - cy + 3);
        c.rotate(r + 0.13 * Math.exp(-q * 5) * Math.sin(q * 30));
        YE.legs(c, S.leg, 1.14 * U);
        c.restore();
      }
    }
    function draw() {
      c.setTransform(D, 0, 0, D, 0, 0);
      c.clearRect(0, 0, W, H);
      var cx = S.x - api.sx,
        x,
        i,
        lh = function (x) {
          return h(x + cx) - cy;
        };
      /* mountains and wooded hills: rendered strips that repeat, each at its own pace */
      var tm = dark ? 'night' : 'day',
        sc = W < 700 ? 0.72 : clamp(W / 1440, 0.86, 1.25),
        wf = 1330 * Math.min(sc, 1.06),
        wh = 1500 * sc,
        yf = H * (W < 700 ? 0.7 : 0.725) - wf * 0.236,
        yh = H * (W < 700 ? 0.42 : 0.425);
      c.globalAlpha = dark ? 0.72 : 0.92;
      ST.strip(c, 'far_' + tm, S.x * 0.05 + 240, W, yf, wf, D);
      c.globalAlpha = 1;
      ST.strip(c, 'hill_' + tm, S.x * 0.24, W, yh, wh, D);
      if (dark) {
        c.save();
        c.globalCompositeOperation = 'source-atop';
        c.fillStyle = Z.lin(c, 0, H * 0.2, 0, H * 0.62, ['rgba(10,8,24,.06)', 'rgba(10,8,24,.24)']);
        c.fillRect(0, 0, W, H * 0.75);
        c.restore();
      }
      /* what stands on the slope */
      var ps = W < 700 ? 0.8 : 1,
        tilt = function (x) {
          return Math.atan(sk(x + cx)) * 0.7;
        };
      function lit3(x, h, ph) {
        var y = lh(x) + 4,
          k = h / 2.4,
          w = 0.5 + 0.5 * Math.sin(t * 2.3 + ph);
        ST.put(c, 'xmasa', x, y, k, tilt(x) * 0.4);
        ST.put(c, 'xmasb', x, y, k, tilt(x) * 0.4, w);
        Z.glow(c, x, y - 2.48 * k, h * 0.2, p.amber, 0.55 + 0.15 * Math.sin(t * 3 + ph));
      }
      function cab(x, k, ph) {
        var y = lh(x) + 3,
          a,
          q;
        Z.glow(c, x - 0.2 * k, y - 0.55 * k, 1.5 * k, p.amber, 0.3);
        ST.put(c, 'cabin', x, y, k, tilt(x) * 0.5);
        for (a = 0; a < 4; a++) {
          q = (t * 0.2 + a / 4 + ph) % 1;
          Z.glow(c, x + 0.474 * k + q * 13 + Math.sin(q * 7 + a) * 2, y - 2.02 * k - q * 34, 4 + q * 12, p.smoke, 0.3 * (1 - q) * ss(0, 0.15, q));
        }
      }
      function present(x, y, k, n, r) {
        ST.put(c, 'gift' + (((n % 5) + 5) % 5), x, y, k * ps, r || 0);
      }
      for (i = Math.floor(cx / 126) - 1; i < (cx + W) / 126 + 1; i++) {
        var fx0 = i * 126 + rnd(i + 90) * 88;
        if (rnd(i * 7.7 + seed) < 0.58 && !inVillage(fx0) && open(fx0)) {
          x = fx0 - cx;
          if (x > -90 && x < W + 90) {
            if (rnd(i * 1.7 + 2) < 0.4) {
              var hh = (86 + 44 * rnd(i + 5)) * ps;
              lit3(x, hh, i);
              if (rnd(i + 3) < 0.5) {
                present(x - hh * 0.36, lh(x - hh * 0.36) + 2, 25, i, tilt(x));
                present(x + hh * 0.37, lh(x + hh * 0.37) + 2, 20, i + 2, tilt(x));
              }
            } else {
              var tq = rnd(i + 12);
              ST.put(c, tq < 0.5 ? 'tree1' : 'tree2', x, lh(x) + 4, ((44 + 46 * rnd(i + 31)) * ps) / (tq < 0.5 ? 2 : 1.6), tilt(x) * 0.4);
              if (tq > 0.72) ST.put(c, 'tree2', x + 34 * ps, lh(x + 34 * ps) + 4, ((34 + 16 * rnd(i + 8)) * ps) / 1.6, tilt(x) * 0.4);
            }
          }
        }
      }
      for (i = Math.floor((cx - VC) / VIL) - 1; i < (cx + W - VC) / VIL + 1; i++) {
        x = i * VIL + VC - cx;
        if (x < -520 || x > W + 520) continue;
        ST.put(c, 'tree1', x - 306, lh(x - 306) + 4, (88 / 2) * ps);
        cab(x - 226, 50 * ps, 0.2);
        lit3(x - 84, W < 700 ? 150 : 196, 1);
        present(x - 150, lh(x - 150) + 2, 27, 0, -0.03);
        present(x - 126, lh(x - 126) + 3, 21, 1, 0.02);
        present(x - 34, lh(x - 34) + 3, 29, 2, 0);
        present(x - 10, lh(x - 10) + 3, 20, 4, 0.03);
        cab(x + 88, 68 * ps, 0.55);
        ST.put(c, 'lamp', x + 184, lh(x + 184) + 2, (86 / 2.6) * ps);
        cab(x + 268, 46 * ps, 0.8);
        lit3(x + 362, 96 * ps, 4);
      }
      for (i = Math.floor(cx / CELL) - 1; i < (cx + W) / CELL + 1; i++) {
        if (!lit(i)) continue;
        x = i * CELL - cx;
        var y0 = lh(x) - POLE + 9;
        if (lit(i + 1)) {
          var x9 = x + CELL,
            y9 = lh(x9) - POLE + 9,
            mx = (x + x9) / 2,
            my = (y0 + y9) / 2 + 44,
            n9 = 11;
          c.strokeStyle = p.wire;
          c.lineWidth = 1.3;
          c.beginPath();
          c.moveTo(x, y0);
          c.quadraticCurveTo(mx, my, x9, y9);
          c.stroke();
          for (var b9 = 1; b9 < n9; b9++) {
            var u9 = b9 / n9,
              X9 = (1 - u9) * (1 - u9) * x + 2 * u9 * (1 - u9) * mx + u9 * u9 * x9,
              Y9 = (1 - u9) * (1 - u9) * y0 + 2 * u9 * (1 - u9) * my + u9 * u9 * y9,
              k9 = (b9 + i) & 3,
              w9 = 0.62 + 0.38 * Math.sin(t * 2.4 + b9 * 2.1 + i);
            Z.glow(c, X9, Y9 + 7, 17, ['#FFC46B', '#22D2F5', '#C56CF5', '#7396F8'][k9], 0.6 * w9);
            ST.put(c, 'bulb' + k9, X9, Y9 + 1, 17, Math.sin(t * 1.5 + b9) * 0.07);
          }
        }
        ST.put(c, 'lamp', x, lh(x) + 2, POLE / 2.62);
        Z.glow(c, x, lh(x) - POLE * 0.9, 34, p.amber, 0.55);
      }
      gifts.forEach(function (o) {
        if (o.got && t - o.got > 0.01) return;
        x = o.x - cx;
        if (x < -40 || x > W + 40) return;
        var y = o.y - cy,
          b = o.up ? Math.sin(t * 2 + o.x) * 0.05 : 0;
        if (o.up) {
          c.strokeStyle = p.wire;
          c.lineWidth = 1.2;
          c.beginPath();
          c.moveTo(x, y - 34);
          c.lineTo(x, y - 22);
          c.stroke();
          Z.glow(c, x, y - 10, 34, p.amber, 0.42);
          c.save();
          c.translate(x, y - 34);
          c.rotate(b);
          present(0, 40, 31 / ps, o.k);
          c.restore();
        } else present(x, y + 3, 28, o.k, tilt(x));
      });
      gates.forEach(function (o) {
        x = o.x - cx;
        if (x < -110 || x > W + 60) return;
        var y = lh(x) + 3,
          on = o.on ? ss(0, 0.35, t - o.on) : 0,
          k = W < 700 ? 36 : 42;
        if (on < 1) ST.put(c, 'flagoff', x, y, k, 0);
        if (on > 0) ST.put(c, 'flagon', x, y, k, 0, on);
        if (o.on && t - o.on < 0.9) Z.glow(c, x + 30, y - 2 * k, 64, '#43B5F7', 0.6 * (1 - (t - o.on) / 0.9));
      });
      /* the page has a line of text here: keep the air behind it clear */
      function quiet(a) {
        if (!(opt.safe && opt.safe(W))) return;
        c.save();
        c.globalAlpha = a;
        c.globalCompositeOperation = 'destination-out';
        c.translate(120 + (opt.safe(W)[2] || 0), 112);
        c.scale(1.55, 0.62);
        var vg = c.createRadialGradient(0, 0, 46, 0, 0, 170);
        vg.addColorStop(0, 'rgba(0,0,0,.97)');
        vg.addColorStop(0.55, 'rgba(0,0,0,.80)');
        vg.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = vg;
        c.fillRect(-170, -170, 340, 340);
        c.restore();
      }
      quiet(1);
      /* snow = the area under a price line */
      function area() {
        c.beginPath();
        c.moveTo(-6, H);
        for (x = -6; x <= W + 6; x += 6) c.lineTo(x, lh(x));
        c.lineTo(W + 6, H);
        c.closePath();
      }
      area();
      c.fillStyle = dark ? '#0d0a17' : '#f7f8fb';
      c.fill();
      var sheet = snowSheet(dark),
        dep = dark ? 270 : 320;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.imageSmoothingEnabled = false;
      var qw = Math.max(2, Math.round(2 * D)),
        X,
        ww = W * D;
      for (X = 0; X < ww; X += qw)
        c.drawImage(sheet, Math.min(63, Math.floor((X / ww) * 64)), 0, 1, 256, X, Math.round(lh((X + qw / 2) / D) * D), qw, Math.round(dep * D));
      c.restore();
      var tx9 = ST.img.snowtex;
      if (tx9 && tx9.width && !lite) {
        if (!SP.pat) SP.pat = c.createPattern(grain(tx9), 'repeat');
        var X0 = -((((cx * 1) % 512) + 512) % 512),
          Y0 = -((((cy * 1) % 256) + 256) % 256);
        c.save();
        area();
        c.clip();
        c.globalAlpha = dark ? 0.3 : 0.2;
        c.translate(X0, Y0);
        c.fillStyle = SP.pat;
        c.fillRect(-X0 - 2, -Y0, W + 4, H);
        c.restore();
      }
      c.save();
      area();
      c.clip();
      c.lineJoin = 'round';
      [64, 54, 45, 37, 30, 24, 18, 13, 9, 5].forEach(function (q, n) {
        c.lineWidth = q;
        c.strokeStyle = 'rgba(255,255,255,' + (dark ? 0.016 + n * 0.0055 : 0.03 + n * 0.008).toFixed(3) + ')';
        c.beginPath();
        for (x = -6; x <= W + 6; x += 8) c.lineTo(x, lh(x));
        c.stroke();
      });
      c.restore();
      c.save();
      area();
      c.clip();
      c.fillStyle = p.vol;
      for (i = Math.floor(cx / 11); i < (cx + W) / 11 + 1; i++) {
        x = i * 11 - cx;
        var vh = 6 + 44 * Math.pow(rnd(i * 2.3 + seed), 2.2) + 16 * Math.abs(sl(i * 11));
        c.fillRect(x, H - vh - (opt.foot || 0), 4.5, vh);
      }
      c.restore();
      if (!dark) {
        c.save();
        c.globalCompositeOperation = 'destination-out';
        c.fillStyle = Z.lin(c, 0, H * 0.72, 0, H, ['rgba(0,0,0,0)', 'rgba(0,0,0,1)']);
        c.fillRect(0, H * 0.72, W, H * 0.28);
        c.restore();
      } else {
        c.save();
        c.globalCompositeOperation = 'destination-out';
        c.fillStyle = Z.lin(c, 0, H * 0.66, 0, H, ['rgba(0,0,0,0)', 'rgba(0,0,0,.75)', 'rgba(0,0,0,1)']);
        c.fillRect(0, H * 0.66, W, H * 0.34);
        c.restore();
      }
      /* the line: ahead it is only snow, behind it is history */
      var px = S.x - cx;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeStyle = p.ahead;
      c.lineWidth = 1.6;
      c.beginPath();
      for (x = -6; x <= W + 6; x += 5) x === -6 ? c.moveTo(x, lh(x)) : c.lineTo(x, lh(x));
      c.stroke();
      if (mode !== 'wait' && trail.length > 1) {
        var sf = opt.safe && opt.safe(W),
          t0 = sf ? Math.min(sf[0] - 46, px - 60) : Math.min(0, px - 60),
          tg = c.createLinearGradient(t0, 0, px, 0);
        Z.RAMP.forEach(function (k) {
          tg.addColorStop(k[0], Z.hexA(k[1], sf ? ss(0, 110 / (px - t0), k[0]) : 1));
        });
        c.strokeStyle = tg;
        [
          [9, 0.13],
          [5, 0.22],
          [2.4, 1]
        ].forEach(function (k) {
          c.lineWidth = k[0];
          c.globalAlpha = k[1] * (mode === 'over' ? 1 - ss(0.3, 2, overT) * 0.4 : 1);
          c.beginPath();
          trail.forEach(function (q, i) {
            i ? c.lineTo(q[0] - cx, q[1] - cy) : c.moveTo(q[0] - cx, q[1] - cy);
          });
          if (mode !== 'over') c.lineTo(S.x - cx, S.y - cy);
          c.stroke();
        });
        c.globalAlpha = 1;
      }
      pots.forEach(function (o, k) {
        x = o.x - cx;
        if (x < -60 || x > W + 60) return;
        var y = lh(x);
        c.save();
        c.translate(x, y + 2);
        c.rotate(Math.atan(sl(o.x)) + (o.hit ? ss(0, 0.4, t - o.hit) * 1.25 : 0));
        ST.put(c, 'pot', 0, 2, W < 700 ? 36 : 42);
        c.restore();
        var ly = y - (W < 700 ? 58 : 66);
        c.globalAlpha = 0.92 * (1 - ss(W - (W < 700 ? 128 : 150), W - (W < 700 ? 98 : 116), x));
        c.fillStyle = p.card;
        c.strokeStyle = p.line;
        c.lineWidth = 1;
        Z.rr(c, x - 28, ly - 9, 56, 15, 4);
        c.fill();
        c.stroke();
        c.fillStyle = p.txt2;
        c.font = '600 8.5px ' + Z.MONO;
        c.textAlign = 'center';
        c.fillText('HONEYPOT', x, ly + 2);
        c.globalAlpha = 1;
      });
      P.forEach(function (o) {
        c.globalAlpha = 0.9 * (1 - o.l / o.m);
        c.fillStyle = o.c || p.spray;
        c.beginPath();
        c.arc(o.x - cx, o.y - cy, o.r, 0, 7);
        c.fill();
      });
      c.globalAlpha = 1;
      /* last price */
      if (mode !== 'wait') {
        var by = 1 - ss(W - (W < 700 ? 170 : 200), W - (W < 700 ? 118 : 140), S.x - cx);
        c.save();
        c.globalAlpha = by;
        var ty = (mode === 'over' ? h(S.x) : S.y) - cy,
          val = mode === 'auto' ? 18 + 34 * noise(S.x / 1500, 5) + (S.y - h(S.x)) * 0.02 : pct(),
          tx = W - (W < 700 ? 62 : 78),
          lab = '\u2212' + val.toFixed(1) + '%';
        c.strokeStyle = dark ? 'rgba(196,188,250,.34)' : 'rgba(92,104,150,.42)';
        c.lineWidth = 1;
        c.setLineDash([2, 5]);
        c.beginPath();
        c.moveTo(px + 1.25 * U, Math.round(ty) + 0.5);
        c.lineTo(tx - 2, Math.round(ty) + 0.5);
        c.stroke();
        c.setLineDash([]);
        c.fillStyle = p.card;
        c.strokeStyle = p.line;
        Z.rr(c, tx, ty - 11.5, 54, 23, 4);
        c.fill();
        c.stroke();
        c.fillStyle = p.txt2;
        c.font = '600 10.5px ' + Z.MONO;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(lab, tx + 27, ty + 0.8);
        c.textBaseline = 'alphabetic';
        c.restore();
      }
      /* skier */
      if (mode !== 'wait' && S.hole) stuck(cx);
      else if (mode !== 'wait') {
        if (!S.air) {
          c.save();
          c.globalAlpha = 0.3;
          c.fillStyle = dark ? '#05040a' : '#5a679c';
          c.beginPath();
          c.ellipse(px + 2, ty + 3, 1.02 * U, 5, Math.atan(sk(S.x)), 0, 7);
          c.fill();
          c.restore();
        }
        var m1 = com(),
          li = S.air ? 0 : lift(S.x);
        c.save();
        c.translate(m1[0] - cx, m1[1] - cy + li);
        c.rotate(S.a);
        c.translate(0, 1.1 * U + 1);
        if (!(S.pu >= 0 && YE.push(c, S.pu, U))) YE.side(c, S.fr / 3 - 1, U);
        c.restore();
      }
      c.fillStyle = p.flake;
      [0.45, 0.75].forEach(function (al, b) {
        c.globalAlpha = al;
        c.beginPath();
        FL.forEach(function (f) {
          if (f[3] > 0.95 == !!b) {
            var r = f[2] * 0.75;
            c.moveTo(f[0] + r, f[1]);
            c.arc(f[0], f[1], r, 0, 7);
          }
        });
        c.fill();
      });
      c.globalAlpha = 1;
    }
    api.state = function () {
      return { mode: mode, pct: pct(), exits: S.exits, flips: S.flips, gifts: S.gifts, why: S.why, best: best, x: S.x, air: S.air, hole: S.hole };
    };
    api.pots = function () {
      return pots.map(function (o) {
        return o.x;
      });
    };
    api.airtime = airtime;
    api.size = size;
    api.theme = theme;
    api.step = step;
    api.draw = draw;
    api.h = h;
    api.S = S;
    /* a slow machine gets fewer pixels, not fewer frames */
    api.lite = function () {
      if (!lite) {
        lite = true;
        size();
      }
    };
    api.wait = function () {
      mode = 'wait';
      trail = [];
      S.hold = false;
      sxT = 9;
      if (opt.on) opt.on('wait', api.state());
    };
    api.lineAt = function (x) {
      return h(S.x - api.sx + x) - cy;
    };
    api.enter = function (x, vy, a) {
      var cx = S.x - api.sx;
      mode = 'auto';
      S.x = cx + x;
      S.y = h(S.x);
      S.v = base;
      S.vy = 0;
      S.air = false;
      S.a = a == null ? Math.atan(sl(S.x)) : a;
      S.pose = 1;
      S.land = 1;
      S.rot = S.rv = 0;
      S.hole = 0;
      S.again = false;
      S.pu = -1;
      S.pw = 0;
      sxFrom = x;
      sxT = 0;
      api.sx = x;
      trail = [];
      gFrom = S.x + 60;
      gifts = gifts.filter(function (q) {
        return q.x < S.x - 40 || q.x > S.x + 60;
      });
      pots = pots.filter(function (q) {
        return Math.abs(q.x - S.x) > 90;
      });
      feed();
      puff(26, 1.15);
      if (opt.on) opt.on('auto', api.state());
    };
    api.mode = function () {
      return mode;
    };
    /* «Ski again» وسطِ معلق‌زدن هم حساب است: اول توی برف می‌نشیند، بعد از چاله می‌پرد بیرون */
    function again() {
      if (!S.again || S.hole < 0.35) return;
      mode = 'play';
      reset();
      feed();
      jump(1);
      puff(26, 1.4);
      if (opt.on) opt.on('start', api.state());
    }
    api.down = function () {
      if (mode === 'wait') return;
      if (mode === 'auto') {
        mode = 'play';
        reset();
        feed();
        if (opt.on) opt.on('start', api.state());
        jump(1);
        S.hold = true;
        S.ht = -0.2;
        return;
      }
      if (mode === 'over') {
        if (overT > 0.55) S.again = true;
        again();
        return;
      }
      S.hold = true;
      S.ht = 0;
      jump(1);
    };
    api.up = function () {
      S.hold = false;
    };
    api.auto = function () {
      mode = 'auto';
      reset();
      if (opt.on) opt.on('auto', api.state());
    };
    theme();
    size();
    S.x = opt.x0 || 1180;
    S.y = h(S.x);
    S.a = Math.atan(sl(S.x));
    feed();
    cam(0);
    for (var w = 0; w < 240; w++) step(1 / 60);
    return api;
  };
  root.ZxSlope.sheet = snowSheet;
  root.ZxSlope.grain = grain;
})(window);

/* تبریکِ آخرِ صفحه: زمینِ برفی، کاج‌ها، درختِ کریسمس با هدیه‌ها، آدم‌برفی‌ای که کلاه برمی‌دارد، و یتی که از پشتِ کاج سرک می‌کشد.
   صحنه یک بار کشیده و نگه داشته می‌شود؛ در هر قاب فقط چراغ‌ها، یتی، کلاه و برف نو می‌شوند. */
(function (root) {
  'use strict';
  var Z = root.ZxWinter,
    YE = root.ZxYeti,
    ST = root.ZxSet,
    ss = Z.ss,
    mix = Z.mix,
    clamp = Z.clamp,
    rnd = Z.rnd;
  root.ZxEnd = function (cv) {
    var c = cv.getContext('2d'),
      W = 1,
      H = 1,
      D = 1,
      dark = true,
      small = false,
      p = null,
      t = 0,
      v = 0,
      L = null,
      FL = [],
      P = [],
      bg = document.createElement('canvas'),
      yc = document.createElement('canvas'),
      LEN = 12.6,
      OUT = 0.62,
      DUCK = 11.5,
      ray = null;
    /* خطِ زمین: وسط گود، دو طرف بالاتر */
    function g(x) {
      return L.y - L.rise * Math.pow(Math.abs((2 * x) / W - 1), 1.7) + 3 * Math.sin(x / 210 + 0.6) + 1.3 * Math.sin(x / 71);
    }
    function layout() {
      var s = small ? 1 : clamp(W / 1440, 0.7, 1),
        X = function (u, k, n, h, dy) {
          return { x: W * u, k: k, n: n, h: h * s, dy: dy || 0 };
        };
      /* n: نامِ عکس، k: ارتفاعِ خودِ وسیله به واحد، h: ارتفاع روی صفحه */
      L = small
        ? {
            y: H - 116,
            rise: 15,
            pine: X(0.17, 1.98, 'pine', 292),
            tree: X(0.815, 2.7, 'xta', 296),
            man: X(0.565, 2.52, 'snowman', 124),
            far: [X(-0.02, 1.98, 'pine', 176, -4), X(0.445, 1.98, 'pine', 62, -12), X(1.0, 1.98, 'pine', 206, -4)],
            gifts: [
              [0.735, 34, 3, 0.03],
              [0.668, 42, 1, -0.02],
              [0.965, 42, 2, 0.02]
            ],
            loot: [0.335, 34, 4, 0.05]
          }
        : {
            y: H - 128,
            rise: 30,
            pine: X(0.235, 1.98, 'pine', 430),
            tree: X(0.785, 2.7, 'xta', 462),
            man: X(0.655, 2.52, 'snowman', 214),
            far: [
              X(0.142, 1.98, 'pine', 268, -12),
              X(0.022, 1.98, 'pine', 330, -8),
              X(0.088, 1.98, 'pine', 204, -2),
              X(0.349, 1.98, 'pine', 112, -9),
              X(0.59, 1.98, 'pine', 88, -14),
              X(0.878, 1.98, 'pine', 280, -12),
              X(0.992, 1.98, 'pine', 352, -8),
              X(0.936, 1.98, 'pine', 208, -2)
            ],
            gifts: [
              [0.707, 58, 3, -0.03],
              [0.735, 72, 1, 0.02],
              [0.834, 76, 0, -0.02],
              [0.866, 54, 2, 0.04]
            ],
            loot: [0.313, 52, 4, 0.06]
          };
      L.s = s;
    }
    function put(o, n, dx, dy, rot, al) {
      ST.put(c, n || o.n, o.x + (dx || 0), g(o.x) + 4 + o.dy + (dy || 0), o.h / o.k, rot || 0, al);
    }
    function shade(b, x, y, w, h) {
      b.save();
      b.translate(x, y);
      b.scale(1, h / w);
      var q = b.createRadialGradient(0, 0, 0, 0, 0, w),
        k = dark ? '10,7,34' : '84,98,156';
      q.addColorStop(0, 'rgba(' + k + ',' + (dark ? 0.44 : 0.17) + ')');
      q.addColorStop(1, 'rgba(' + k + ',0)');
      b.fillStyle = q;
      b.fillRect(-w, -w, 2 * w, 2 * w);
      b.restore();
    }
    /* برفی که پای هر چیز جمع شده */
    function drift(b, x, y, w, h, a) {
      b.save();
      b.translate(x, y);
      b.scale(1, h / w);
      var q = b.createRadialGradient(0, 0, 0, 0, 0, w),
        k = dark ? '206,208,255' : '255,255,255';
      q.addColorStop(0, 'rgba(' + k + ',' + a + ')');
      q.addColorStop(0.45, 'rgba(' + k + ',' + a * 0.82 + ')');
      q.addColorStop(1, 'rgba(' + k + ',0)');
      b.fillStyle = q;
      b.fillRect(-w, -w, 2 * w, 2 * w);
      b.restore();
    }
    function foot(b, o) {
      var y = g(o.x) + o.dy,
        q = o.h * (o.n === 'xta' ? 0.3 : 0.31);
      drift(b, o.x - q * 0.18, y + 7, q, o.h * 0.04 + 5, dark ? 0.62 : 1);
      drift(b, o.x + q * 0.34, y + 11, q * 0.72, o.h * 0.03 + 4, dark ? 0.42 : 0.95);
    }
    function gift(b, q) {
      var x = W * q[0],
        k = q[1] * L.s;
      shade(b, x, g(x) + 3, k * 0.8, k * 0.2);
      ST.put(b, 'gb' + q[2], x, g(x) + 5, k / 0.98, q[3]);
    }
    /* چیزهایی که تکان نمی‌خورند */
    function paint() {
      var b = bg.getContext('2d'),
        tm = dark ? 'night' : 'day',
        x,
        i,
        s = L.s;
      bg.width = cv.width;
      bg.height = cv.height;
      b.setTransform(D, 0, 0, D, 0, 0);
      /* شفقِ کم‌جان پشتِ کوه */
      var a = document.createElement('canvas'),
        aw = Math.round(W / 3),
        ah = Math.round((H * 0.7) / 3);
      a.width = aw;
      a.height = ah;
      ray = ray || Z.auroraStrip();
      Z.drawAurora(a.getContext('2d'), aw, ah, small ? 9 : 21, ray, dark ? 0.62 : 0.34);
      b.drawImage(a, 0, 0, W, H * 0.7);
      var wf = (small ? 0.8 : 1.02) * 1330 * (small ? 0.62 : Math.min(s, 1.04)),
        wh = (small ? 0.72 : 1.02) * 1500 * (small ? 1 : s);
      b.globalAlpha = dark ? 0.6 : 0.8;
      ST.strip(b, 'far_' + tm, small ? 330 : 620, W, L.y - wf * 0.236 + 18, wf, D);
      b.globalAlpha = 1;
      ST.strip(b, 'hill_' + tm, small ? 90 : 760, W, L.y - wh * 0.15 + 36, wh, D);
      /* بالای کوه‌ها جای نوشته است: آرام محو می‌شوند */
      b.save();
      b.globalCompositeOperation = 'destination-out';
      b.fillStyle = Z.lin(b, 0, H * (small ? 0.3 : 0.28), 0, H * (small ? 0.62 : 0.6), ['rgba(0,0,0,' + (dark ? 0.3 : 0.24) + ')', 'rgba(0,0,0,0)']);
      b.fillRect(0, 0, W, H * 0.62);
      b.fillStyle = Z.lin(b, 0, 0, 0, H * 0.26, ['rgba(0,0,0,1)', 'rgba(0,0,0,.5)', 'rgba(0,0,0,0)']);
      b.fillRect(0, 0, W, H * 0.26);
      b.restore();
      function area() {
        b.beginPath();
        b.moveTo(-6, H);
        for (x = -6; x <= W + 6; x += 6) b.lineTo(x, g(x));
        b.lineTo(W + 6, H);
        b.closePath();
      }
      area();
      b.fillStyle = dark ? '#0d0a17' : '#f7f8fb';
      b.fill();
      var sh = root.ZxSlope.sheet(dark),
        dep = dark ? 230 : 300,
        q = Math.max(2, Math.round(2 * D)),
        ww = W * D;
      b.save();
      b.setTransform(1, 0, 0, 1, 0, 0);
      b.imageSmoothingEnabled = false;
      for (x = 0; x < ww; x += q)
        b.drawImage(sh, Math.min(63, Math.floor((x / ww) * 64)), 0, 1, 256, x, Math.round(g((x + q / 2) / D) * D), q, Math.round(dep * D));
      b.restore();
      b.save();
      area();
      b.clip();
      if (ST.img.snowtex) {
        b.globalAlpha = dark ? 0.3 : 0.2;
        b.fillStyle = b.createPattern(root.ZxSlope.grain(ST.img.snowtex), 'repeat');
        b.fillRect(0, 0, W, H);
        b.globalAlpha = 1;
      }
      b.lineJoin = 'round';
      [54, 45, 37, 30, 24, 18, 13, 9, 5].forEach(function (w, n) {
        b.lineWidth = w;
        b.strokeStyle = 'rgba(255,255,255,' + (dark ? 0.018 + n * 0.006 : 0.03 + n * 0.008).toFixed(3) + ')';
        b.beginPath();
        for (x = -6; x <= W + 6; x += 8) b.lineTo(x, g(x));
        b.stroke();
      });
      b.restore();
      /* لبه‌ی نرمِ برف */
      b.lineCap = 'round';
      [
        [9, 0.16],
        [4, 0.34],
        [1.6, 0.55]
      ].forEach(function (k) {
        b.lineWidth = k[0];
        b.strokeStyle = dark ? 'rgba(224,226,255,' + k[1] + ')' : 'rgba(255,255,255,' + Math.min(1, k[1] * 1.8) + ')';
        b.beginPath();
        for (x = -6; x <= W + 6; x += 5) x === -6 ? b.moveTo(x, g(x)) : b.lineTo(x, g(x));
        b.stroke();
      });
      b.save();
      b.globalCompositeOperation = 'destination-out';
      b.fillStyle = Z.lin(b, 0, H - 108, 0, H - 4, ['rgba(0,0,0,0)', 'rgba(0,0,0,.72)', 'rgba(0,0,0,1)']);
      b.fillRect(0, H - 108, W, 108);
      b.restore();
      /* ردِ پا از پای درختِ کریسمس تا کاجی که پشتش قایم شده */
      if (!small)
        for (i = 0; i < 17; i++) {
          x = mix(L.pine.x + 118 * s, L.man.x - 84 * s, i / 16);
          var fy = g(x) + 30 * s + Math.sin(i * 0.55) * 7 + (i & 1 ? 7 : 0);
          b.save();
          b.translate(x, fy);
          b.rotate(-0.12);
          b.fillStyle = dark ? 'rgba(22,14,66,.42)' : 'rgba(96,110,170,.34)';
          b.beginPath();
          b.ellipse(0, 0, 7.6 * s, 3.3 * s, 0, 0, 7);
          b.fill();
          b.fillStyle = dark ? 'rgba(255,255,255,.20)' : 'rgba(255,255,255,.9)';
          b.beginPath();
          b.ellipse(-0.6, 2.7 * s, 7 * s, 1.5 * s, 0, 0, 7);
          b.fill();
          b.restore();
        }
      var keep = c;
      c = b;
      L.far.forEach(function (o) {
        put(o);
        foot(b, o);
      });
      shade(b, L.tree.x, g(L.tree.x) + 14, L.tree.h * 0.36, L.tree.h * 0.05);
      put(L.tree);
      shade(b, L.man.x + 4, g(L.man.x) + 7, L.man.h * 0.46, L.man.h * 0.085);
      put(L.man);
      shade(b, L.pine.x, g(L.pine.x) + 14, L.pine.h * 0.34, L.pine.h * 0.048);
      c = keep;
    }
    function rise(a, b, x) {
      x = clamp((x - a) / (b - a), 0, 1) - 1;
      return x * x * (2.3 * x + 1.3) + 1;
    }
    var LOOK = [0, 24, 36, 0, -24, 0, 24, 0];
    function glance(q) {
      var k = Math.floor(q / 1.25),
        a = LOOK[k % LOOK.length],
        b = k ? LOOK[(k - 1) % LOOK.length] : 0;
      return mix(b, a, ss(0, 0.24, q - k * 1.25));
    }
    /* یتی: یک پا پشتِ کاج، سرش بیرون */
    function yeti(q) {
      var o = L.pine,
        h = o.h,
        U = h * 0.25,
        k = rise(OUT, OUT + 0.55, q) * (1 - ss(DUCK, DUCK + 0.3, q)),
        y = g(o.x) + 4,
        a = k * 0.6 + 0.012 * Math.sin(t * 1.7) * k,
        z = 2.7 * U,
        n;
      if (k > 0.02) {
        n = Math.round(z * D);
        if (yc.width !== n) {
          yc.width = yc.height = n;
        }
        var b = yc.getContext('2d');
        b.setTransform(1, 0, 0, 1, 0, 0);
        b.clearRect(0, 0, n, n);
        b.setTransform(D, 0, 0, D, 0, 0);
        b.save();
        b.translate(z * 0.36 + k * 0.04 * h, z * 0.97);
        b.rotate(a);
        b.translate(0, -0.91 * U);
        YE.front(b, glance(Math.max(0, q - OUT - 0.5)), U);
        b.restore();
        /* سایه‌ی کاج روی خزش */
        b.globalCompositeOperation = 'source-atop';
        var gr = b.createLinearGradient(z * 0.36 + h * 0.14, 0, z * 0.36 + h * 0.25, 0);
        gr.addColorStop(0, 'rgba(12,8,44,.72)');
        gr.addColorStop(1, 'rgba(12,8,44,0)');
        b.fillStyle = gr;
        b.fillRect(0, 0, z, z);
        b.globalCompositeOperation = 'source-over';
        c.drawImage(yc, o.x - z * 0.36, y - z * 0.97, z, z);
      }
      var w = q - OUT,
        sw = w > 0 ? 0.012 * Math.sin(w * 24) * Math.exp(-w * 4) : 0;
      w = q - DUCK;
      if (w > 0) sw += 0.01 * Math.sin(w * 24) * Math.exp(-w * 4);
      put(o, null, 0, 0, sw);
      /* دستش تنه را گرفته */
      var f = ss(OUT + 0.34, OUT + 0.5, q) * (1 - ss(DUCK - 0.1, DUCK + 0.1, q));
      if (f > 0.01) {
        c.save();
        c.translate(o.x + h * 0.2, y - h * 0.225);
        c.rotate(1.22);
        c.scale(f, f);
        YE.paw(c, 1, h * 0.16);
        c.restore();
      }
    }
    function dust() {
      var o = L.pine,
        n = small ? 16 : 30;
      for (var i = 0; i < n; i++) {
        var u = Math.random();
        P.push({
          x: o.x + o.h * (0.02 + 0.25 * (1 - u)) * (Math.random() < 0.8 ? 1 : -1),
          y: g(o.x) - o.h * (0.08 + 0.82 * u),
          vx: (Math.random() - 0.35) * 26,
          vy: 8 + 30 * Math.random(),
          l: 0,
          m: 0.9 + 0.9 * Math.random(),
          r: 0.8 + 1.7 * Math.random()
        });
      }
    }
    function draw() {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, cv.width, cv.height);
      c.drawImage(bg, 0, 0);
      c.setTransform(D, 0, 0, D, 0, 0);
      var o = L.tree,
        y = g(o.x) + 4,
        m = L.man,
        q = v % LEN,
        w = 0.5 + 0.5 * Math.sin(t * 2.1),
        e;
      put(o, 'xtb', 0, 0, 0, w);
      foot(c, o);
      c.save();
      if (dark) c.globalCompositeOperation = 'lighter';
      var gw = c.createRadialGradient(o.x, y - o.h * 0.42, o.h * 0.06, o.x, y - o.h * 0.42, o.h * 0.62);
      var ga = dark ? 0.19 + 0.03 * Math.sin(t * 1.3) : 0.14;
      [
        [0, 1],
        [0.3, 0.52],
        [0.58, 0.2],
        [0.82, 0.05],
        [1, 0]
      ].forEach(function (k) {
        gw.addColorStop(k[0], 'rgba(255,186,104,' + (ga * k[1]).toFixed(4) + ')');
      });
      c.fillStyle = gw;
      c.fillRect(o.x - o.h * 0.65, y - o.h * 1.1, o.h * 1.3, o.h * 1.36);
      Z.glow(c, o.x, y - o.h * 0.935, o.h * 0.17, p.amber, 0.62 + 0.16 * Math.sin(t * 3));
      c.restore();
      L.gifts.forEach(function (k) {
        gift(c, k);
      });
      /* آدم‌برفی کلاه از سر برمی‌دارد */
      e = (v - 2.6) % 7.4;
      w = v < 2.6 ? 0 : ss(0, 0.26, e) * (1 - ss(1.25, 1.6, e));
      var k = m.h / m.k,
        hx = m.x + 0.045 * k,
        hy = g(m.x) + 4 - 2.09 * k;
      c.save();
      c.translate(hx + w * 0.1 * k, hy - w * 0.4 * k);
      c.rotate(w * 0.34);
      ST.put(c, 'snowhat', -0.045 * k, 2.09 * k, k);
      c.restore();
      yeti(q);
      foot(c, L.pine);
      gift(c, L.loot);
      c.fillStyle = dark ? '#fff' : '#a9b5dd';
      P.forEach(function (o) {
        c.globalAlpha = 0.9 * (1 - o.l / o.m);
        c.beginPath();
        c.arc(o.x, o.y, o.r, 0, 7);
        c.fill();
      });
      [0.42, 0.72].forEach(function (al, b) {
        c.globalAlpha = al;
        c.beginPath();
        FL.forEach(function (f) {
          if (f[3] > 0.95 == !!b) {
            c.moveTo(f[0] + f[2], f[1]);
            c.arc(f[0], f[1], f[2], 0, 7);
          }
        });
        c.fill();
      });
      c.globalAlpha = 1;
    }
    var api = {
      size: function () {
        var r = cv.getBoundingClientRect();
        W = Math.max(1, r.width);
        H = Math.max(1, r.height);
        small = W <= 760;
        D = Math.min(small ? 2 : 1.75, root.devicePixelRatio || 1);
        cv.width = Math.round(W * D);
        cv.height = Math.round(H * D);
        FL = [];
        for (var i = 0, n = small ? 22 : 46; i < n; i++) FL.push([rnd(i + 61) * W, rnd(i + 7) * H, 0.6 + rnd(i + 19) * 1.3, 0.5 + rnd(i + 37) * 0.9]);
        api.theme();
      },
      theme: function () {
        dark = Z.isDark();
        p = Z.PAL[dark ? 'dark' : 'light'];
        layout();
        paint();
        draw();
      },
      /* بدونِ حرکت: یتی سرش بیرون است و چراغ‌ها روشن */
      still: function () {
        v = OUT + 1;
        t = 0.75;
        draw();
      },
      step: function (dt) {
        var a = v % LEN;
        t += dt;
        v += dt;
        var b = v % LEN;
        if (a < OUT && b >= OUT) dust();
        if (a < DUCK && b >= DUCK) dust();
        FL.forEach(function (f) {
          f[0] += (Math.sin(t * 0.8 + f[2] * 9) * 8 - 6 * f[3]) * dt;
          f[1] += (15 + 22 * f[3]) * dt;
          if (f[1] > H - 20) {
            f[1] = -4;
            f[0] = Math.random() * W;
          }
          if (f[0] < -5) f[0] = W + 4;
        });
        for (var i = P.length; i--;) {
          var o = P[i];
          o.l += dt;
          if (o.l > o.m) {
            P.splice(i, 1);
            continue;
          }
          o.vy += 46 * dt;
          o.x += o.vx * dt;
          o.y += o.vy * dt;
        }
      },
      draw: draw,
      /* کسی به کاج دست بزند، قایم می‌شود و دوباره سرک می‌کشد */
      poke: function (x, y) {
        var q = v % LEN;
        if (
          q > OUT + 0.9 &&
          q < DUCK &&
          Math.abs(x - L.pine.x - L.pine.h * 0.12) < L.pine.h * 0.3 &&
          y > g(L.pine.x) - L.pine.h &&
          y < g(L.pine.x) + 20
        ) {
          v += DUCK - q;
          dust();
          return true;
        }
        return false;
      },
      peek: function () {
        var q = v % LEN;
        return q > OUT + 0.5 && q < DUCK;
      },
      t: function () {
        return v;
      }
    };
    return api;
  };
})(window);

/* لایه‌ی صفحه‌ی معرفی: شفق و برف، چهار گویِ آویزان، سورتمه، یتیِ پشتِ کارتِ «EXIT VERIFIED»، سراشیبیِ زیرِ هیرو و تبریکِ آخرِ صفحه.
   هیچ متنِ اصلی یا لینکِ صفحه عوض نمی‌شود؛ kill() همه‌چیز را برمی‌دارد و صفحه همان صفحه‌ی همیشگی می‌شود. */
(function (root) {
  'use strict';
  var Z = root.ZxWinter,
    YE = root.ZxYeti,
    d = document,
    ss = Z.ss,
    mix = Z.mix,
    clamp = Z.clamp;
  var CSS = `
.zw-sky,.zw-air{position:absolute;left:0;top:0;width:100%;z-index:-1;pointer-events:none}
.zw-sky{opacity:0;transition:opacity 1.6s ease}.zw-sky.on{opacity:1}
.zw{position:relative;height:150px;margin:0;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.zw canvas{position:absolute;left:0;bottom:0;width:100%;height:520px;z-index:-1;pointer-events:none;display:block;opacity:0;transition:opacity 1.1s ease}
.zw.on canvas{opacity:1}
.zw-hit{position:absolute;left:0;right:0;bottom:0;height:310px;z-index:1;width:100%;padding:0;border:0;background:none;cursor:pointer;touch-action:pan-y;-webkit-tap-highlight-color:transparent;outline-offset:-6px}
.zw-txt{position:absolute;z-index:2;left:0;right:0;bottom:20px;width:min(1400px,calc(100% - 80px));margin:auto;display:flex;align-items:flex-end;justify-content:space-between;gap:24px;pointer-events:none;opacity:0;transition:opacity .8s ease}
.zw.on .zw-txt{opacity:1}
.zw:not(.on) .zw-hit,.zw:not(.on) .zw-txt{visibility:hidden}
.zw-t{margin:0;font-size:clamp(22px,2.3vw,34px);line-height:1.05;font-weight:720;letter-spacing:-.045em;word-spacing:.05em;color:var(--tx)}
.zw-t em{font-family:'Playfair Display',Georgia,serif;font-style:italic;font-weight:500;letter-spacing:-.03em;word-spacing:0;background:var(--head-bg);-webkit-background-clip:text;background-clip:text;color:transparent;padding-right:.08em}
.zw-m{margin:0;color:var(--tx3);font:500 10px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.13em;text-align:right;white-space:nowrap}
.zw-m b{color:var(--tx);font-weight:600}
.zw-go{display:none;pointer-events:auto;align-items:center;gap:10px}
.zw[data-m=over] .zw-go{display:flex}.zw[data-m=over] .zw-m{display:none}
.zw-go .button{padding:13px 18px}
.zw-peek{position:absolute;left:50%;bottom:calc(100% - 17px);width:250px;height:212px;transform:translateX(-50%);pointer-events:none}
.zw-leap{position:absolute;left:0;width:100%;z-index:6;pointer-events:none}
.zw-end{position:relative;height:660px;overflow:hidden;user-select:none;-webkit-user-select:none}
.zw-end canvas{position:absolute;left:0;top:0;width:100%;height:100%;display:block;opacity:0;transition:opacity 1.1s ease}
.zw-end.on canvas{opacity:1}
.zw-end-t{position:relative;z-index:1;padding:64px 18px 0;text-align:center;pointer-events:none}
.zw-end-t h2{margin:20px 0 0;font-size:clamp(38px,4vw,64px);line-height:1.04;letter-spacing:-.06em;word-spacing:.08em}
.zw-end-t h2 em{letter-spacing:-.035em;word-spacing:0;background:var(--head-bg);-webkit-background-clip:text;background-clip:text;color:transparent;padding:0 .08em}
.zw-end.bare{height:auto;padding-bottom:84px}.zw-end.bare canvas{display:none}
@media(max-width:760px){.zw{height:268px}.zw canvas{height:356px}.zw-hit{height:270px}.zw-txt{width:calc(100% - 36px);bottom:16px;flex-direction:column;align-items:flex-start;gap:9px}.zw-m{text-align:left}.zw-peek{width:142px;height:136px;bottom:calc(100% - 14px)}.zw-end{height:590px}.zw-end-t{padding-top:44px}.zw-end-t h2{font-size:min(38px,9.1vw)}}
`;
  /* سلام با تاریخ عوض می‌شود (UTC): تا ۲۶ دسامبر، ۲۷ تا ۳۰، و از ۳۱ به بعد */
  function greeting() {
    var n = new Date(),
      m = n.getUTCMonth(),
      x = n.getUTCDate();
    return m === 11 && x <= 26 ? 'Merry Christmas.' : m === 11 && x < 31 ? 'Happy holidays.' : 'Happy New Year.';
  }

  /* o.art: فایل‌های مشترک؛ o.night / o.day: پس‌زمینه‌ی هر تم؛ o.run: هُل‌دادن با باتوم و پاهای از برف بیرون‌مانده، با اولین اسکی خوانده می‌شود؛ o.end: تبریکِ آخرِ صفحه، فقط نزدیکِ آن */
  root.ZxXmas = root.ZxXmas || {};
  root.ZxXmas.landing = function (o) {
    var hero = d.querySelector('.hero'),
      s = d.getElementById('zxXmas');
    if (!hero || !s || root.ZxXmas.on) return null;
    var mq = root.matchMedia
        ? function (q) {
            return matchMedia(q).matches;
          }
        : function () {
            return false;
          },
      reduce = mq('(prefers-reduced-motion:reduce)'),
      coarse = mq('(pointer:coarse)');
    var W = 0,
      small = false,
      dark = true,
      DPR = 1,
      dead = false,
      ready = false,
      off = [];
    function listen(t, k, f, op) {
      t.addEventListener(k, f, op);
      off.push(function () {
        t.removeEventListener(k, f, op);
      });
    }
    function canvas(cls, parent, before) {
      var c = d.createElement('canvas');
      c.className = cls;
      c.setAttribute('aria-hidden', 'true');
      before ? parent.prepend(c) : parent.append(c);
      return c;
    }
    var st = d.createElement('style');
    st.textContent = CSS;
    d.head.append(st);

    /* ---- شفق: بومِ کوچک که بزرگ کشیده می‌شود ---- */
    var air = canvas('zw-air', d.body, true),
      ac = air.getContext('2d'),
      sky = canvas('zw-sky', d.body, true),
      sc = sky.getContext('2d'),
      ray = Z.auroraStrip(),
      sw = 0,
      sh = 0,
      sT = 0;
    function skyDraw() {
      Z.drawAurora(sc, sw, sh, sT, ray, dark ? (small ? 0.74 : 1) : 0.56);
    }

    /* ---- هوا: برف، سورتمه‌ی خالی و چهار گوی؛ فقط جایی که عوض شده پاک می‌شود ---- */
    var AH = 0,
      flakes = [],
      orn = root.ZxOrn(),
      box = null,
      dirty = [],
      sleighT = -7,
      barH = 72;
    function airSize() {
      AH = Math.min(small ? 760 : 940, Math.max(innerHeight, 600));
      air.style.height = AH + 'px';
      var q = Math.min(2, DPR);
      air.width = Math.round(W * q);
      air.height = Math.round(AH * q);
      ac.setTransform(q, 0, 0, q, 0, 0);
      dirty = [];
      flakes = [];
      for (var i = 0, n = small ? 24 : 54; i < n; i++)
        flakes.push([Z.rnd(i + 3) * W, Z.rnd(i + 41) * AH, 0.7 + 1.9 * Math.pow(Z.rnd(i + 17), 2), 0.5 + Z.rnd(i + 29), Z.rnd(i + 5) * 6]);
      var hd = d.querySelector('.landing-header');
      barH = hd ? hd.getBoundingClientRect().height : 72;
      var L;
      if (small) {
        var x = W - 74;
        L = [
          { k: 'zx', x: x, l: 74, r: 25, d: 0.15 },
          { k: 'base', x: x - 52, l: 40, r: 13.5, d: 0.45 },
          { k: 'sol', x: x + 45, l: 44, r: 14.5, d: 0.7 },
          { k: 'rh', x: x - 92, l: 56, r: 12.5, d: 0.95 }
        ];
      } else {
        var hv = d.querySelector('.hero-visual'),
          r = hv ? hv.getBoundingClientRect() : { left: W * 0.5 },
          k = clamp(W / 1440, 0.72, 1.12),
          X = Math.max(r.left + 18 * k, W * 0.47) + 40 * k;
        L = [
          { k: 'zx', x: X + 92 * k, l: 128 * k, r: 47 * k, d: 0.15 },
          { k: 'base', x: X, l: 62 * k, r: 26 * k, d: 0.45 },
          { k: 'sol', x: X + 190 * k, l: 70 * k, r: 28.5 * k, d: 0.75 },
          { k: 'rh', x: X + 252 * k, l: 140 * k, r: 24 * k, d: 1.05 }
        ];
      }
      L.forEach(function (q) {
        q.y0 = barH;
      });
      orn.set(L);
      var a = 1e9,
        b = 0,
        e = 0;
      L.forEach(function (q) {
        a = Math.min(a, q.x - q.r - q.l * 0.5);
        b = Math.max(b, q.x + q.r + q.l * 0.5);
        e = Math.max(e, q.l + q.r);
      });
      box = [Math.floor(a - 14), barH - 3, Math.ceil(b + 16), Math.ceil(barH + e * 1.3 + 30)];
    }
    function sleighDraw() {
      var P = small ? 9 : 13,
        T = sleighT;
      if (T > P + 16) sleighT = 0;
      if (!(T > 0 && T < P)) return;
      var u = T / P,
        k = small ? 0.5 : 0.8,
        L0 = W + 320 * k,
        ax = -240 * k,
        i,
        q,
        z,
        v;
      function path(v) {
        return [
          ax + L0 * v,
          (small ? mix(134, 94, Math.pow(clamp(v, 0, 1), 0.8)) : mix(212, 112, Math.pow(clamp(v, 0, 1), 0.8))) + Math.sin(v * 9) * (small ? 3 : 7)
        ];
      }
      var A = path(u),
        B = path(u + 0.02),
        x = A[0],
        y = A[1];
      ac.save();
      var g = ac.createLinearGradient(x - 280 * k, 0, x - 24 * k, 0);
      g.addColorStop(0, 'rgba(34,239,246,0)');
      g.addColorStop(0.5, 'rgba(115,150,248,.32)');
      g.addColorStop(1, 'rgba(197,108,245,.75)');
      ac.globalAlpha = ss(0, 0.04, u) * (1 - ss(0.96, 1, u));
      ac.strokeStyle = g;
      ac.lineWidth = 1.8;
      ac.lineCap = 'round';
      ac.beginPath();
      for (i = 0; i <= 18; i++) {
        q = path(u - ((26 + (i / 18) * 250) * k) / L0);
        i ? ac.lineTo(q[0], q[1] + 11 * k) : ac.moveTo(q[0], q[1] + 11 * k);
      }
      ac.stroke();
      for (i = 0; i < 16; i++) {
        v = (T * 0.55 + i / 16) % 1;
        z = path(u - ((30 + 215 * v) * k) / L0);
        Z.glow(
          ac,
          z[0],
          z[1] + (11 + Math.sin(i * 7 + T) * 7 * v + 16 * v * v) * k,
          (6 - 3 * v) * k + 2,
          ['#FFC46B', '#ffffff', '#C56CF5'][i % 3],
          0.9 * (1 - v)
        );
      }
      ac.translate(x, y);
      ac.rotate(Math.atan2(B[1] - A[1], B[0] - A[0]));
      ac.scale(k, k);
      Z.sleigh(ac, T, dark ? '#dcd8ff' : '#40358c');
      ac.restore();
      dirty.push([x - 300 * k, y - 90 * k, 540 * k, 190 * k]);
    }
    function airDraw(dt, live) {
      var i, f;
      dirty.forEach(function (r) {
        ac.clearRect(r[0], r[1], r[2], r[3]);
      });
      dirty = [];
      ac.clearRect(box[0], 0, box[2] - box[0], box[3]);
      if (live) {
        for (i = 0; i < flakes.length; i++) {
          f = flakes[i];
          f[4] += dt;
          f[0] += (Math.sin(f[4] * 0.8) * 9 - 7 * f[3]) * dt;
          f[1] += (16 + 24 * f[3]) * dt;
          if (f[1] > AH + 4) {
            f[1] = -4;
            f[0] = Z.rnd(f[4] * 97) * W;
          }
          if (f[0] < -5) f[0] = W + 4;
        }
        sleighT += dt;
        sleighDraw();
        orn.step(dt);
      }
      ac.save();
      ac.beginPath();
      ac.rect(box[0], barH, box[2] - box[0], box[3] - barH);
      ac.clip();
      orn.draw(ac, dark);
      ac.restore();
      for (i = 0; i < flakes.length; i++) {
        f = flakes[i];
        ac.globalAlpha = 0.34 + 0.42 * (f[3] - 0.5);
        ac.fillStyle = dark ? '#fff' : '#a9b5dd';
        ac.beginPath();
        ac.arc(f[0], f[1], f[2], 0, 7);
        ac.fill();
        dirty.push([f[0] - 4, f[1] - 4, 8, 8]);
      }
      ac.globalAlpha = 1;
    }

    /* ---- سراشیبی: خطِ نمودار ---- */
    s.dataset.m = 'wait';
    s.innerHTML =
      '<canvas aria-hidden="true"></canvas><button type="button" class="zw-hit" aria-label="Ski the chart: press to jump, hold to flip"></button><div class="zw-txt"><p class="zw-t"></p><p class="zw-m"></p><div class="zw-go"><a class="button button-primary" href="/app">Check an exit <span>↗</span></a><button type="button" class="button button-ghost zw-again">Ski again</button></div></div>';
    var cv = s.querySelector('canvas'),
      hit = s.querySelector('.zw-hit'),
      T = s.querySelector('.zw-t'),
      M = s.querySelector('.zw-m'),
      scrollHint = d.querySelector('.hero-scroll');
    function idleText() {
      T.innerHTML = greeting() + ' <em>Ski the dip.</em>';
      M.innerHTML = (coarse ? 'TAP' : 'CLICK') + ' TO JUMP &nbsp;·&nbsp; HOLD TO FLIP';
    }
    function say(e, q) {
      s.dataset.m = q.mode;
      if (e === 'wait') idleText();
      else if (e === 'over')
        T.innerHTML =
          q.why === 'honeypot'
            ? 'Stuck in a honeypot at \u2212' + q.pct.toFixed(1) + '%. <em>Check the exit first.</em>'
            : 'Wipeout at \u2212' + q.pct.toFixed(1) + '%. <em>Still beats holding.</em>';
      else if (q.mode === 'play') {
        if (e === 'start') T.innerHTML = '<em>Find the exit.</em>';
        M.innerHTML =
          'EXITS <b>' + q.exits + '</b> &nbsp;·&nbsp; GIFTS <b>' + q.gifts + '</b>' + (q.flips ? ' &nbsp;·&nbsp; FLIPS <b>' + q.flips + '</b>' : '');
      }
    }
    idleText();
    /* safe: خطِ نمودار از زیرِ متنِ کوچکِ هیرو پایین‌تر می‌ماند */
    var G = root.ZxSlope(cv, {
      line: innerWidth < 700 ? 0.45 : 0.5,
      safe: function (w) {
        var l = Math.max(40, (w - 1400) / 2);
        return w > 900 ? [l + 272, 218, l - 40] : null;
      },
      on: say
    });
    G.wait();

    /* ---- یتی پشتِ کارت ---- */
    var card = d.querySelector('.readout-top'),
      pk = card && canvas('zw-peek', card),
      pc = pk && pk.getContext('2d'),
      pw = 0,
      ph = 0,
      pT = 0,
      pU = 0,
      where = 'card',
      BODY = 122,
      HAND = 74,
      lip = 17;
    function peekSize() {
      if (!pk) return;
      var r = card.getBoundingClientRect();
      pk.style.width = 2 * Math.floor(Math.min(small ? 71 : 150, W - r.left - r.width / 2 - 1)) + 'px';
      pw = pk.clientWidth;
      ph = pk.clientHeight;
      lip = small ? 14 : 17;
      BODY = small ? 80 : 122;
      HAND = small ? 54 : 74;
      var q = Math.min(3, DPR);
      pk.width = pw * q;
      pk.height = ph * q;
      pc.setTransform(q, 0, 0, q, 0, 0);
    }
    function lipSnow(c, x0, x1, y) {
      c.fillStyle = dark ? '#e9e6ff' : '#ffffff';
      if (!dark) {
        c.shadowColor = 'rgba(80,90,150,.35)';
        c.shadowBlur = 3;
        c.shadowOffsetY = 1;
      }
      c.beginPath();
      c.moveTo(x0, y + 2.5);
      c.bezierCurveTo(x0 - 1, y - 3.4, x0 + 8, y - 4.6, x0 + 18, y - 4.2);
      c.bezierCurveTo(mix(x0, x1, 0.35), y - 6.4, mix(x0, x1, 0.6), y - 3.2, x1 - 20, y - 5);
      c.bezierCurveTo(x1 - 8, y - 5.4, x1 + 1, y - 3.8, x1, y + 2.5);
      c.bezierCurveTo(x1 - 3, y + 5.4, x1 - 7, y + 3.2, x1 - 11, y + 2.6);
      c.bezierCurveTo(x1 - 15, y + 7.6, x1 - 20, y + 6.6, x1 - 22, y + 2.4);
      c.lineTo(x0 + 34, y + 2.2);
      c.bezierCurveTo(x0 + 30, y + 6.6, x0 + 25, y + 6, x0 + 22, y + 2.4);
      c.bezierCurveTo(x0 + 14, y + 2.4, x0 + 8, y + 4.6, x0, y + 2.5);
      c.closePath();
      c.fill();
      c.shadowColor = 'transparent';
      c.shadowBlur = 0;
      c.shadowOffsetY = 0;
    }
    /* u: چقدر بالا آمده؛ pl و pr: دو دست روی لبه؛ wave: دستِ راست بالا می‌رود */
    function peekDraw(u, yaw, nod, wave, pl, pr) {
      if (!pc) return;
      pU = u;
      pc.clearRect(0, 0, pw, ph);
      var cw = card.offsetWidth,
        y = ph - lip,
        x = pw / 2;
      pc.save();
      pc.beginPath();
      pc.rect(0, 0, pw, y);
      pc.clip();
      if (u > 0.01) {
        pc.save();
        pc.translate(x - (small ? 0.12 : 0.05) * BODY * wave, y + (1 - u) * 1.24 * BODY);
        pc.rotate(nod - 0.07 * wave);
        YE.front(pc, yaw, BODY);
        pc.restore();
      }
      if (wave > 0.02) {
        pc.save();
        pc.translate(x + (small ? 0.36 : 0.37) * BODY, y + (1 - wave) * 1.15 * BODY);
        pc.rotate(small ? (Math.sin(pT * 7.2) * 0.1 + 0.24) * wave : (Math.sin(pT * 7.2) * 0.14 + 0.46 * Math.min(1, pw / 300)) * wave);
        YE.arm(pc, BODY * 0.78);
        pc.restore();
      }
      pc.restore();
      lipSnow(pc, x - cw / 2 - 2, x + cw / 2 + 2, y);
      function hand(f, k) {
        if (k < 0.01) return;
        pc.save();
        pc.translate(x + f * (cw / 2 - (small ? 4 : 5)), y - 1);
        pc.scale(k, k);
        YE.paw(pc, f, HAND);
        pc.restore();
      }
      hand(-1, pl);
      hand(1, pr * (1 - ss(0, 0.3, wave)));
    }
    function rise(a, b, t) {
      var x = clamp((t - a) / (b - a), 0, 1) - 1;
      return x * x * (2.3 * x + 1.3) + 1;
    }
    function pop(a, t) {
      return t < a ? 0 : t < a + 0.16 ? 1.2 * ss(a, a + 0.16, t) : mix(1.2, 1, ss(a + 0.16, a + 0.32, t));
    }
    /* نگاه: زود می‌چرخد و روی یک قابِ کامل می‌ایستد */
    var LOOK = [0, -24, 12, 0, 24, -12, 0, -36, 0, 12];
    function glance(t) {
      var k = Math.floor(t / 1.7),
        a = LOOK[k % LOOK.length],
        b = k ? LOOK[(k - 1) % LOOK.length] : 0;
      return mix(b, a, ss(0, 0.26, t - k * 1.7));
    }
    function peekStep(dt) {
      pT += dt;
      var t = pT,
        u = t < 1 ? 0 : 0.56 * rise(1, 1.75, t) + 0.44 * (t < 2.9 ? 0 : rise(2.9, 3.6, t)),
        idle = ss(3.7, 4.6, t),
        w = (t - 3.8) % 12.2,
        wave = t < 3.8 ? 0 : ss(0, 0.45, w) * (1 - ss(2.3, 2.75, w)),
        yaw =
          t < 2.95
            ? -24 * ss(1.7, 1.92, t) * (1 - ss(2.12, 2.4, t)) + 24 * ss(2.14, 2.42, t) * (1 - ss(2.72, 2.94, t))
            : t < 3.8 || w < 3
              ? 0
              : glance(w - 3 + (Math.floor((t - 3.8) / 12.2) % 2) * 8.5);
      peekDraw(u + idle * Math.sin(t * 1.7) * 0.01, yaw, -yaw * 0.0011 + idle * Math.sin(t * 0.85) * 0.012, wave, pop(0.4, t), pop(0.62, t));
    }

    /* ---- پرش از کارت به کوه: پشتِ لبه شروع می‌شود، بزرگ و نزدیک، و دورتر کوچک‌تر ---- */
    var lp = null;
    function pageRect(e) {
      var r = e.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, w: r.width };
    }
    function leap(play) {
      var c = pageRect(card),
        v = pageRect(cv),
        x0 = c.x + c.w / 2,
        yE = c.y,
        U0 = small ? 42 : 56,
        U1 = U0 * (small ? 1.6 : 1.75),
        hide = 0.95 * U1,
        g = 1350,
        room = c.y - scrollY - barH,
        hop = clamp(room - 1.7 * U0, 18, small ? 64 : 96),
        vy = -Math.sqrt(2 * g * (hide + hop)),
        vx = small ? 22 : 62,
        y1 = v.y + G.lineAt(Math.min(W - 52, x0 + vx * 1.3)),
        h = y1 - yE - hide,
        Tt = (-vy + Math.sqrt(vy * vy + 2 * g * h)) / g;
      vx = Math.max(-40, Math.min(vx, (W - (small ? 46 : 64) - x0) / Tt));
      var top = Math.max(0, yE - 340),
        el = canvas('zw-leap', d.body);
      el.style.top = top + 'px';
      el.style.height = y1 - top + 90 + 'px';
      var q = Math.min(1.75, DPR);
      el.width = Math.round(W * q);
      el.height = Math.round((y1 - top + 90) * q);
      var k = el.getContext('2d');
      k.setTransform(q, 0, 0, q, 0, 0);
      lp = {
        el: el,
        c: k,
        t: 0,
        x0: x0,
        y0: yE + hide,
        yE: yE - top,
        vx: vx,
        vy: vy,
        g: g,
        T: Tt,
        top: top,
        play: play,
        tr: [],
        sn: [],
        u0: pU,
        U0: U0,
        U1: U1,
        h: y1 - top + 90,
        end: 0
      };
      where = 'leap';
    }
    function leapStep(dt) {
      var L = lp,
        k = L.c;
      L.t += dt;
      var pre = 0.24,
        t = L.t - pre;
      k.clearRect(0, 0, W, L.h);
      if (t < 0) {
        pT += dt;
        peekDraw(L.u0 * (1 - ss(0, pre, L.t)), 0, 0, 0, 1, 1);
        return;
      }
      if (!L.gone) {
        L.gone = 1;
        peekDraw(0, 0, 0, 0, 0, 0);
      }
      var done = t >= L.T,
        tt = Math.min(t, L.T),
        x = L.x0 + L.vx * tt,
        y = L.y0 + L.vy * tt + 0.5 * L.g * tt * tt - L.top,
        vyN = L.vy + L.g * tt,
        U = mix(L.U1, L.U0, ss(0.05, 0.56, tt / L.T)),
        a = Math.atan2(vyN, 560) * 0.32,
        sp = ss(0.2, 0.86, tt / L.T);
      if (!L.out && (y < L.yE || vyN > 0)) {
        L.out = 1;
        for (var i = 0; i < 34; i++)
          L.sn.push([
            L.x0 + (Math.random() - 0.5) * 120,
            L.yE - 2,
            (Math.random() - 0.5) * 190,
            -50 - 190 * Math.random(),
            0.8 + 2.4 * Math.random()
          ]);
      }
      L.sn.forEach(function (q) {
        q[3] += 620 * dt;
        q[0] += q[2] * dt;
        q[1] += q[3] * dt;
        k.globalAlpha = clamp(1.7 - t * 1.3, 0, 1);
        k.fillStyle = dark ? '#fff' : '#a9b5dd';
        k.beginPath();
        k.arc(q[0], q[1], q[4], 0, 7);
        k.fill();
      });
      k.globalAlpha = 1;
      if (!done && L.out) L.tr.push([x, y]);
      var f = done ? 1 - ss(0, 0.7, t - L.T) : 1;
      if (L.tr.length > 2 && f > 0) {
        var n = L.tr.length,
          p0 = L.tr[0],
          p1 = L.tr[n - 1];
        k.lineJoin = k.lineCap = 'round';
        k.strokeStyle = Z.ramp(k, p0[0] - 40, p0[1], p1[0] + 40, p1[1]);
        [
          [10, 0.13],
          [5, 0.24],
          [2.6, 1]
        ].forEach(function (w) {
          k.lineWidth = w[0];
          k.globalAlpha = w[1] * f;
          k.beginPath();
          L.tr.forEach(function (q, i) {
            i ? k.lineTo(q[0], q[1]) : k.moveTo(q[0], q[1]);
          });
          k.stroke();
        });
        k.globalAlpha = 1;
      }
      if (!done) {
        k.save();
        if (!L.out) {
          k.beginPath();
          k.rect(0, 0, W, L.yE);
          k.clip();
        }
        k.translate(x, y - 1.1 * U);
        k.rotate(L.out ? a - sp * 6.283 : 0);
        k.translate(0, 1.1 * U);
        YE.side(k, tt / L.T < 0.3 ? -1 : mix(-1, 1, ss(0.3, 0.42, tt / L.T)) - 0.65 * ss(0.8, 0.98, tt / L.T), U);
        k.restore();
      } else if (!L.end) {
        L.end = 1;
        where = 'slope';
        G.enter(x, 0);
        if (L.play) {
          G.down();
          G.up();
        }
      } else if (t - L.T > 0.75) {
        L.el.remove();
        lp = null;
      }
    }

    /* ---- یتی کجاست؟ همان‌جا که کاربر نگاه می‌کند ---- */
    var away = 0,
      seen = 0,
      run = false;
    function toCard() {
      where = 'card';
      pT = 0;
      away = 0;
      seen = 0;
      G.wait();
    }
    function director(dt) {
      var v = cv.getBoundingClientRect(),
        c = card && card.getBoundingClientRect(),
        low = v.top + v.height * 0.5 - innerHeight,
        moved = scrollY > 36,
        near = v.bottom > 120 && (moved ? low < 110 : low < -28),
        far = v.bottom < 60 || (moved ? low > 150 : low > 10),
        up = c && c.top > barH - 34 && c.bottom < innerHeight - 20;
      seen = near ? seen + dt : 0;
      if (where === 'card' && !card) {
        if (near) {
          where = 'slope';
          G.enter(-46);
        }
      } else if (where === 'card') {
        peekStep(dt);
        if (near && seen > 0.12 && (!up || pT > (moved ? 1.9 : 7.2))) leap(false);
      } else if (where === 'slope') {
        away = !far || G.mode() === 'play' ? 0 : away + dt;
        if (away > 1.4 && !lp) toCard();
      }
      if (!run && where !== 'card') {
        run = true;
        root.ZxPics.load([o.run], function () {});
      }
      if (lp) leapStep(dt);
    }
    function press() {
      if (!ready) return;
      if (where === 'card') {
        if (card) leap(true);
        else {
          where = 'slope';
          G.enter(W * 0.2);
          G.down();
          G.up();
        }
      } else if (where === 'slope') G.down();
      else if (lp) lp.play = true; /* در هوا کلیک کرد: فرود که آمد بازی شروع می‌شود */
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
    /* لمس: تا بازی شروع نشده فقط «ضربه» حساب است، نه انگشتی که برای اسکرول پایین آمده */
    var touchTap = false;
    listen(
      hit,
      'pointerdown',
      guard(function (e) {
        if (e.button) return;
        touchTap = e.pointerType === 'touch' && G.mode() !== 'play';
        if (touchTap) return;
        wake(true);
        press();
      })
    );
    listen(
      hit,
      'click',
      guard(function () {
        if (!touchTap) return;
        touchTap = false;
        wake(true);
        press();
        G.up();
      })
    );
    ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach(function (k) {
      listen(
        hit,
        k,
        guard(function () {
          G.up();
        })
      );
    });
    listen(hit, 'contextmenu', function (e) {
      if (coarse) e.preventDefault();
    });
    listen(
      hit,
      'keydown',
      guard(function (e) {
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'Enter') {
          e.preventDefault();
          touchTap = false;
          if (!e.repeat) {
            wake(true);
            press();
          }
        }
      })
    );
    listen(
      hit,
      'keyup',
      guard(function () {
        G.up();
      })
    );
    listen(
      s.querySelector('.zw-again'),
      'click',
      guard(function () {
        wake(true);
        G.down();
        G.up();
        hit.focus({ preventScroll: true });
      })
    );
    var lastX = null,
      lastY = scrollY;
    listen(
      root,
      'pointermove',
      function (e) {
        if (lastX !== null && scrollY < 400) orn.push(e.clientX, e.clientY + scrollY, e.clientX - lastX);
        lastX = e.clientX;
      },
      { passive: true }
    );
    listen(
      root,
      'scroll',
      guard(function () {
        var n = scrollY;
        if (n < 900) orn.shake(n - lastY);
        lastY = n;
        if (!end) endPlace();
      }),
      { passive: true }
    );

    /* ---- اندازه، تم، ساعت ---- */
    function still() {
      orn.list.forEach(function (q) {
        q.z = 1;
      });
      airDraw(0, false);
      if (ready && where === 'card') {
        pT = 4;
        peekDraw(1, 0, 0, 0, 1, 1);
      }
      if (E) E.still();
    }
    function size() {
      W = d.documentElement.clientWidth;
      small = mq('(max-width:760px)');
      dark = Z.isDark();
      DPR = root.devicePixelRatio || 1;
      var h = small ? 520 : 760;
      sky.style.height = h + 'px';
      sw = Math.round(W / (small ? 1.5 : 3));
      sh = Math.round(h / 3);
      sky.width = sw;
      sky.height = sh;
      G.theme();
      G.size();
      airSize();
      peekSize();
      skyDraw();
      airDraw(0, false);
      G.draw();
      if (E) E.size();
      if (reduce) still();
      else if (ready && where === 'card') peekStep(0);
    }
    var rt,
      oldW = 0;
    listen(root, 'resize', function () {
      clearTimeout(rt);
      rt = setTimeout(
        guard(function () {
          var w = d.documentElement.clientWidth;
          if (w !== oldW || !small) {
            oldW = w;
            size();
          }
        }),
        140
      );
    });
    /* پس‌زمینه‌ی هر تم فایلِ خودش را دارد؛ آن یکی فقط وقتی خوانده می‌شود که کاربر تم را عوض کند */
    var themed = {};
    function backdrop(ok, bad) {
      var f = dark ? o.night : o.day;
      if (themed[f]) return ok && ok();
      themed[f] = 1;
      root.ZxPics.load(
        [f],
        function () {
          if (dead) return;
          if (ok) return ok();
          G.draw();
          if (E) E.theme();
        },
        bad
      );
    }
    var mo = new MutationObserver(
      guard(function () {
        dark = Z.isDark();
        G.theme();
        if (ready) backdrop();
        skyDraw();
        G.draw();
        airDraw(0, false);
        if (E) E.theme();
        if (reduce) still();
      })
    );
    mo.observe(d.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    /* حلقه فقط وقتی می‌چرخد که آسمان یا کوه در دید باشد */
    var see = { sky: true, slope: false, end: false },
      io = null,
      raf = 0,
      last = 0,
      n = 0,
      slow = 0,
      step = 0,
      asked = false;
    function awake() {
      return !dead && step < 3 && (!reduce || asked) && (see.sky || see.slope || see.end || !!lp);
    }
    function wake(byUser) {
      if (byUser) {
        asked = true;
        if (step > 2) step = 2;
      }
      if (!raf && awake()) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    }
    function loop(now) {
      raf = 0;
      if (dead) return;
      try {
        var w = (now - last) / 1000 || 0.016;
        last = now;
        frame(clamp(w, 0, 0.05), w);
      } catch (e) {
        kill();
        return;
      }
      if (awake()) raf = requestAnimationFrame(loop);
      else if (where === 'slope' && G.mode() !== 'play' && !see.sky && !see.slope) toCard();
    }
    function frame(dt, w) {
      n++;
      if (see.sky) {
        if (n % 2 === 0 && step < 2) {
          sT += dt * 2;
          skyDraw();
        }
        if (step < 2 || n % 2) airDraw(step < 2 ? dt : dt * 2, true);
      }
      if (!ready) return;
      director(dt);
      if (see.slope) {
        G.step(dt);
        G.draw();
      }
      if (see.end && E && (step < 1 || n % 2)) {
        E.step(step < 1 ? dt : dt * 2);
        E.draw();
      }
      /* دستگاهِ کند: اول پیکسلِ کمتر، بعد شفقِ ایستا و برفِ نصف، و اگر باز هم نکشید همه‌چیز می‌ایستد */
      /* بر حسبِ ثانیه، نه شمارِ قاب: گوشیِ خیلی کند در ۸ ثانیه به تصویرِ ثابت می‌رسد، نه در نیم دقیقه */
      if (w < 0.5) slow = w > 1 / 25 ? slow + w : Math.max(0, slow - 2 * w);
      if (slow > 2 + step * 0.6) {
        slow = 0;
        step++;
        if (step === 3 && E) E.still();
        if (step === 1) G.lite();
        if (step === 2) {
          flakes.length = Math.round(flakes.length / 2);
          airDraw(0, false);
        }
      }
    }
    if (root.IntersectionObserver) {
      io = new IntersectionObserver(function (L) {
        L.forEach(function (e) {
          see[e.target === air ? 'sky' : e.target === cv ? 'slope' : 'end'] = e.isIntersecting;
        });
        wake();
      });
      io.observe(air);
      io.observe(cv);
    } else see.slope = true;

    /* ---- تبریکِ آخرِ صفحه: جا از قبل باز می‌شود (نه وقتی ته صفحه جلوی چشم است)، عکس‌ها فقط نزدیکِ آن خوانده می‌شوند ---- */
    var E = null,
      end = null,
      endIO = null,
      foot = d.querySelector('.landing-footer');
    function endPlace() {
      if (end || dead || !ready || !foot || foot.getBoundingClientRect().top < innerHeight + 40) return;
      end = d.createElement('section');
      end.className = 'zw-end';
      end.setAttribute('aria-label', 'Season\u2019s greetings');
      end.innerHTML =
        '<canvas aria-hidden="true"></canvas><div class="zw-end-t"><p class="eyebrow">FROM ZAEXA AND THE YETI</p><h2>' +
        greeting() +
        '<br><em>May every exit be open.</em></h2></div>';
      foot.before(end);
      if (root.IntersectionObserver) {
        endIO = new IntersectionObserver(
          function (L) {
            if (
              L.some(function (e) {
                return e.isIntersecting;
              })
            ) {
              endIO.disconnect();
              endLoad();
            }
          },
          { rootMargin: '1500px 0px' }
        );
        endIO.observe(end);
      } else endLoad();
    }
    function endLoad() {
      root.ZxPics.load(
        [o.end],
        guard(function () {
          if (dead) return;
          var k = end.querySelector('canvas');
          E = root.ZxEnd(k);
          E.size();
          if (reduce || step > 2) E.still();
          end.classList.add('on');
          if (io) io.observe(k);
          else see.end = true;
          listen(
            end,
            'click',
            guard(function (e) {
              var r = k.getBoundingClientRect();
              if (!reduce) E.poke(e.clientX - r.left, e.clientY - r.top);
            })
          );
          wake();
        }),
        function () {
          if (dead || !end) return;
          if (end.getBoundingClientRect().top > innerHeight) {
            end.remove();
            end = null;
            foot = null;
          } else end.classList.add('bare');
        }
      );
    }

    /* ---- برداشتن: خطای پیش‌بینی‌نشده یا نرسیدنِ عکس ---- */
    function dropSlope() {
      if (s.getBoundingClientRect().top > innerHeight) {
        s.remove();
        var h = d.getElementById('zxXmasCss');
        if (h) h.remove();
      } else {
        s.innerHTML = '';
        s.classList.remove('on');
      }
    } /* وسطِ دیدِ کاربر چیزی را نمی‌پرانیم: فقط خالی می‌شود */
    function kill() {
      if (dead) return;
      dead = true;
      root.ZxXmas.on = null;
      if (raf) cancelAnimationFrame(raf);
      off.forEach(function (f) {
        f();
      });
      mo.disconnect();
      if (io) io.disconnect();
      if (endIO) endIO.disconnect();
      clearTimeout(rt);
      [sky, air, pk, end, lp && lp.el].forEach(function (e) {
        if (e) e.remove();
      });
      dropSlope();
      st.remove();
      if (scrollHint) scrollHint.style.visibility = '';
    }
    var api = {
      kill: kill,
      game: G,
      orn: orn,
      where: function () {
        return where;
      },
      ready: function () {
        return ready;
      },
      level: function () {
        return step;
      },
      end: function () {
        return E;
      }
    };
    root.ZxXmas.on = api;
    try {
      oldW = d.documentElement.clientWidth;
      size();
      if (reduce) still();
    } catch (e) {
      kill();
      return null;
    }
    requestAnimationFrame(function () {
      sky.classList.add('on');
    });
    wake();
    /* عکس‌ها: اول یتی و وسایل، همراهِ پس‌زمینه‌ی همین تم */
    var need = 2;
    function arrived() {
      if (--need || dead) return;
      ready = true;
      backdrop();
      s.classList.add('on');
      if (scrollHint) scrollHint.style.visibility = 'hidden';
      try {
        G.draw();
        if (reduce) still();
        else peekStep(0);
        endPlace();
      } catch (e) {
        kill();
        return;
      }
      wake();
    }
    function missing() {
      if (ready || dead) return;
      need = 99;
      dropSlope();
      io && io.unobserve(cv);
      see.slope = false;
      where = 'none';
    }
    root.ZxPics.load(o.art, arrived, missing);
    backdrop(arrived, missing);
    return api;
  };
})(window);
