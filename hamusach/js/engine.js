{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const C = G.courses, L = G.lessons;
L.sort((a, b) => a.num - b.num);
const course = id => C.find(c => c.id === id);
const lessonsOf = cid => L.filter(l => l.course === cid);
const lesson = id => L.find(l => l.id === id);

/* ---------- progress: saved in this browser at once, and in Arad's account when db is available ---------- */
const KEY = 'hamusach-v1';
let P = {stars:{}, solved:{}, best:{}, seen:{}, drafts:{}, last:null};
try { Object.assign(P, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
let db = null, uid = null, timer = null, writing = false;
const dirty = {p:false, d:false};
function setSync(on, msg){
  const s = $('#sync'); if (!s) return;
  s.classList.toggle('on', on);
  $('span', s).textContent = msg || (on ? 'נשמר בחשבון' : 'נשמר במכשיר הזה');
}
function save(kind = 'p'){
  try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {}
  dirty[kind] = true; clearTimeout(timer); timer = setTimeout(flush, 1200);
}
async function flush(){
  if (!db || !uid || writing) return;
  writing = true;
  try {
    if (dirty.p) { dirty.p = false; const {drafts, ...rest} = P; await db.doc(`data/users/${uid}/progress`).set(rest); }
    if (dirty.d) { dirty.d = false; await db.doc(`data/users/${uid}/drafts`).set({d: P.drafts}); }
    setSync(true);
  } catch (e) { setSync(false, 'שמירה בחשבון נכשלה – נשמר במכשיר'); }
  writing = false;
  if (dirty.p || dirty.d) timer = setTimeout(flush, 1500);
}
const lowBetter = k => k.endsWith('-time');
function mergeRemote(r, d){
  if (r) {
    for (const k of ['stars','solved','seen']) P[k] = {...(r[k] || {}), ...P[k]};
    for (const [k, v] of Object.entries(r.best || {})) {
      const m = P.best[k];
      P.best[k] = m == null ? v : (lowBetter(k) ? Math.min(m, v) : Math.max(m, v));
    }
    if (!P.last && r.last) P.last = r.last;
  }
  if (d && d.d) P.drafts = {...P.drafts, ...d.d};
}
async function connect(){
  if (!window.claude || !window.claude.use) return;
  const [d, u] = await Promise.all([claude.use('db'), claude.use('user')]);
  if (!d || !u) return;
  const id = await u.id();
  if (!id) return;
  db = d; uid = id;
  const [a, b] = await Promise.all([db.doc(`data/users/${uid}/progress`).get(), db.doc(`data/users/${uid}/drafts`).get()]);
  mergeRemote(a.exists ? a.data() : null, b.exists ? b.data() : null);
  setSync(true);
  save('p'); save('d');
  render();
}
let downloads = null;
if (window.claude && window.claude.use) claude.use('downloads').then(x => { downloads = x; }).catch(() => {});

/* ---------- calculator for the scratchpad ---------- */
const F = {
  sqrt:Math.sqrt, abs:Math.abs, ln:Math.log, log:x => Math.log10(x), exp:Math.exp,
  sin:Math.sin, cos:Math.cos, tan:Math.tan, floor:Math.floor, ceil:Math.ceil, min:Math.min, max:Math.max,
  round:(x, d = 0) => Math.round(x * 10 ** d) / 10 ** d,
  sum:(...a) => a.reduce((x, y) => x + y, 0),
  mean:(...a) => F.sum(...a) / a.length,
  variance:(...a) => { const m = F.mean(...a); return F.sum(...a.map(x => (x - m) ** 2)) / a.length; },
  sd:(...a) => Math.sqrt(F.variance(...a)),
  sds:(...a) => { const m = F.mean(...a); return Math.sqrt(F.sum(...a.map(x => (x - m) ** 2)) / (a.length - 1)); },
  fact:n => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; },
  C:(n, k) => F.fact(n) / (F.fact(k) * F.fact(n - k))
};
function evalExpr(src, vars){
  const t = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-zA-Z_]\w*|\*\*|[-+*/^%(),√!]|\S/g) || [];
  let i = 0;
  const peek = () => t[i], next = () => t[i++];
  const expr = () => { let v = term(); while (peek() === '+' || peek() === '-') { const o = next(), r = term(); v = o === '+' ? v + r : v - r; } return v; };
  const term = () => { let v = unary(); while (peek() === '*' || peek() === '/' || peek() === '%') { const o = next(), r = unary(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; };
  const unary = () => { if (peek() === '-') { next(); return -unary(); } if (peek() === '+') { next(); return unary(); } if (peek() === '√') { next(); return Math.sqrt(unary()); } return power(); };
  const power = () => { const b = post(); if (peek() === '^' || peek() === '**') { next(); return b ** unary(); } return b; };
  const post = () => { let v = atom(); while (peek() === '!') { next(); v = F.fact(v); } return v; };
  const atom = () => {
    const k = next();
    if (k === undefined) throw 0;
    if (/^[\d.]/.test(k)) return parseFloat(k);
    if (k === '(') { const v = expr(); if (next() !== ')') throw 0; return v; }
    if (/^[a-zA-Z_]/.test(k)) {
      if (peek() === '(') {
        next(); const args = [];
        if (peek() !== ')') { args.push(expr()); while (peek() === ',') { next(); args.push(expr()); } }
        if (next() !== ')' || !F[k]) throw 0;
        return F[k](...args);
      }
      if (k in vars) return vars[k];
    }
    throw 0;
  };
  const v = expr();
  if (i < t.length) throw 0;
  return v;
}
const fmt = v => (Math.abs(v) >= 1e12 || (Math.abs(v) < 1e-6 && v !== 0)) ? v.toExponential(4) : String(Math.round(v * 1e6) / 1e6);
function calcLines(text){
  const vars = {pi:Math.PI, e:Math.E};
  return text.split('\n').map(line => {
    let s = line.replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/[−–]/g, '-').replace(/=\s*$/, '');
    let name = null;
    const m = s.match(/^\s*([a-zA-Z_]\w*)\s*=\s*(.+)$/);
    if (m) { name = m[1]; s = m[2]; } else { const k = s.lastIndexOf(':'); if (k >= 0) s = s.slice(k + 1); }
    if (!/\d|pi|ans|[a-zA-Z_]\w*/.test(s) || (!name && /^\s*-?[\d.]+\s*$/.test(s))) return '';
    try { const v = evalExpr(s, vars); if (!isFinite(v)) return ''; if (name) vars[name] = v; vars.ans = v; return '= ' + fmt(v); } catch (e) { return ''; }
  }).join('\n');
}
const pad = (id, open) => `<details class="pad"${open ? ' open' : ''}><summary>טיוטה + מחשבון</summary><div class="in"><textarea data-pad="${esc(id)}" rows="5" spellcheck="false" aria-label="טיוטה" placeholder="כתוב חישוב, למשל 58+60+62 או mean(58,60,62)&#10;משתנים: a = 3*4 ואז a/2"></textarea><div class="res" aria-live="polite"></div></div><div class="tip">כל שורה עם חשבון מחושבת מיד. יש sqrt, ^, mean, sd, sum. הטיוטה נשמרת.</div></details>`;
function fillPads(root){
  for (const ta of $$('textarea[data-pad]', root)) {
    ta.value = P.drafts[ta.dataset.pad] || '';
    if (ta.value) ta.closest('details').open = true;
    padCalc(ta);
  }
}
function padCalc(ta){
  const res = ta.nextElementSibling;
  res.textContent = calcLines(ta.value);
  ta.rows = Math.max(5, ta.value.split('\n').length + 1);
}

/* ---------- figures: every graph is an svg drawn at its real size, redrawn on resize ---------- */
const figRO = new ResizeObserver(es => { for (const e of es) e.target._draw && e.target._draw(false); });
function mountFig(el, fn){
  el._draw = anim => {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" direction="ltr" role="img">${fn(W, H)}</svg>`;
    if (!anim) $$('.new', el).forEach(n => n.classList.remove('new'));
  };
  figRO.observe(el);
  el._draw(true);
}
const starSvg = on => `<svg class="star${on ? ' on' : ''}" viewBox="0 0 24 24" aria-label="${on ? 'כוכב' : 'בלי כוכב'}"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z"/></svg>`;

/* ---------- state ---------- */
const TABS = [['sum','סיכומים'],['lab','מעבדה'],['words','מילון מושגים'],['files','חומרים להורדה'],['games','משחקי למידה'],['drill','תרגול']];
const sel = {};      // chosen lesson per course ('all' or lesson id)
const XS = {};       // explainer state per lesson
const LS = {};       // lab simulator state per lesson
const DS = {};       // practice state per exercise
const EX = {};       // exercise key -> {l, e}
const GS = {mode:'flash'};
let view = {c:null, tab:'sum'};

function parseHash(){
  const h = decodeURIComponent(location.hash.slice(1));
  const [c, t] = h.split('-');
  if (course(c)) view = {c, tab: TABS.some(x => x[0] === t) ? t : 'sum'};
  else view = {c:null, tab:'sum'};
}

/* ---------- top bar ---------- */
function renderTop(){
  const cur = view.c ? course(view.c) : null;
  document.documentElement.style.setProperty('--c', cur ? cur.color : 'var(--orange)');
  $('#tabs').innerHTML = `<a href="#home"${!cur ? ' aria-current="page"' : ''}>בית</a>` +
    C.map(c => `<a href="#${c.id}" style="--k:${c.color}"${cur && cur.id === c.id ? ' aria-current="page"' : ''}><i></i>${esc(c.name)}</a>`).join('');
  const a = $('#tabs [aria-current]'); if (a) a.scrollIntoView({block:'nearest', inline:'nearest'});
}

/* ---------- home ---------- */
function allTasks(){ return L.flatMap(l => (l.lab ? l.lab.tasks.map(t => l.id + '-' + t.id) : [])); }
function allEx(){ return L.flatMap(l => (l.practice || []).map(e => l.id + '-' + e.id)); }
function renderHome(){
  const tasks = allTasks(), ex = allEx();
  const stars = tasks.filter(k => P.stars[k]).length, solved = ex.filter(k => P.solved[k]).length;
  const last = P.last && course(P.last.c) ? P.last : null;
  const newest = L.filter(l => !l.demo).slice(-4).reverse();
  return `<section class="hero"><div class="wrap hero-grid">
  <div>
    <h1>המוסך<span>.</span></h1>
    <p class="sub">מרכז הלמידה של ארד. הנדסת תעשייה וניהול בשנקר, שנה ב'. כל קורס הוא מגירה.</p>
    <div class="chest" role="list">
      ${C.map(c => {
        const ls = lessonsOf(c.id), real = ls.filter(l => !l.demo).length;
        const t = ls.flatMap(l => l.lab ? l.lab.tasks.map(x => l.id + '-' + x.id) : []);
        const got = t.filter(k => P.stars[k]).length;
        return `<a class="drawer" role="listitem" href="#${c.id}" style="--k:${c.color};text-decoration:none"><span class="plate"></span><span class="nm">${esc(c.name)}<span class="meta">${real ? real + ' שיעורים' : 'מחכה לחומר'}${t.length ? ` · ${got}/${t.length} כוכבים במעבדה` : ''}</span></span><span class="handle" aria-hidden="true"></span></a>`;
      }).join('')}
    </div>
    <div class="wheels" aria-hidden="true"><i></i><i></i></div>
  </div>
  <aside class="panel">
    <h2>לוח העבודה</h2>
    <div class="stat-row">
      <div class="stat"><b>${stars}</b><span>כוכבים במעבדה</span></div>
      <div class="stat"><b>${solved}</b><span>תרגילים שנפתרו</span></div>
      <div class="stat"><b>${L.filter(l => !l.demo).length}</b><span>שיעורים באתר</span></div>
    </div>
    ${last ? `<a class="cont" href="#${last.c}-${last.tab}">להמשיך מאיפה שעצרת<small>${esc(course(last.c).name)}, ${esc((TABS.find(t => t[0] === last.tab) || TABS[0])[1])}</small></a>`
           : `<a class="cont" href="#stats-lab">להתחיל בשיעור ההדגמה<small>סטטיסטיקה: הקפות באופנוע שטח</small></a>`}
    <ul class="howto">
      ${newest.length ? newest.map(l => `<li><b>${esc(course(l.course).name)}</b>, שיעור ${l.num}: ${esc(l.title)}</li>`).join('') :
      `<li><b>איך זה עובד:</b> שולחים לי חומר של שיעור (מצגת, PDF, Word או צילום), ואני מוסיף למגירה של הקורס את החבילה המלאה.</li>
       <li><b>בכל שיעור:</b> סיכום PDF, סרטון ואינפוגרפיקה, מילון, הסבר מונפש, מעבדה עם 4 משימות, משחקים ותרגול.</li>
       <li><b>ההתקדמות</b> (כוכבים, שיאים, טיוטות) נשמרת בחשבון שלך וממשיכה בכל מכשיר.</li>`}
    </ul>
  </aside>
  </div></section>`;
}

/* ---------- course shell ---------- */
function lessonChips(c, ls, allowAll){
  let s = sel[c.id];
  if (!allowAll && (!s || s === 'all')) s = ls.length ? ls[ls.length - 1].id : null;
  if (allowAll && !s) s = 'all';
  const chips = (allowAll ? [['all','כל השיעורים']] : []).concat(ls.map(l => [l.id, `שיעור ${l.num}${l.demo ? ' (הדגמה)' : ''}`]));
  return {s, html: ls.length > 1 || allowAll ? `<div class="lsel"><span>שיעור:</span>${chips.map(([id, t]) => `<button class="chip" data-lsel="${id}" aria-pressed="${id === s}">${esc(t)}</button>`).join('')}</div>` : ''};
}
function renderCourse(){
  const c = course(view.c), ls = lessonsOf(c.id);
  const tabs = TABS.filter(t => t[0] !== 'drill' || c.drill);
  if (!tabs.some(t => t[0] === view.tab)) view.tab = 'sum';
  P.last = {c:c.id, tab:view.tab}; save('p');
  const real = ls.filter(l => !l.demo).length;
  let body;
  if (!ls.length) body = `<div class="card empty"><b>המגירה עוד ריקה</b>שלח לי את החומר של השיעור הראשון ב${esc(c.name)}, ואבנה כאן סיכום, מעבדה, מילון, משחקים ${c.drill ? 'ותרגול' : ''}.</div>`;
  else body = ({sum:tabSum, lab:tabLab, words:tabWords, files:tabFiles, games:tabGames, drill:tabDrill})[view.tab](c, ls);
  return `<section class="cbar"><div class="wrap">
    <h1>${esc(c.name)}</h1>
    <p class="sub">${real ? real + ' שיעורים' : 'עוד לא הגיע חומר'}${ls.some(l => l.demo) ? ' · כולל שיעור הדגמה' : ''}</p>
    <nav class="ctabs" aria-label="חלקי הקורס">${tabs.map(([k, t]) => `<a href="#${c.id}-${k}"${k === view.tab ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
  </div></section>
  <section class="main"><div class="wrap" id="cbody">${body}</div></section>`;
}
const demoNote = l => l.demo ? `<div class="demo"><span class="add">✱ תוספת שלי</span> שיעור הדגמה שבניתי כדי שתראה איך כל חלק עובד. הוא לא מהחומר שלך, ואמחק אותו כשיגיע השיעור האמיתי.</div>` : '';

/* ---------- summaries ---------- */
function tabSum(c, ls){
  const {s, html} = lessonChips(c, ls, true);
  const show = s === 'all' ? ls.slice().reverse() : ls.filter(l => l.id === s);
  return html + show.map(l => {
    const S = l.summary || {};
    return `<article class="card"><h2>שיעור ${l.num}: ${esc(l.title)}</h2>${demoNote(l)}
      ${S.cover ? `<div class="cover"><img src="${S.cover}" alt="כריכת הסיכום"><div><p>${esc(S.blurb || '')}</p><div class="row">${S.pdf ? `<button class="btn" data-dl="${S.pdf}">הורדת הסיכום (PDF)</button>` : ''}</div></div></div>` : ''}
      ${S.pages && S.pages.length ? `<h3 style="margin-top:14px">עמודי הסיכום</h3><div class="pages">${S.pages.map((p, i) => `<img src="${p}" alt="עמוד ${i + 1}" loading="lazy">`).join('')}</div>` : ''}
      ${S.video || S.info ? `<div class="grid2" style="margin-top:14px">${S.video ? `<div><h3>סרטון הסבר</h3><video src="${S.video}" controls preload="metadata" playsinline></video></div>` : ''}${S.info ? `<div class="info"><h3>אינפוגרפיקה</h3><picture><source media="(max-width:700px)" srcset="${S.info.tall}"><img src="${S.info.wide}" alt="אינפוגרפיקה של השיעור"></picture></div>` : ''}</div>` : ''}
      ${!S.cover && !S.pdf ? `<p class="empty" style="padding:8px 0;text-align:start">ה-PDF המעוצב, הסרטון והאינפוגרפיקה נוצרים עם כל שיעור אמיתי. בינתיים: כרטיסי המושגים.</p>` : ''}
      <div class="grid2" style="margin-top:10px">${(l.concepts || []).map((k, i) => `<div class="concept"><h4>${k.t}${k.ab ? ` <span class="term"><span class="ab">${k.ab}</span></span>` : ''}</h4>
        <p>${k.def}</p>${k.f ? `<div class="formula">${k.f}</div>` : ''}
        ${k.note ? `<p class="best"><span class="add">✱ תוספת שלי</span> ${k.note}</p>` : ''}
        <div class="ex"><b>דוגמה:</b> ${k.ex}</div>
        ${(k.qs || []).map((q, j) => `<div style="margin-top:10px"><b>שאלה ${j + 1}.</b> ${q.q}<details class="sol"><summary>פתרון</summary>${q.a}</details>${pad(`${l.id}-c${i}-q${j}`)}</div>`).join('')}
      </div>`).join('')}</div>
    </article>`;
  }).join('');
}

/* ---------- glossary ---------- */
let wq = '';
function tabWords(c, ls){
  const {html} = lessonChips(c, ls, true);
  return html + `<input class="search" id="wsearch" type="search" placeholder="חיפוש מושג..." value="${esc(wq)}" aria-label="חיפוש מושג"><div class="terms" id="terms">${termsHtml(c, ls)}</div>`;
}
function termsHtml(c, ls){
  const s = sel[c.id] || 'all';
  const q = wq.trim();
  const items = ls.filter(l => s === 'all' || l.id === s).flatMap(l => (l.terms || []).map(t => ({...t, l})))
    .filter(t => !q || (t.t + ' ' + (t.ab || '') + ' ' + t.d).includes(q));
  return items.length ? items.map(t => `<div class="term"><b>${t.t}</b>${t.ab ? `<span class="ab">${t.ab}</span>` : ''}<p>${t.d}</p>${t.f ? `<div class="formula">${t.f}</div>` : ''}<small>שיעור ${t.l.num}</small></div>`).join('')
    : `<p class="empty">לא נמצא מושג כזה.</p>`;
}

/* ---------- downloads ---------- */
function tabFiles(c, ls){
  const {s, html} = lessonChips(c, ls, true);
  const show = s === 'all' ? ls : ls.filter(l => l.id === s);
  const rows = show.flatMap(l => (l.files || []).map(f => ({...f, l})));
  return html + `<div class="card">${rows.length ? `<table style="width:100%;border-collapse:collapse">${rows.map(f => `<tr style="border-bottom:1px solid var(--line)"><td style="padding:10px 4px">שיעור ${f.l.num}</td><td style="padding:10px 4px"><b>${esc(f.name)}</b></td><td style="padding:10px 4px;text-align:end"><button class="btn" data-dl="${f.href}">הורדה</button></td></tr>`).join('')}</table>`
    : `<p class="empty"><b>אין עדיין קבצים</b>עם כל שיעור יופיעו כאן: סיכום PDF, אינפוגרפיקה (טלפון ומחשב), הסרטון והחומר המקורי ששלחת.</p>`}</div>`;
}
async function download(href, btn){
  const name = href.split('/').pop();
  try {
    const blob = await (await fetch(href)).blob();
    if (downloads) { await downloads.save({filename:name, data:blob}); return; }
    throw {code:'unavailable'};
  } catch (e) {
    if (e && e.code === 'declined') return;
    btn.insertAdjacentHTML('afterend', ` <a href="${href}" target="_blank" rel="noopener">פתיחת הקובץ</a>`);
  }
}

/* ---------- lab: animated explainer + simulator ---------- */
function tabLab(c, ls){
  const {s, html} = lessonChips(c, ls, false);
  const l = lesson(s);
  if (!l) return html;
  return html + demoNote(l) + (l.explainer ? `<article class="card" id="xp"></article>` : '') + (l.lab ? `<article class="card" id="lab"></article>` : '') +
    (!l.explainer && !l.lab ? `<p class="empty">לשיעור הזה אין מעבדה.</p>` : '');
}
function mountLab(){
  const c = course(view.c), ls = lessonsOf(c.id);
  const l = lesson(lessonChips(c, ls, false).s);
  if (!l) return;
  if (l.explainer) drawXP(l);
  if (l.lab) drawLab(l);
}
function drawXP(l){
  const X = l.explainer, st = XS[l.id] || (XS[l.id] = {i:0, ans:{}, vals:{}});
  const step = X.steps[st.i];
  for (const k of step.controls || []) if (st.vals[k.id] == null) st.vals[k.id] = k.val;
  const g = step.guess, answered = !g || st.ans[st.i] != null;
  const box = $('#xp');
  box.innerHTML = `<h2>הסבר מונפש: ${X.title}</h2>
  <div class="steps" role="tablist">${X.steps.map((s, i) => `<button data-xs="${i}" class="${P.seen[l.id + '-x' + i] ? 'done' : ''}" ${i === st.i ? 'aria-current="step"' : ''} aria-label="צעד ${i + 1}">${i + 1}</button>`).join('')}</div>
  <div class="xp"><div class="fig" id="xfig" style="min-height:340px"></div>
  <div><h3>${step.title}</h3><p>${step.text}</p>
    ${g ? `<div class="guess"><b>נחש לפני שמראים:</b> ${g.q}<div class="opts">${g.opts.map((o, i) => `<button data-xg="${i}" ${answered ? 'disabled' : ''} class="${answered ? (i === g.a ? 'right' : i === st.ans[st.i] ? 'wrong' : '') : ''}">${o}</button>`).join('')}</div>${answered ? `<p class="fb ${st.ans[st.i] === g.a ? 'ok' : 'no'}">${st.ans[st.i] === g.a ? 'בול.' : 'לא בדיוק.'} ${g.why}</p>` : ''}</div>` : ''}
    ${(step.controls || []).map(k => `<div class="ctl"><label for="xc-${k.id}">${k.label}<output id="xo-${k.id}">${st.vals[k.id]}</output></label><input type="range" id="xc-${k.id}" data-xc="${k.id}" min="${k.min}" max="${k.max}" step="${k.step}" value="${st.vals[k.id]}"></div>`).join('')}
    <div class="row" style="margin-top:12px"><button class="btn ghost" data-xn="-1" ${st.i === 0 ? 'disabled' : ''}>הקודם</button><button class="btn" data-xn="1" ${st.i === X.steps.length - 1 || !answered ? 'disabled' : ''}>הצעד הבא</button></div>
  </div></div>`;
  if (answered) { P.seen[l.id + '-x' + st.i] = 1; save('p'); }
  mountFig($('#xfig'), (W, H) => step.draw(W, H, {...st.vals, reveal:answered}));
}
function drawLab(l){
  const B = l.lab, sim = B.sim;
  const st = LS[l.id] || (LS[l.id] = {vals:{...sim.init}, fb:{}, hint:{}});
  const done = B.tasks.map(t => !!P.stars[l.id + '-' + t.id]);
  const box = $('#lab');
  box.innerHTML = `<h2>מעבדה: ${B.title}</h2><p class="story">${B.story}</p>
  <div class="lab"><div>
    <div class="fig" id="lfig" style="min-height:320px"></div>
    <div class="readouts" id="lread"></div>
    ${sim.controls.map(k => `<div class="ctl"><label for="lc-${k.id}">${k.label}<output id="lo-${k.id}">${st.vals[k.id]}</output></label><input type="range" id="lc-${k.id}" data-lc="${k.id}" min="${k.min}" max="${k.max}" step="${k.step}" value="${st.vals[k.id]}"></div>`).join('')}
    <div class="row">${(sim.actions || []).map((a, i) => `<button class="btn ghost" data-la="${i}">${a.label}</button>`).join('')}<button class="btn ghost" data-la="reset">איפוס</button></div>
  </div>
  <div><h3>משימות</h3>${B.tasks.map((t, i) => {
    const open = i === 0 || done[i - 1], k = l.id + '-' + t.id, fb = st.fb[t.id];
    return `<div class="task${open ? '' : ' locked'}"><h4><span>משימה ${i + 1}</span>${starSvg(done[i])}</h4>
      ${open ? `<p>${t.q}</p>
      ${t.type === 'num' ? `<div class="ans"><input id="ta-${t.id}" inputmode="decimal" placeholder="התשובה" aria-label="תשובה למשימה ${i + 1}"><button class="btn" data-lt="${t.id}">בדיקה</button><button class="btn ghost" data-lh="${t.id}">רמז</button></div>`
        : `<div class="ans"><button class="btn" data-lt="${t.id}">בדוק את הסימולטור</button><button class="btn ghost" data-lh="${t.id}">רמז</button></div>`}
      ${fb ? `<p class="fb ${fb.ok ? 'ok' : 'no'}">${fb.msg}</p>` : ''}
      ${st.hint[t.id] ? `<div class="hint">${t.hint}</div>` : ''}
      ${pad(k)}` : `<p>נפתחת אחרי משימה ${i}.</p>`}
    </div>`;
  }).join('')}
  ${done.every(Boolean) ? `<div class="learned"><h3>מה למדתי</h3><ul>${B.tasks.map(t => `<li>${t.learn}</li>`).join('')}</ul></div>` : ''}
  </div></div>`;
  mountFig($('#lfig'), (W, H) => sim.draw(W, H, st.vals));
  labRead(l);
  fillPads(box);
}
function labRead(l){
  const st = LS[l.id];
  $('#lread').innerHTML = l.lab.sim.readouts(st.vals).map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  for (const k of l.lab.sim.controls) { const o = $('#lo-' + k.id), r = $('#lc-' + k.id); if (o) o.textContent = st.vals[k.id]; if (r) r.value = st.vals[k.id]; }
}
const near = (a, b, tol) => Math.abs(a - b) <= (tol ?? 1e-6) + 1e-9;
const num = s => parseFloat(String(s).replace(',', '.').replace(/[−–]/g, '-'));
function checkTask(l, id){
  const t = l.lab.tasks.find(x => x.id === id), st = LS[l.id];
  let ok, msg;
  if (t.type === 'num') {
    const v = num($('#ta-' + id).value);
    ok = isFinite(v) && near(v, t.ans, t.tol);
    msg = ok ? 'נכון! קיבלת כוכב.' : !isFinite(v) ? 'כתוב מספר.' : (t.miss ? t.miss(v) : 'עוד לא. נסה שוב, ואפשר להיעזר ברמז.');
  } else {
    const r = t.check(st.vals);
    ok = r === true; msg = ok ? 'הסימולטור עומד בתנאי. כוכב!' : (typeof r === 'string' ? r : 'עוד לא עומד בתנאי. המשך לכוון.');
  }
  st.fb[id] = {ok, msg};
  if (ok) { P.stars[l.id + '-' + id] = 1; save('p'); }
  drawLab(l);
}

/* ---------- practice: step by step ---------- */
function tabDrill(c, ls){
  const {s, html} = lessonChips(c, ls, true);
  const show = (s === 'all' ? ls : ls.filter(l => l.id === s)).filter(l => (l.practice || []).length);
  return html + (show.length ? show.map(l => `<h2 style="margin:6px 0 12px">שיעור ${l.num}: ${esc(l.title)}</h2>${demoNote(l)}` + l.practice.map(e => `<article class="card" id="ex-${l.id}-${e.id}">${exHtml(l, e)}</article>`).join('')).join('')
    : `<p class="card empty"><b>אין עדיין תרגילים</b>תרגילים יגיעו עם החומר של כל שיעור.</p>`);
}
function exHtml(l, e){
  const k = l.id + '-' + e.id, st = DS[k] || (DS[k] = {i:0, wrong:0, show:false, fb:''});
  EX[k] = {l, e};
  const solved = !!P.solved[k];
  const full = st.show || solved;
  const i = full ? e.steps.length : st.i;
  return `<h3 class="row" style="justify-content:space-between">תרגיל ${esc(e.id.replace('e', ''))}${solved ? ' <span class="lbl" style="background:var(--ok)">נפתר</span>' : ''}</h3>
  <p>${e.q}</p>
  ${e.steps.map((s, j) => j > i ? '' : `<div class="pstep ${j < i ? 'done' : 'cur'}"><b>שלב ${j + 1}.</b> ${s.p}
    ${j < i ? `<div><b dir="ltr">= ${s.ans}${s.unit ? ' ' + s.unit : ''}</b></div><div class="exp">${s.exp}</div>`
    : `<div class="ans"><input id="pa-${k}" inputmode="decimal" placeholder="התשובה לשלב" aria-label="תשובה לשלב ${j + 1}"><button class="btn" data-pc="${k}">בדיקה</button></div>
       ${st.fb ? `<p class="fb no">${st.fb}</p>` : ''}
       ${st.wrong >= 2 && s.hint ? `<div class="hint">רמז: ${s.hint}</div>` : ''}
       ${st.wrong >= 3 ? `<button class="btn ghost" data-ps="${k}" style="margin-top:8px">הראה פתרון מלא</button>` : ''}`}
  </div>`).join('')}
  ${full ? `<p class="fb ok">${solved && !st.show ? 'פתרת לבד. כל הכבוד.' : 'זה הפתרון המלא. נסה תרגיל דומה כדי לוודא שזה נכנס.'}</p>` : ''}
  ${pad(k + '-pad')}`;
}
function checkEx(k){
  const {l, e} = EX[k], st = DS[k];
  const s = e.steps[st.i], v = num($('#pa-' + CSS.escape(k)).value);
  if (isFinite(v) && near(v, s.ans, s.tol)) {
    st.i++; st.wrong = 0; st.fb = '';
    if (st.i >= e.steps.length) { P.solved[k] = 1; save('p'); }
  } else { st.wrong++; st.fb = !isFinite(v) ? 'כתוב מספר.' : st.wrong >= 3 ? 'נתקעת? אפשר לראות פתרון מלא עם הסבר לכל שלב.' : 'לא בדיוק. בדוק את החישוב בטיוטה ונסה שוב.'; }
  redrawEx(l, e);
}
function redrawEx(l, e){
  const box = $('#ex-' + CSS.escape(l.id + '-' + e.id));
  box.innerHTML = exHtml(l, e); fillPads(box);
  const inp = $('input', box); if (inp) inp.focus({preventScroll:true});
}

/* ---------- games ---------- */
const GAMES = [['flash','כרטיסיות'],['quiz','חידון'],['match','התאמת מושגים'],['tf','נכון / לא נכון']];
function pool(c, ls){
  const s = sel[c.id] || 'all';
  const use = ls.filter(l => s === 'all' || l.id === s);
  return {s, terms: use.flatMap(l => l.terms || []), tf: use.flatMap(l => l.tf || []), quiz: use.flatMap(l => l.quiz || [])};
}
function tabGames(c, ls){
  const {html} = lessonChips(c, ls, true);
  return html + `<div class="gpick">${GAMES.map(([k, t]) => `<button data-gm="${k}" aria-pressed="${GS.mode === k}">${t}</button>`).join('')}</div><article class="card" id="game"></article>`;
}
function newGame(){
  const c = course(view.c), p = pool(c, lessonsOf(c.id));
  const g = {mode:GS.mode, scope:c.id + '-' + p.s};
  if (g.mode === 'flash') Object.assign(g, {cards:shuffle(p.terms), i:0, flip:false, known:0});
  if (g.mode === 'quiz') {
    const fromTerms = shuffle(p.terms).map(t => { const o = shuffle([t, ...shuffle(p.terms.filter(x => x !== t)).slice(0, 3)]); return {q:`איזה מושג מתאים להסבר: "${t.d}"`, opts:o.map(x => x.t), a:o.indexOf(t)}; });
    Object.assign(g, {qs:shuffle([...p.quiz, ...fromTerms]).slice(0, 8), i:0, score:0, picked:null});
  }
  if (g.mode === 'match') { const ts = shuffle(p.terms).slice(0, 5); Object.assign(g, {ts, ds:shuffle(ts), pick:null, gone:{}, miss:0, t0:0, end:0}); }
  if (g.mode === 'tf') {
    const gen = p.terms.map(t => { if (Math.random() < .5) return {s:`${t.t}: ${t.d}`, v:true, why:'זו ההגדרה הנכונה.'}; const o = shuffle(p.terms.filter(x => x !== t))[0]; return o ? {s:`${t.t}: ${o.d}`, v:false, why:`זה ההסבר של "${o.t}".`} : null; }).filter(Boolean);
    Object.assign(g, {qs:shuffle([...p.tf, ...gen]).slice(0, 8), i:0, score:0, picked:null});
  }
  g.size = p.terms.length;
  GS.g = g;
}
function bestLine(key, low){ const b = P.best[key]; return b == null ? '' : `<p class="best">השיא שלך: ${low ? b.toFixed(1) + ' שניות' : b}</p>`; }
function setBest(key, v, low){ const b = P.best[key]; if (b == null || (low ? v < b : v > b)) { P.best[key] = v; save('p'); return true; } return false; }
function drawGame(){
  const g = GS.g, box = $('#game');
  if (!box) return;
  const need = g.mode === 'match' ? 4 : g.mode === 'flash' ? 1 : 2;
  if (g.size < need && !(g.qs && g.qs.length)) { box.innerHTML = `<p class="empty"><b>אין מספיק מושגים</b>צריך לפחות ${need} מושגים בשיעורים שנבחרו.</p>`; return; }
  const key = g.mode + '-' + g.scope;
  if (g.mode === 'flash') {
    const t = g.cards[g.i];
    box.innerHTML = `<p class="best">כרטיס ${g.i + 1} מתוך ${g.cards.length}. לחץ על הכרטיס כדי להפוך.</p>
    <button class="flash${g.flip ? ' back' : ''}" data-gf="flip">${g.flip ? `<span><b style="font-size:26px">${t.t}</b><p>${t.d}</p>${t.f ? `<div class="formula">${t.f}</div>` : ''}</span>` : `<span><b>${t.t}</b>${t.ab ? `<p dir="ltr" class="mono">${t.ab}</p>` : ''}</span>`}</button>
    <div class="row" style="margin-top:12px;justify-content:space-between"><button class="btn ghost" data-gf="prev" ${g.i ? '' : 'disabled'}>הקודם</button><span>ידעתי: ${g.known}</span><button class="btn" data-gf="know">ידעתי, הבא</button><button class="btn ghost" data-gf="next">עוד לא, הבא</button></div>`;
  }
  if (g.mode === 'quiz' || g.mode === 'tf') {
    if (g.i >= g.qs.length) {
      const rec = setBest(key, g.score);
      box.innerHTML = `<p class="score">${g.score} / ${g.qs.length}</p><p>${rec ? 'שיא חדש!' : ''}</p>${bestLine(key)}<button class="btn" data-gn>עוד סיבוב</button>`;
      return;
    }
    const q = g.qs[g.i], tf = g.mode === 'tf', opts = tf ? ['נכון', 'לא נכון'] : q.opts, a = tf ? (q.v ? 0 : 1) : q.a;
    box.innerHTML = `<div class="row" style="justify-content:space-between"><span>שאלה ${g.i + 1} מתוך ${g.qs.length}</span><span class="score">${g.score}</span></div>
    <p style="font-size:18px;margin-top:10px">${tf ? q.s : q.q}</p>
    <div class="opts">${opts.map((o, i) => `<button data-ga="${i}" ${g.picked != null ? 'disabled' : ''} class="${g.picked != null ? (i === a ? 'right' : i === g.picked ? 'wrong' : '') : ''}">${o}</button>`).join('')}</div>
    ${g.picked != null ? `${q.why ? `<p class="fb ${g.picked === a ? 'ok' : 'no'}">${q.why}</p>` : ''}<button class="btn" data-gq style="margin-top:10px">הבא</button>` : ''}
    ${bestLine(key)}`;
  }
  if (g.mode === 'match') {
    const left = g.ts.length - Object.keys(g.gone).length;
    if (!left) {
      const sec = (g.end - g.t0) / 1000 + g.miss * 2, rec = setBest(key + '-time', sec, true);
      box.innerHTML = `<p class="score">${sec.toFixed(1)} שניות</p><p>כולל 2 שניות קנס על כל טעות (${g.miss} טעויות). ${rec ? 'שיא חדש!' : ''}</p>${bestLine(key + '-time', true)}<button class="btn" data-gn>עוד סיבוב</button>`;
      return;
    }
    box.innerHTML = `<p class="best">בחר מושג ואז את ההסבר שלו. השעון מתחיל בלחיצה הראשונה.</p>
    <div class="match"><div style="display:grid;gap:8px">${g.ts.map((t, i) => `<button data-mt="${i}" class="${g.gone[i] ? 'gone' : ''}${g.pick === i ? ' sel' : ''}">${t.t}</button>`).join('')}</div>
    <div style="display:grid;gap:8px">${g.ds.map((t, i) => `<button data-md="${i}" class="${g.gone[g.ts.indexOf(t)] ? 'gone' : ''}">${t.d}</button>`).join('')}</div></div>${bestLine(key + '-time', true)}`;
  }
}

/* ---------- render + events ---------- */
function render(){
  parseHash();
  renderTop();
  const app = $('#app');
  app.innerHTML = view.c ? renderCourse() : renderHome();
  if (view.c) {
    if (view.tab === 'lab') mountLab();
    if (view.tab === 'games') { newGame(); drawGame(); }
    fillPads(app);
  }
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset, c = view.c && course(view.c);
  if (d.lsel) { sel[c.id] = d.lsel; render(); return; }
  if (d.dl) { download(d.dl, b); return; }
  const lid = c && lessonChips(c, lessonsOf(c.id), false).s, l = lid && lesson(lid);
  if (d.xs != null) { XS[l.id].i = +d.xs; drawXP(l); return; }
  if (d.xn) { XS[l.id].i += +d.xn; drawXP(l); return; }
  if (d.xg != null) { XS[l.id].ans[XS[l.id].i] = +d.xg; drawXP(l); return; }
  if (d.la) {
    const st = LS[l.id];
    if (d.la === 'reset') st.vals = {...l.lab.sim.init}; else l.lab.sim.actions[+d.la].run(st.vals);
    $('#lfig')._draw(false); labRead(l); return;
  }
  if (d.lt) { checkTask(l, d.lt); return; }
  if (d.lh) { LS[l.id].hint[d.lh] = !LS[l.id].hint[d.lh]; drawLab(l); return; }
  if (d.pc) { checkEx(d.pc); return; }
  if (d.ps) { DS[d.ps].show = true; redrawEx(EX[d.ps].l, EX[d.ps].e); return; }
  if (d.gm) { GS.mode = d.gm; $$('[data-gm]').forEach(x => x.setAttribute('aria-pressed', x === b)); newGame(); drawGame(); return; }
  const g = GS.g;
  if (d.gn != null) { newGame(); drawGame(); return; }
  if (d.gf) {
    if (d.gf === 'flip') g.flip = !g.flip;
    if (d.gf === 'prev') { g.i--; g.flip = false; }
    if (d.gf === 'know' || d.gf === 'next') { if (d.gf === 'know') g.known++; g.i = (g.i + 1) % g.cards.length; g.flip = false; }
    drawGame(); return;
  }
  if (d.ga != null) { const q = g.qs[g.i], a = g.mode === 'tf' ? (q.v ? 0 : 1) : q.a; g.picked = +d.ga; if (g.picked === a) g.score++; drawGame(); return; }
  if (d.gq != null) { g.i++; g.picked = null; drawGame(); return; }
  if (d.mt != null) { if (!g.t0) g.t0 = Date.now(); g.pick = +d.mt; drawGame(); return; }
  if (d.md != null) {
    if (g.pick == null) return;
    if (!g.t0) g.t0 = Date.now();
    if (g.ts[g.pick] === g.ds[+d.md]) { g.gone[g.pick] = 1; g.pick = null; if (Object.keys(g.gone).length === g.ts.length) g.end = Date.now(); drawGame(); }
    else { g.miss++; b.classList.add('miss'); setTimeout(() => b.classList.remove('miss'), 500); }
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.pad) { padCalc(t); P.drafts[t.dataset.pad] = t.value; save('d'); return; }
  if (t.id === 'wsearch') { wq = t.value; const c = course(view.c); $('#terms').innerHTML = termsHtml(c, lessonsOf(c.id)); return; }
  const c = view.c && course(view.c), lid = c && lessonChips(c, lessonsOf(c.id), false).s, l = lid && lesson(lid);
  if (t.dataset.xc) { const st = XS[l.id]; st.vals[t.dataset.xc] = +t.value; $('#xo-' + t.dataset.xc).textContent = t.value; $('#xfig')._draw(false); return; }
  if (t.dataset.lc) { LS[l.id].vals[t.dataset.lc] = +t.value; $('#lfig')._draw(false); labRead(l); }
});
document.addEventListener('scroll', e => { const t = e.target; if (t.dataset && t.dataset.pad) t.nextElementSibling.scrollTop = t.scrollTop; }, true);
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  const b = e.target.parentElement.querySelector('[data-lt],[data-pc]'); if (b) b.click();
});
render();
connect().catch(() => setSync(false));
}
