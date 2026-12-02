const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const stage = document.getElementById('stage');
const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  (parent || stage).appendChild(e);
  return e;
};

function mkChar(parent, src, x, h = 980, flip = false) {
  const c = el('div', 'char', parent);
  c.style.left = x + 'px';
  c.style.height = h + 'px';
  c.innerHTML = `<img src="img/${src}_cut2.png"><img class="wind" src="img/${src}_cut2.png">`;
  if (flip) c.style.transform = 'scaleX(-1)';
  c.flip = flip;
  return c;
}

function bolt(seed, x0 = 960) {
  let s = seed;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    pts.push([x0 + (r() - 0.5) * 150 + (i % 2 ? 55 : -55) * r(), (i / 14) * 1080]);
  }
  pts[0][1] = -20;
  pts[14][1] = 1100;
  return pts;
}

function VS(cfg) {
  const sc = el('div', 'scene');
  sc.cfg = cfg;
  const pts = bolt(cfg.seed);
  const L = el('div', 'half', sc), R = el('div', 'half', sc);
  L.style.clipPath = `polygon(0 0,${pts.map(p => p[0] + 'px ' + p[1] + 'px').join(',')},0 1080px)`;
  R.style.clipPath = `polygon(1920px 0,${pts.map(p => p[0] + 'px ' + p[1] + 'px').join(',')},1920px 1080px)`;

  for (const [H, side] of [[L, 'l'], [R, 'r']]) {
    const bg = el('div', 'bg', H);
    bg.style.backgroundImage = `url(img/${cfg.bg})`;
    bg.style.filter = side === 'l' ? 'brightness(0.72) saturate(1.12)' : 'brightness(0.58) saturate(1.18)';
    const t = el('div', 'tint', H);
    t.style.background = side === 'l'
      ? `linear-gradient(90deg, ${cfg.lc}77, transparent 68%)`
      : `linear-gradient(270deg, ${cfg.rc}88, transparent 68%)`;
    t.style.mixBlendMode = 'overlay';
    const t2 = el('div', 'tint', H);
    t2.style.background = 'linear-gradient(to top, rgba(0,0,0,0.88), transparent 44%)';
    H.bg = bg;
    H.chars = [];
  }

  if (cfg.l2) L.chars.push(mkChar(L, cfg.l2, 30, 860, false));
  L.chars.push(mkChar(L, cfg.l, cfg.l2 ? 290 : 140, 990, false));
  if (cfg.r2) R.chars.push(mkChar(R, cfg.r2, 1320, 870, false));
  R.chars.push(mkChar(R, cfg.r, cfg.r2 ? 990 : 1080, 990, false));

  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('width', 1920);
  sv.setAttribute('height', 1080);
  sv.style.position = 'absolute';
  sv.style.left = 0;
  sv.style.top = 0;
  sc.appendChild(sv);
  const d = 'M' + pts.map(p => p.join(',')).join(' L');
  sv.innerHTML = `<path d="${d}" stroke="#fff" stroke-width="6" fill="none" style="filter:drop-shadow(0 0 10px #fff) drop-shadow(0 0 28px ${cfg.boltc}) drop-shadow(0 0 56px ${cfg.boltc})"/>`;

  const vs = el('div', 'vs', sc, 'VS');
  const pl = el('div', 'plate', sc, `<div class="bar" style="background:${cfg.lc};color:${cfg.lc}"></div><div class="nm">${cfg.ln}</div><div class="sb">${cfg.ls}</div>`);
  pl.style.left = '76px';
  const pr = el('div', 'plate right', sc, `<div class="bar" style="background:${cfg.rc};color:${cfg.rc};margin-left:auto"></div><div class="nm">${cfg.rn}</div><div class="sb">${cfg.rs}</div>`);
  pr.style.right = '76px';
  pr.style.textAlign = 'right';
  const tag = el('div', 'tag', sc, `<span>${cfg.tag}</span>`);

  sc.update = (t) => {
    const u = t - cfg.t0, D = cfg.t1 - cfg.t0;
    const slide = 1 - Math.pow(1 - clamp(u / 0.72, 0, 1), 3);
    const freeze = cfg.freeze - cfg.t0;
    const uu = Math.min(u, freeze) + Math.max(0, u - freeze) * 0.14;
    const out = sst(D - 0.42, D, u);

    L.style.transform = `translateX(${-(1 - slide) * 980 - out * 1100}px)`;
    R.style.transform = `translateX(${(1 - slide) * 980 + out * 1100}px)`;
    const drift = uu * 12;
    L.bg.style.transform = `translateX(${drift * 0.35}px) scale(1.05)`;
    R.bg.style.transform = `translateX(${-drift * 0.35}px) scale(1.05)`;

    L.chars.forEach((c, i) => {
      c.style.transform = `translateX(${drift * (i === L.chars.length - 1 ? 1 : 0.65)}px) scale(${1 + uu * 0.006})`;
      c.style.filter = `blur(${(1 - slide) * 10}px) brightness(1.04)`;
    });
    R.chars.forEach((c, i) => {
      c.style.transform = `translateX(${-drift * (i === R.chars.length - 1 ? 1 : 0.65)}px) scale(${1 + uu * 0.006})`;
      c.style.filter = `blur(${(1 - slide) * 10}px)`;
    });

    const hit = clamp((u - 0.72) / 0.25, 0, 1);
    const vsS = u < 0.72 ? 0 : 1 + 2.1 * Math.pow(1 - hit, 3);
    vs.style.opacity = u < 0.72 ? 0 : (1 - out);
    vs.style.transform = `scale(${vsS}) rotate(-6deg)`;
    sv.style.opacity = (u < 0.68 ? 0 : (0.78 + 0.22 * Math.sin(u * 43) * Math.sin(u * 15))) * (1 - out);

    pl.style.opacity = sst(0.95, 1.45, u) * (1 - out);
    pr.style.opacity = sst(1.05, 1.55, u) * (1 - out);
    pl.style.transform = `translateX(${(1 - sst(0.95, 1.45, u)) * -70}px)`;
    pr.style.transform = `translateX(${(1 - sst(1.05, 1.55, u)) * 70}px)`;
    tag.style.opacity = sst(0.25, 0.85, u) * (1 - out);

    const fz = u > freeze ? Math.exp(-(u - freeze) * 5) : 0;
    sc.style.filter = u > freeze ? `saturate(${1 - 0.38 * sst(freeze, freeze + 0.35, u)}) contrast(1.12)` : 'none';
    return {
      shake: (u > 0.72 ? Math.exp(-(u - 0.72) * 4.5) * 22 : 0) + fz * 14,
      flash: (u < 0.18 ? (1 - u / 0.18) * 0.55 : 0) + (u > 0.72 ? Math.exp(-(u - 0.72) * 8) * 0.7 : 0) + fz * 0.55,
      emb: 1.0,
      dust: 1.0,
      black: sst(D - 0.38, D, u) * 0.85
    };
  };
  return sc;
}

const SC = [];

// 1. P1 (0.0 - 15.0s): Prologue · Campania Seaside Villa at Sunset
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 0.0, t1: 15.0 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_villa_dusk.jpg)';
  bg.style.filter = 'brightness(0.78) contrast(1.08)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(8,5,4,0.72) 0%, rgba(0,0,0,0.15) 55%, rgba(12,6,4,0.75) 100%), linear-gradient(to top, rgba(0,0,0,0.85), transparent 36%)';
  const ch = mkChar(sc, 'sulla_old', 1120, 960, false);
  const tag = el('div', 'tag', sc, '<span>前 78 年 · 坎 帕 尼 亚 海 边</span>');
  const title = el('div', 'big', sc, '最 后 的 回 忆 录');
  title.style.top = '185px'; title.style.left = '110px'; title.style.width = '980px'; title.style.textAlign = 'left';
  title.style.fontSize = '92px'; title.style.letterSpacing = '14px'; title.style.color = '#ffdca2';
  const sub = el('div', 'big subline', sc, '两度攻陷罗马的终身独裁官 · 在海风中安然谢幕');
  sub.style.top = '312px'; sub.style.left = '116px'; sub.style.width = '980px'; sub.style.textAlign = 'left';
  sub.style.fontSize = '30px'; sub.style.letterSpacing = '8px';

  sc.update = (t) => {
    const u = t - 0.0;
    bg.style.transform = `scale(${1.02 + u * 0.0065}) translateX(${-u * 2.2}px)`;
    ch.style.transform = `translateX(${-u * 3.2}px) scale(${1.0 + u * 0.004})`;
    ch.style.filter = 'brightness(0.88) contrast(1.08) sepia(0.12)';
    const fadeOut = 1 - sst(13.8, 14.8, u);
    tag.style.opacity = sst(0.8, 1.8, u) * fadeOut;
    title.style.opacity = sst(1.4, 2.5, u) * fadeOut;
    title.style.transform = `translateY(${(1 - sst(1.4, 2.5, u)) * 18}px)`;
    sub.style.opacity = sst(2.6, 3.8, u) * fadeOut;
    return {
      shake: 0,
      flash: 0,
      emb: 0.55,
      dust: 0.9,
      black: (1 - sst(0.0, 1.4, u)) + sst(14.3, 15.0, u)
    };
  };
  SC.push(sc);
}

// 2. P2a (78.4 - 86.8s): Bocchus's Tent Ambush — Young Sulla VS Chained Jugurtha
SC.push(VS({
  t0: 78.4, t1: 86.8, freeze: 84.6, seed: 19,
  bg: 'bg_bocchus_tent.jpg',
  l: 'sulla_young', r: 'jugurtha',
  lc: '#ffbe42', rc: '#d96b27', boltc: '#ffd26a',
  ln: '苏 拉', ls: '三十一岁 · 孤身入帐的罗马财务官',
  rn: '朱 古 达', rs: '努米底亚之王 · 王帐反水受缚',
  tag: '前 105 年 · 毛 里 塔 尼 亚 王 帐'
}));

// 3. P2b (86.8 - 96.8s): The Signet Ring Grudge Tableau (Sulla & Marius Fracture)
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 86.8, t1: 96.8 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_bocchus_tent.jpg)';
  bg.style.filter = 'brightness(0.42) saturate(0.85) contrast(1.15)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'radial-gradient(ellipse at 50% 45%, rgba(255,190,70,0.16), rgba(0,0,0,0.88) 76%)';

  const cMarius = mkChar(sc, 'marius', 110, 960, false);
  const cSulla = mkChar(sc, 'sulla_young', 1090, 960, false);

  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('width', 1920); sv.setAttribute('height', 1080);
  sv.style.position = 'absolute'; sv.style.inset = 0;
  sc.appendChild(sv);
  const crackPts = bolt(73, 960);
  sv.innerHTML = `<path id="ringCrack" d="M${crackPts.map(p => p.join(',')).join(' L')}" stroke="#ffd06b" stroke-width="4" fill="none" style="filter:drop-shadow(0 0 14px #ff9922)"/>`;
  const crack = sv.querySelector('#ringCrack');

  const tag = el('div', 'tag', sc, '<span>前 104 年 · 凯 旋 式 之 争</span>');
  const midTitle = el('div', 'big', sc, '一枚金戒 · 师徒生隙');
  midTitle.style.top = '175px'; midTitle.style.fontSize = '76px'; midTitle.style.letterSpacing = '14px'; midTitle.style.color = '#ffe09e';
  const midSub = el('div', 'big subline', sc, '苏拉将「朱古达受降」刻成贴身印戒 · 埋下罗马三十年内战导火索');
  midSub.style.top = '280px'; midSub.style.fontSize = '28px'; midSub.style.letterSpacing = '6px';

  sc.update = (t) => {
    const u = t - 86.8;
    const out = sst(9.3, 10.0, u);
    bg.style.transform = `scale(${1.04 + u * 0.005})`;
    cMarius.style.transform = `translateX(${-u * 5}px) scale(1.01)`;
    cSulla.style.transform = `translateX(${u * 5}px) scale(1.01)`;
    const ck = sst(4.2, 5.4, u);
    crack.style.strokeDasharray = '1500';
    crack.style.strokeDashoffset = String(1500 * (1 - ck));
    crack.style.opacity = ck * (1 - out);
    tag.style.opacity = sst(0.3, 1.0, u) * (1 - out);
    midTitle.style.opacity = sst(0.8, 1.8, u) * (1 - out);
    midSub.style.opacity = sst(1.8, 2.8, u) * (1 - out);
    return {
      shake: (u > 4.2 && u < 5.0) ? Math.exp(-(u - 4.2) * 6) * 14 : 0,
      flash: (u < 0.25 ? (1 - u / 0.25) * 0.45 : 0) + (u > 4.2 ? Math.exp(-(u - 4.2) * 8) * 0.35 : 0),
      emb: 0.7,
      dust: 0.8,
      black: sst(9.4, 10.0, u)
    };
  };
  SC.push(sc);
}

// 4. P3a (217.5 - 229.2s): Sulla VS 70-Year-Old Marius
SC.push(VS({
  t0: 217.5, t1: 229.2, freeze: 226.5, seed: 37,
  bg: 'bg_march_rome.jpg',
  l: 'sulla_old', r: 'marius',
  lc: '#ffb838', rc: '#dc2618', boltc: '#ff9636',
  ln: '苏 拉', ls: '五十岁 · 当选执政官 · 东征统帅',
  rn: '盖乌斯 · 马略', rs: '七十岁 · 六任执政官 · 街头政变夺印',
  tag: '前 88 年 · 宿 命 决 裂'
}));

// 5. P3b (229.2 - 239.6s): Nola Legion Rally ("Six Legions Draw Swords")
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 229.2, t1: 239.6 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_march_rome.jpg)';
  bg.style.filter = 'brightness(0.62) saturate(1.22) contrast(1.12)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(0,0,0,0.82) 0%, rgba(25,10,4,0.35) 55%, rgba(0,0,0,0.75) 100%), linear-gradient(to top, rgba(0,0,0,0.88), transparent 40%)';
  const ch = mkChar(sc, 'sulla_old', 130, 990, false);

  const tag = el('div', 'tag', sc, '<span>前 88 年 · 坎 帕 尼 亚 · 诺 拉 大 营</span>');
  const b1 = el('div', 'big', sc, '六个军团 · 拔剑向罗马');
  b1.style.top = '230px'; b1.style.left = '760px'; b1.style.width = '1060px'; b1.style.textAlign = 'left';
  b1.style.fontSize = '84px'; b1.style.letterSpacing = '10px'; b1.style.color = '#ffd27d';
  const b2 = el('div', 'big subline', sc, '士兵不再属于共和国 · 只属于许诺东方黄金的统帅');
  b2.style.top = '355px'; b2.style.left = '766px'; b2.style.width = '1040px'; b2.style.textAlign = 'left';
  b2.style.fontSize = '31px'; b2.style.letterSpacing = '7px';

  sc.update = (t) => {
    const u = t - 229.2;
    const out = sst(9.8, 10.4, u);
    bg.style.transform = `scale(${1.03 + u * 0.008}) translateX(${u * 2.5}px)`;
    ch.style.transform = `scale(${1.0 + u * 0.005}) translateX(${u * 3}px)`;
    tag.style.opacity = sst(0.2, 0.9, u) * (1 - out);
    b1.style.opacity = sst(0.8, 1.7, u) * (1 - out);
    b1.style.transform = `translateY(${(1 - sst(0.8, 1.7, u)) * 20}px)`;
    b2.style.opacity = sst(1.8, 2.8, u) * (1 - out);
    return {
      shake: u < 0.3 ? (1 - u / 0.3) * 16 : 0,
      flash: u < 0.22 ? (1 - u / 0.22) * 0.5 : 0,
      emb: 1.5,
      dust: 1.1,
      black: sst(9.9, 10.4, u) * 0.85
    };
  };
  SC.push(sc);
}

// 6. P4 (261.8 - 276.6s): Elegy · Old Marius Sitting on the Ruins of Carthage
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 261.8, t1: 276.6 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_carthage_ruins.jpg)';
  bg.style.filter = 'brightness(0.84) contrast(1.10) saturate(0.88)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(180deg, rgba(5,8,14,0.68) 0%, transparent 38%, transparent 66%, rgba(4,6,10,0.86) 100%)';

  const tag = el('div', 'tag', sc, '<span>前 88 年 · 北 非 流 亡</span>');
  const b1 = el('div', 'big', sc, '迦 太 基 的 废 墟');
  b1.style.top = '155px'; b1.style.left = '110px'; b1.style.width = '920px'; b1.style.textAlign = 'left';
  b1.style.fontSize = '82px'; b1.style.letterSpacing = '14px'; b1.style.color = '#e6eef8';
  const b2 = el('div', 'big subline', sc, '帝国的征服者与被毁灭的故国 · 同坐一片断壁残垣');
  b2.style.top = '272px'; b2.style.left = '115px'; b2.style.width = '920px'; b2.style.textAlign = 'left';
  b2.style.fontSize = '29px'; b2.style.letterSpacing = '6px'; b2.style.color = '#c5d3e3';

  sc.update = (t) => {
    const u = t - 261.8;
    const out = sst(14.0, 14.8, u);
    bg.style.transform = `scale(${1.01 + u * 0.0055}) translateX(${-u * 2.0}px)`;
    tag.style.opacity = sst(0.5, 1.5, u) * (1 - out);
    b1.style.opacity = sst(1.2, 2.4, u) * (1 - out);
    b2.style.opacity = sst(2.4, 3.6, u) * (1 - out);
    return {
      shake: 0,
      flash: 0,
      emb: 0.25,
      dust: 1.3,
      cold: 1,
      black: (1 - sst(0.0, 0.8, u)) * 0.85 + sst(14.1, 14.8, u) * 0.85
    };
  };
  SC.push(sc);
}

// 7. P5 (328.2 - 335.0s): Colline Gate VS — Sulla VS Telesinus & Younger Marius
SC.push(VS({
  t0: 328.2, t1: 335.0, freeze: 333.4, seed: 61,
  bg: 'bg_colline_gate.jpg',
  l: 'sulla_old', l2: 'pompey',
  r: 'telesinus', r2: 'young_marius',
  lc: '#ffc145', rc: '#e0301e', boltc: '#ffaa44',
  ln: '苏 拉 · 庞 培', ls: '四万东征百战军团',
  rn: '泰莱西努斯 · 小马略', rs: '七万萨莫奈死士 × 青年执政官',
  tag: '前 82 年 11 月 1 日 · 柯 林 门 决 战'
}));

// 8. P6a (370.4 - 379.9s): The Proscription Tablets (Proscriptio)
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 370.4, t1: 379.9 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_proscription_forum.jpg)';
  bg.style.filter = 'brightness(0.70) contrast(1.18) saturate(1.15)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'radial-gradient(ellipse at center, rgba(140,12,12,0.22), rgba(0,0,0,0.86) 80%)';

  const tag = el('div', 'tag', sc, '<span>前 82 年 · 罗 马 广 场</span>');
  const b1 = el('div', 'big', sc, '公 敌 宣 告');
  b1.style.top = '210px'; b1.style.fontSize = '132px'; b1.style.letterSpacing = '28px'; b1.style.color = '#ff9c8f';
  const b2 = el('div', 'big subline', sc, 'PROSCRIPTIO · 名单刻碑 · 悬赏斩首 · 家产充公');
  b2.style.top = '382px'; b2.style.fontSize = '32px'; b2.style.letterSpacing = '10px'; b2.style.color = '#f0c8c2';

  sc.update = (t) => {
    const u = t - 370.4;
    const out = sst(8.9, 9.5, u);
    bg.style.transform = `scale(${1.02 + u * 0.008})`;
    tag.style.opacity = sst(0.3, 1.0, u) * (1 - out);
    b1.style.opacity = sst(0.8, 1.5, u) * (1 - out);
    b1.style.transform = `scale(${1 + 0.35 * Math.pow(1 - sst(0.8, 1.5, u), 2)})`;
    b2.style.opacity = sst(1.8, 2.6, u) * (1 - out);
    return {
      shake: u < 0.35 ? (1 - u / 0.35) * 20 : 0,
      flash: u < 0.25 ? (1 - u / 0.25) * 0.55 : 0,
      emb: 0.5,
      dust: 1.0,
      black: (1 - sst(0.0, 0.5, u)) * 0.7
    };
  };
  SC.push(sc);
}

// 9. P6b (379.9 - 390.0s): Fugitive Young Caesar & Sulla's Prophecy
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 379.9, t1: 390.0 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_proscription_forum.jpg)';
  bg.style.filter = 'brightness(0.38) contrast(1.15) saturate(0.75)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(90deg, rgba(10,6,8,0.86) 0%, rgba(12,18,28,0.45) 55%, rgba(6,10,18,0.85) 100%)';

  const cSulla = mkChar(sc, 'sulla_old', 70, 990, false);
  cSulla.style.opacity = '0.36';
  const cCaesar = mkChar(sc, 'caesar', 1080, 980, false);

  const tag = el('div', 'tag', sc, '<span>宿 命 预 言 · 亡 命 少 年</span>');
  const pl = el('div', 'plate right', sc, `<div class="bar" style="background:#7ab8ff;color:#7ab8ff;margin-left:auto"></div><div class="nm">尤利乌斯 · 凯撒</div><div class="sb">十八岁 · 马略妻侄 · 拒绝休妻逃亡深山</div>`);
  pl.style.right = '82px'; pl.style.textAlign = 'right';
  const quote = el('div', 'big', sc, '「这小子身体里，藏着好几个马略！」');
  quote.style.top = '235px'; quote.style.left = '90px'; quote.style.width = '1020px'; quote.style.textAlign = 'left';
  quote.style.fontSize = '54px'; quote.style.letterSpacing = '6px'; quote.style.color = '#ffd996';

  sc.update = (t) => {
    const u = t - 379.9;
    const out = sst(9.4, 10.1, u);
    bg.style.transform = `scale(${1.05 + u * 0.005})`;
    cSulla.style.transform = `translateX(${-u * 2.5}px) scale(1.02)`;
    cCaesar.style.transform = `translateX(${-u * 4.0}px) scale(${1.0 + u * 0.005})`;
    tag.style.opacity = sst(0.2, 0.9, u) * (1 - out);
    pl.style.opacity = sst(0.8, 1.5, u) * (1 - out);
    quote.style.opacity = sst(3.2, 4.2, u) * (1 - out);
    return {
      shake: 0,
      flash: 0,
      emb: 0.35,
      dust: 1.0,
      cold: 1,
      black: sst(9.5, 10.1, u) * 0.85
    };
  };
  SC.push(sc);
}

// 10. P7a (437.0 - 452.2s): Epilogue · Crossing the Rubicon (49 BCE)
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 437.0, t1: 452.2 };
  const bg = el('div', 'bg', sc);
  bg.style.backgroundImage = 'url(img/bg_rubicon_epilogue.jpg)';
  bg.style.filter = 'brightness(0.86) contrast(1.08)';
  const tn = el('div', 'tint', sc);
  tn.style.background = 'linear-gradient(180deg, rgba(8,6,4,0.62) 0%, transparent 36%, transparent 66%, rgba(6,5,4,0.86) 100%)';

  const tag = el('div', 'tag', sc, '<span>前 49 年 · 卢 比 孔 河 · 历 史 回 响</span>');
  const b1 = el('div', 'big', sc, '五百年罗马共和国 · 终成绝响');
  b1.style.top = '168px'; b1.style.fontSize = '72px'; b1.style.letterSpacing = '14px'; b1.style.color = '#ffdfab';
  const b2 = el('div', 'big subline', sc, '苏拉踏平了通往独裁的道路 · 凯撒走完了最后一步');
  b2.style.top = '276px'; b2.style.fontSize = '30px'; b2.style.letterSpacing = '8px';

  sc.update = (t) => {
    const u = t - 437.0;
    const out = sst(14.3, 15.2, u);
    bg.style.transform = `scale(${1.01 + u * 0.0055}) translateY(${-u * 1.5}px)`;
    tag.style.opacity = sst(0.5, 1.5, u) * (1 - out);
    b1.style.opacity = sst(1.4, 2.8, u) * (1 - out);
    b2.style.opacity = sst(2.8, 4.2, u) * (1 - out);
    return {
      shake: 0,
      flash: 0,
      emb: 0.45,
      dust: 1.1,
      black: (1 - sst(0.0, 0.9, u)) * 0.85 + sst(14.5, 15.2, u) * 0.92
    };
  };
  SC.push(sc);
}

// 11. P7b (452.2 - 460.5s): Final Monument End Card
{
  const sc = el('div', 'scene');
  sc.cfg = { t0: 452.2, t1: 460.6 };
  const tn = el('div', 'tint', sc);
  tn.style.background = 'radial-gradient(ellipse at 54% 52%, #261708 0%, #060507 72%)';
  const c = mkChar(sc, 'sulla_old', -20, 1020, false);
  c.style.opacity = '0.34';
  c.style.webkitMaskImage = 'linear-gradient(90deg, #000 35%, transparent 88%)';
  c.style.maskImage = 'linear-gradient(90deg, #000 35%, transparent 88%)';

  const a = el('div', 'big', sc, 'LUCIUS CORNELIUS SULLA FELIX');
  a.style.top = '255px'; a.style.left = '460px'; a.style.width = '1360px';
  a.style.fontSize = '30px'; a.style.letterSpacing = '14px'; a.style.color = '#d8b268'; a.style.fontWeight = '600';

  const b = el('div', 'big', sc, '卢基乌斯 · 苏拉');
  b.style.top = '330px'; b.style.left = '460px'; b.style.width = '1360px';
  b.style.fontSize = '128px'; b.style.letterSpacing = '24px'; b.style.color = '#ffd984';

  const d = el('div', 'big', sc, '前 138 — 前 78');
  d.style.top = '520px'; d.style.left = '460px'; d.style.width = '1360px';
  d.style.fontSize = '54px'; d.style.letterSpacing = '14px'; d.style.color = '#f2e4c6';

  const e = el('div', 'big subline', sc, '没有一个朋友比我报答得更厚 · 没有一个敌人比我报复得更狠');
  e.style.top = '635px'; e.style.left = '460px'; e.style.width = '1360px';
  e.style.fontSize = '32px'; e.style.letterSpacing = '7px'; e.style.color = '#e5cf9e';

  sc.update = (t) => {
    const u = t - 452.2;
    const f = 1 - sst(7.1, 8.2, u);
    c.style.transform = `scale(${1 + u * 0.008})`;
    c.style.opacity = String(0.34 * sst(0.2, 1.5, u) * f);
    a.style.opacity = sst(0.3, 1.1, u) * f;
    b.style.opacity = sst(0.7, 1.6, u) * f;
    b.style.transform = `scale(${1 + 0.18 * Math.pow(1 - sst(0.7, 1.5, u), 2)})`;
    d.style.opacity = sst(1.5, 2.4, u) * f;
    e.style.opacity = sst(2.3, 3.3, u) * f;
    return {
      shake: 0,
      flash: 0,
      emb: 0.75 * f,
      dust: 0.4 * f,
      black: (1 - sst(0.0, 0.7, u)) * 0.9 + sst(7.2, 8.25, u)
    };
  };
  SC.push(sc);
}

// Deterministic FX canvas: embers & dust
const fx = document.getElementById('fx').getContext('2d');
function drawFx(t, emb, dust, cold) {
  fx.clearRect(0, 0, 1920, 1080);
  fx.globalCompositeOperation = 'lighter';
  const nEmb = Math.floor(150 * emb);
  for (let i = 0; i < nEmb; i++) {
    const r1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
    const r2 = Math.abs(Math.sin(i * 78.233) * 12345.678 % 1);
    const r3 = Math.abs(Math.sin(i * 3.17) * 9876.5 % 1);
    const life = 3 + r3 * 3;
    const age = ((t + r1 * life) % life) / life;
    const x = (r2 * 2200 - 140) + Math.sin(t * 0.8 + i) * 30 + age * 110;
    const y = 1100 - age * (680 + r1 * 480);
    const a = Math.sin(age * Math.PI) * (0.58 + 0.42 * Math.sin(t * 8.5 + i));
    const s = 1 + r3 * 2.4;
    fx.fillStyle = cold ? `rgba(165,200,255,${a * 0.65})` : `rgba(255,${(155 + r1 * 80) | 0},65,${a})`;
    fx.beginPath(); fx.arc(x, y, s, 0, 6.283); fx.fill();
    fx.fillStyle = cold ? `rgba(110,155,245,${a * 0.11})` : `rgba(255,140,40,${a * 0.14})`;
    fx.beginPath(); fx.arc(x, y, s * 4.8, 0, 6.283); fx.fill();
  }
  fx.globalCompositeOperation = 'source-over';
  const nDust = Math.floor(13 * dust);
  for (let i = 0; i < nDust; i++) {
    const r1 = Math.abs(Math.sin(i * 5.13) * 999.1 % 1);
    const r2 = Math.abs(Math.sin(i * 7.77) * 777.7 % 1);
    const x = ((r1 * 2400 + t * (28 + r2 * 45)) % 2400) - 240;
    const y = 560 + r2 * 500;
    const R = 210 + r1 * 290;
    const g = fx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, cold ? 'rgba(130,150,180,0.09)' : 'rgba(205,165,115,0.11)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    fx.fillStyle = g;
    fx.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
}

// Deterministic film grain (seeded PRNG, identical across workers!)
const gc = document.getElementById('grain'), gx = gc.getContext('2d');
const gim = gx.createImageData(1040, 1200);
let gSeed = 1337;
for (let i = 0; i < gim.data.length; i += 4) {
  gSeed = (gSeed * 16807) % 2147483647;
  const v = (gSeed / 2147483647) * 255;
  gim.data[i] = gim.data[i + 1] = gim.data[i + 2] = v;
  gim.data[i + 3] = 255;
}
gx.putImageData(gim, 0, 0);

const turbOff = document.getElementById('toff');
const flashEl = document.getElementById('flash');
const blackEl = document.getElementById('black');

window.renderFrame = function (t) {
  let st = { shake: 0, flash: 0, emb: 0, dust: 0, black: 0 };
  let any = false;
  for (const sc of SC) {
    const on = t >= sc.cfg.t0 && t < sc.cfg.t1;
    sc.style.display = on ? 'block' : 'none';
    if (on) {
      st = sc.update(t);
      any = true;
    }
  }
  if (!any) return false;

  turbOff.setAttribute('dx', (t * 36 % 2000).toFixed(1));
  turbOff.setAttribute('dy', (t * 22 % 2000).toFixed(1));
  const sx = Math.sin(t * 69) * (st.shake || 0);
  const sy = Math.cos(t * 57) * (st.shake || 0);
  stage.style.transform = `translate(${sx}px,${sy}px) scale(1.028)`;
  drawFx(t, st.emb || 0, st.dust || 0, st.cold);
  flashEl.style.opacity = clamp(st.flash || 0, 0, 1);
  flashEl.style.background = st.cold ? '#d8e9ff' : '#fff5dc';
  blackEl.style.opacity = clamp(st.black || 0, 0, 1);
  gc.style.transform = `translate(${(Math.sin(t * 89) * 48) | 0}px,${(Math.cos(t * 41) * 48) | 0}px)`;
  return true;
};

// Preload all background images as well as <img> elements before setting READY
const bgUrls = [
  'img/bg_villa_dusk.jpg', 'img/bg_bocchus_tent.jpg', 'img/bg_march_rome.jpg',
  'img/bg_carthage_ruins.jpg', 'img/bg_colline_gate.jpg', 'img/bg_proscription_forum.jpg',
  'img/bg_rubicon_epilogue.jpg'
];
window.READY = false;
Promise.all([
  ...[...document.images].map(i => i.complete ? 1 : new Promise(r => { i.onload = i.onerror = r; })),
  ...bgUrls.map(u => new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = u; }))
]).then(() => { window.READY = true; });
