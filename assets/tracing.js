/* ═══════════════════════════════════════════════════
   ПРОПИСИ — движок обводки

   Как это работает:
   1. Каждый штрих из TRACE_* рисуется тремя слоями —
      тёмный контур, белое «тело», цветной след пальца.
   2. Путь заранее разбивается на точки-сэмплы
      (getPointAtLength с шагом TR_STEP).
   3. Палец двигается — ищем ближайший сэмпл в окне
      «от текущего прогресса вперёд на TR_LOOKAHEAD».
      Попал в TR_TOL — прогресс двигается («магнит»),
      не попал — просто стоит на месте. Ошибок нет.
   4. Окно поиска не даёт срезать угол или перескочить
      на другой конец буквы: вести можно только по порядку.
═══════════════════════════════════════════════════ */

var TR_STEP      = 3;   /* шаг сэмплирования пути, единицы viewBox.
                           Меньше шаг — точнее магнит, но дороже открытие
                           элемента: getPointAtLength считается на каждый шаг */
var TR_TOL       = 30;  /* допуск: насколько палец может отойти от линии */
var TR_LOOKAHEAD = 28;  /* насколько далеко вперёд «дотягивается» магнит */
var TR_DOT_GAP   = 14;  /* расстояние между точками-подсказками */
var TR_SNAP_END  = 5;   /* добить последние единицы штриха не требуем */

/* Похвала в конце — полная фраза, без обрывов.
   Своя, отдельная от snd_numok_* : те короче и остались за модулем
   «Цифры», где звучат в своём темпе. */
var TR_PRAISE = [
  { clip: 'snd_wr_ok_0', text: 'Молодец! Ты справился!' },
  { clip: 'snd_wr_ok_1', text: 'Умница! Отлично получилось!' },
  { clip: 'snd_wr_ok_2', text: 'Ура! Как красиво вышло!' },
  { clip: 'snd_wr_ok_3', text: 'Супер! Ты настоящий художник!' },
  { clip: 'snd_wr_ok_4', text: 'Здорово! У тебя получилось!' },
];

var TR = {
  set: null, idx: 0, item: null,
  svg: null, vb: null, rect: null, svgClass: '',
  strokes: [],      /* [{ d, len, samples, prog, dots }] */
  active: 0,
  progress: 0,
  drawing: false,
  done: false,
  hintRaf: null, hintT: 0, hintTimer: null,
  nextTimer: null, advTimer: null, voiceTimer: null,
  dotIdx: 0,        /* сколько точек-подсказок уже погашено */
  token: 0,         /* растёт при каждом открытии — глушит старые таймеры */
};

var SVGNS = 'http://www.w3.org/2000/svg';

function trEl(name, attrs) {
  var el = document.createElementNS(SVGNS, name);
  for (var k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}

/* innerHTML на SVG-группах есть не везде (старый Android WebView) —
   чистим узлы вручную */
function trClear(el) {
  if (!el) return;
  while (el.firstChild) el.removeChild(el.firstChild);
}

/* ── Разбор viewBox в числа ── */
function trParseVB(vb) {
  var p = vb.split(/\s+/);
  return { x: +p[0], y: +p[1], w: +p[2], h: +p[3] };
}

/* ═══════════════════════════════════════════════════
   ОТКРЫТИЕ НАБОРА / ЭЛЕМЕНТА
═══════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════
   ЭКРАН ВЫБОРА: все буквы / цифры / формы разом

   Обводка идёт по порядку сама, но малыш в любой момент может
   открыть эту сетку и ткнуть в то, что хочет написать.
   Звёздочки показывают, что уже сделано — до перезагрузки игры.
═══════════════════════════════════════════════════ */
var TR_DONE = {};   /* 'letters/3' -> true */

function trMarkDone(setId, idx) {
  TR_DONE[setId + '/' + idx] = true;
}
function trIsDone(setId, idx) {
  return TR_DONE[setId + '/' + idx] === true;
}

function trOpenPicker() {
  if (!TR.set) return;
  stopAllAudio();
  trLeave();                       /* глушим таймеры и автопереход */
  trRenderPicker();
  showScreen('screen-picker');
  /* список длинный и прокручивается — открываем всегда с начала */
  try { window.scrollTo(0, 0); } catch (e) {}
}

function trRenderPicker() {
  var set  = TR.set;
  var grid = document.getElementById('picker-grid');
  document.getElementById('picker-title').textContent = set.name;
  grid.innerHTML = '';

  /* у форм в карточке маленький рисунок, у букв и цифр — сам знак */
  var isShapes = (set.id === 'shapes');
  var usePath = isShapes || set.id === 'cursive' || set.id === 'digits';
  grid.className = 'picker-grid' + (isShapes ? ' picker-grid-wide' : '');

  set.items.forEach(function (it, i) {
    var card = document.createElement('div');
    card.className = 'picker-card' + (trIsDone(set.id, i) ? ' picker-done' : '');

    if (usePath) {
      var svg = trEl('svg', {
        'class': 'picker-shape',
        viewBox: set.vb,
        preserveAspectRatio: 'xMidYMid meet',
      });
      it.strokes.forEach(function (d) {
        svg.appendChild(trEl('path', { 'class': 'picker-shape-line' + (isShapes ? '' : ' picker-writing-line'), d: d }));
      });
      var pl = svg.querySelectorAll('.picker-shape-line');
      for (var k = 0; k < pl.length; k++) pl[k].style.stroke = it.color;
      card.appendChild(svg);
      if (set.id === 'cursive') {
        var name = document.createElement('span');
        name.className = 'picker-writing-label';
        name.textContent = it.label;
        card.setAttribute('aria-label', it.heading);
        card.appendChild(name);
      }
    } else {
      var ch = document.createElement('span');
      ch.className = 'picker-char';
      ch.textContent = it.label;
      ch.style.color = it.color;
      card.appendChild(ch);
    }

    if (trIsDone(set.id, i)) {
      var star = document.createElement('span');
      star.className = 'picker-star';
      star.textContent = '⭐';
      card.appendChild(star);
    }

    card.addEventListener('click', function () {
      stopAllAudio();
      tapSound();
      showScreen('screen-trace');
      trOpenItem(i);
      trUnlockNextSounds();
    });

    grid.appendChild(card);
  });
}

/* Фраза при входе в раздел: «Давай учиться писать!» и т.п.
   onDone — что сказать следом, когда фраза договорена. */
function trSpeakIntro(key, onDone) {
  var intro = (typeof TRACE_INTRO !== 'undefined') ? TRACE_INTRO[key] : null;
  if (!intro) { if (onDone) onDone(); return; }

  var clip = TRACE_USE_CLIPS ? intro.key : null;
  try {
    if (clip) playClip(clip, onDone, intro.say);
    else speak(intro.say, onDone);
  } catch (e) { if (onDone) onDone(); }
}

function trOpenSet(setId) {
  var set = TRACE_SETS[setId];
  if (!set) return;
  TR.set = set;
  TR.idx = 0;
  showScreen('screen-trace');

  /* Задание молчит: сначала «Учимся писать буквы», и лишь потом
     «Напиши букву А» — иначе две фразы наложатся друг на друга */
  trOpenItem(0, true);

  /* нажатие на набор — момент касания: будим похвалу и первое задание,
     они прозвучат уже из таймера */
  trUnlockNextSounds();

  var myToken = TR.token;
  trSpeakIntro(setId, function () {
    if (myToken !== TR.token) return;   /* успели уйти или пролистать */
    trSpeakItem();
  });
}

function trOpenItem(idx, silent) {
  trStopTimers();
  TR.token++;
  /* обрываем всё, что осталось от прошлого элемента — ни задание,
     ни похвала не должны звучать поверх нового задания */
  try { stopAllAudio(); } catch (e) {}

  var items = TR.set.items;
  if (idx < 0) idx = items.length - 1;
  if (idx >= items.length) idx = 0;

  TR.idx      = idx;
  TR.item     = items[idx];
  TR.active   = 0;
  TR.progress = 0;
  TR.drawing  = false;
  TR.done     = false;

  trRender();
  if (!silent) trSpeakItem();
}

/* Что прозвучит после того, как малыш допишет: похвала и следующее
   задание. Будим их файлы, пока палец на экране. */
function trUnlockNextSounds() {
  if (typeof unlockClips !== 'function') return;
  var keys = [];
  for (var i = 0; i < TR_PRAISE.length; i++) keys.push(TR_PRAISE[i].clip);

  var items = TR.set && TR.set.items;
  if (items) {
    var cur  = items[TR.idx];
    var next = items[(TR.idx + 1) % items.length];
    if (cur  && cur.clip)  keys.push(cur.clip);
    if (next && next.clip) keys.push(next.clip);
  }
  try { unlockClips(keys); } catch (e) {}
}

/* Озвучка текущего элемента: свой клип, фолбэк — синтез речи.
   Говорим сразу, без задержки: iOS разрешает звук только «по следам»
   касания, и пауза успевает съесть это разрешение. */
function trSpeakItem() {
  var it = TR.item;
  try {
    if (it.clip) playClip(it.clip, undefined, it.say);
    else if (it.say) speak(it.say);
  } catch (e) {}
}

/* ═══════════════════════════════════════════════════
   РЕНДЕР
═══════════════════════════════════════════════════ */
function trRender() {
  var it   = TR.item;
  var host = document.getElementById('trace-canvas');
  host.innerHTML = '';

  TR.vb   = trParseVB(TR.set.vb);
  TR.rect = null;   /* svg пересоздаётся — старая геометрия недействительна */

  /* у форм своя, более тонкая обводка — см. .trace-svg-thin */
  TR.svgClass = 'trace-svg' + (TR.set.id === 'shapes' ? ' trace-svg-thin' : ' trace-svg-copybook') + (TR.set.id === 'cursive' ? ' trace-svg-cursive' : '') + (TR.set.id === 'digits' ? ' trace-svg-digits' : '');

  var svg = trEl('svg', {
    'class': TR.svgClass,
    viewBox: TR.set.vb,
    preserveAspectRatio: 'xMidYMid meet',
  });
  TR.svg = svg;

  var gShadow = trEl('g', {});
  var gBody   = trEl('g', {});
  var gProg   = trEl('g', {});
  var gDots   = trEl('g', { 'class': 'tr-dots' });
  var gHand   = trEl('g', { 'class': 'tr-hand' });

  TR.strokes = [];

  it.strokes.forEach(function (d) {
    /* Тёмный контур и белое тело — отдельными слоями, чтобы
       на пересечениях штрихов не было тёмных швов */
    gShadow.appendChild(trEl('path', { 'class': 'tr-shadow', d: d }));
    gBody.appendChild(trEl('path',   { 'class': 'tr-body',   d: d }));

    var prog = trEl('path', { 'class': 'tr-prog', d: d });
    prog.style.stroke = it.color;
    gProg.appendChild(prog);

    TR.strokes.push({ d: d, el: prog, len: 0, samples: [], dots: [] });
  });

  if (TR.set.id !== 'shapes') svg.appendChild(trPaper(TR.set.id));
  svg.appendChild(gShadow);
  svg.appendChild(gBody);
  svg.appendChild(gProg);
  svg.appendChild(gDots);
  svg.appendChild(gHand);
  host.appendChild(svg);

  /* Длины и сэмплы считаем только когда пути уже в документе —
     на старых WebView getTotalLength() на detached-узле врёт */
  TR.strokes.forEach(function (s) {
    var len = 0;
    try { len = s.el.getTotalLength(); } catch (e) {}
    s.len     = len;
    s.samples = trSample(s.el, len);
    /* След пальца прячем целиком: dashoffset = длина */
    s.el.style.strokeDasharray  = len + ' ' + len;
    s.el.style.strokeDashoffset = len;
    if (TR.set.id === 'digits') s.el.style.visibility = 'hidden';
  });

  TR.gDots = gDots;
  TR.gHand = gHand;

  trBindInput(svg);
  trStartStroke(0);
  trUpdateChrome();
}

/* Путь → массив точек {x, y, l} */
function trSample(pathEl, len) {
  var out = [];
  if (!pathEl.getPointAtLength || !len) return out;
  for (var l = 0; l <= len; l += TR_STEP) {
    try {
      var p = pathEl.getPointAtLength(l);
      out.push({ x: p.x, y: p.y, l: l });
    } catch (e) { break; }
  }
  var last = out.length ? out[out.length - 1].l : 0;
  if (last < len) {
    try {
      var e2 = pathEl.getPointAtLength(len);
      out.push({ x: e2.x, y: e2.y, l: len });
    } catch (e) {}
  }
  return out;
}

/* Заголовок, счётчик, стрелки */
function trUpdateChrome() {
  var it = TR.item;
  var pre = TR.set.prefix ? TR.set.prefix + ' ' : '';
  document.getElementById('trace-title').textContent = it.heading || pre + it.label;
  document.getElementById('trace-counter').textContent =
    (TR.idx + 1) + ' / ' + TR.set.items.length;
}

/* ═══════════════════════════════════════════════════
   ШТРИХИ
═══════════════════════════════════════════════════ */
function trStartStroke(i) {
  TR.active   = i;
  TR.progress = 0;
  TR.strokeFinished = false;
  TR.drawing = false;
  trUpdateInstruction();
  trBuildDots(i);
  trStartHand();
}

/* Точки-подсказки вдоль активного штриха */
function trBuildDots(i) {
  trClear(TR.gDots);
  TR.dotIdx = 0;
  var s = TR.strokes[i];
  if (!s || !s.len) return;
  s.dots = [];

  if (TR.set.id === 'digits') {
    // All arrow tangents and hit-testing use the very same visible SVG path.
    var p0 = s.el.getPointAtLength(0);
    var start = trEl('circle', {'class':'tr-dot tr-dot-start', cx:p0.x, cy:p0.y, r:4.7});
    start.style.fill = TR.item.color;
    TR.gDots.appendChild(start);
    s.dots.push({el:start,l:0});
    var markerPoints=[p0], positions=[];
    if (s.len>20) positions.push(12);
    for (var at=44; at<s.len-9; at+=32) positions.push(at);
    if (!positions.length) positions.push(s.len*.6);
    positions.forEach(function(at,j){
      var pt=s.el.getPointAtLength(at);
      if (j>0 && markerPoints.some(function(p){return Math.hypot(p.x-pt.x,p.y-pt.y)<12;})) return;
      markerPoints.push(pt);
      var before=s.el.getPointAtLength(Math.max(0,at-2)),after=s.el.getPointAtLength(Math.min(s.len,at+2));
      var angle=Math.atan2(after.y-before.y,after.x-before.x)*180/Math.PI;
      var arrow=trEl('path',{'class':'tr-dot tr-digit-arrow', d:'M -3.4 -3.2 L 2.5 0 L -3.4 3.2',
        fill:'none',stroke:TR.item.color,'stroke-width':2.4,'stroke-linecap':'round','stroke-linejoin':'round',
        transform:'translate('+pt.x+' '+pt.y+') rotate('+angle+')','data-length':at});
      TR.gDots.appendChild(arrow);
      s.dots.push({el:arrow,l:at});
    });
    return;
  }
  var isShape = TR.set.id === 'shapes';
  var count = Math.max(1, Math.round(s.len / (isShape ? TR_DOT_GAP : 10)));
  var gap   = s.len / count;

  for (var k = 0; k <= count; k++) {
    var l = k * gap;
    var p = null;
    try { p = s.el.getPointAtLength(l); } catch (e) {}
    if (!p) continue;

    var isFirst = (k === 0);
    var dot = trEl('circle', {
      'class': 'tr-dot' + (isFirst ? ' tr-dot-start' : ''),
      cx: p.x, cy: p.y, r: isShape ? (isFirst ? 5.5 : 3.4) : (isFirst ? 3.8 : 1.65),
    });
    dot.style.fill = TR.item.color;
    TR.gDots.appendChild(dot);
    s.dots.push({ el: dot, l: l });
  }
  if (!isShape && s.len > 16) {
    var p1 = s.el.getPointAtLength(Math.min(9, s.len / 3));
    var p2 = s.el.getPointAtLength(Math.min(17, s.len * .7));
    var a = Math.atan2(p2.y - p1.y, p2.x - p1.x), ux = Math.cos(a), uy = Math.sin(a);
    var tip = trEl('path', { 'class':'tr-direction', d:'M '+(p2.x-ux*5-uy*3)+' '+(p2.y-uy*5+ux*3)+' L '+p2.x+' '+p2.y+' L '+(p2.x-ux*5+uy*3)+' '+(p2.y-uy*5-ux*3) });
    tip.style.stroke = TR.item.color;
    TR.gDots.appendChild(tip);
  }
}

/* Гасим пройденные точки.
   Точки отсортированы по длине, прогресс только растёт — поэтому
   трогаем лишь те, что погасли с прошлого раза. Перебирать все
   на каждое движение пальца слишком дорого для телефона. */
function trPaintDots() {
  var s = TR.strokes[TR.active];
  if (!s) return;
  var i = TR.dotIdx;
  while (i < s.dots.length && s.dots[i].l <= TR.progress + 1) {
    if (TR.set.id === 'digits') s.dots[i].el.classList.add('tr-dot-done');
    else s.dots[i].el.setAttribute('class', 'tr-dot tr-dot-done');
    i++;
  }
  TR.dotIdx = i;
}

function trSetProgress(len) {
  var s = TR.strokes[TR.active];
  if (!s || TR.strokeFinished) return;
  TR.progress = Math.min(len, s.len);
  s.el.style.strokeDashoffset = (s.len - TR.progress);
  if (TR.set.id === 'digits') s.el.style.visibility = TR.progress>0?'visible':'hidden';
  trPaintDots();

  if (TR.progress >= s.len - TR_SNAP_END) trFinishStroke();
}

function trFinishStroke() {
  if (TR.strokeFinished) return;
  TR.strokeFinished = true;
  var s = TR.strokes[TR.active];
  s.el.style.strokeDashoffset = 0;
  if (TR.set.id === 'digits') s.el.style.visibility = 'visible';
  TR.progress = s.len;
  trClear(TR.gDots);
  trStopHand();

  try { tone(523 + TR.active * 110, 0.22, 'triangle', 0.26); } catch (e) {}

  if (TR.active + 1 < TR.strokes.length) {
    var next = TR.active + 1;
    var myToken = TR.token;
    setTimeout(function () {
      if (myToken !== TR.token || TR.done) return;
      trStartStroke(next);
    }, 260);
  } else {
    trFinishItem();
  }
}

/* ═══════════════════════════════════════════════════
   ЭЛЕМЕНТ ОБВЕДЁН ПОЛНОСТЬЮ
═══════════════════════════════════════════════════ */
function trFinishItem() {
  TR.done    = true;
  TR.drawing = false;
  trUpdateInstruction();
  trStopHand();
  trMarkDone(TR.set.id, TR.idx);   /* звёздочка в сетке выбора */

  var myToken = TR.token;
  TR.svg.setAttribute('class', TR.svgClass + ' tr-celebrate');

  /* 110 кусочков конфетти слабый телефон не тянет — хватает и шестидесяти */
  try { fanfareSound(); launchConfetti(60); } catch (e) {}

  /* Задание больше не повторяем — оно уже выполнено.
     Звучит только похвала, целиком, и лишь потом следующий элемент. */
  var advanced = false;
  function advance() {
    if (advanced || myToken !== TR.token) return;
    advanced = true;
    trOpenItem(TR.idx + 1);
  }

  var praise = TR_PRAISE[Math.floor(Math.random() * TR_PRAISE.length)];

  setTimeout(function () {
    if (myToken !== TR.token) return;
    try {
      playClip(praise.clip, function () {
        if (myToken !== TR.token) return;
        TR.advTimer = setTimeout(advance, 800);
      }, praise.text);
    } catch (e) { advance(); }
  }, 420);

  /* Страховка: если звук вообще не доиграет — всё равно идём дальше */
  TR.nextTimer = setTimeout(advance, 7000);
}

/* ═══════════════════════════════════════════════════
   РУКА-ПОДСКАЗКА — едет по активному штриху
═══════════════════════════════════════════════════ */
function trStartHand() {
  trStopHand();
  var s = TR.strokes[TR.active];
  if (!s || !s.len || TR.strokeFinished) return;

  var dot = trEl('circle', { 'class': 'tr-hand-dot', cx: 0, cy: 0, r: TR.set.id === 'shapes' ? 7 : 4.5 });
  dot.style.fill = TR.item.color;
  TR.gHand.appendChild(dot);

  var start = Date.now();
  var speed = 70;                       /* единиц viewBox в секунду */
  var from = TR.progress;
  var cycle = ((s.len - from) / speed) * 1000 + 700;  /* пауза перед повтором */

  function frame() {
    if (TR.done || TR.drawing) return;
    var s2 = TR.strokes[TR.active];
    if (!s2) return;

    var t = (Date.now() - start) % cycle;
    var l = Math.min(s2.len, from + (t / 1000) * speed);
    /* берём готовый сэмпл: getPointAtLength каждый кадр телефон не тянет */
    var p = s2.samples[Math.min(s2.samples.length - 1, Math.round(l / TR_STEP))];
    if (p) {
      dot.setAttribute('cx', p.x);
      dot.setAttribute('cy', p.y);
      /* в паузе между проходами прячем — не через opacity:
         его занимает CSS-анимация и инлайн-стиль ею перебивается */
      dot.style.visibility = (l >= s2.len) ? 'hidden' : 'visible';
    }
    trRaf(frame);
  }
  frame();
}

/* requestAnimationFrame с фолбэком для старых WebView */
function trRaf(fn) {
  var raf = window.requestAnimationFrame || window.webkitRequestAnimationFrame;
  if (raf) TR.hintRaf = raf(fn);
  else TR.hintTimer = setTimeout(fn, 32);
}

function trStopHand() {
  var caf = window.cancelAnimationFrame || window.webkitCancelAnimationFrame;
  if (TR.hintRaf && caf) { try { caf(TR.hintRaf); } catch (e) {} }
  TR.hintRaf = null;
  if (TR.hintTimer) { clearTimeout(TR.hintTimer); TR.hintTimer = null; }
  if (TR.gHand) trClear(TR.gHand);
}

/* ═══════════════════════════════════════════════════
   ВВОД
═══════════════════════════════════════════════════ */

/* Экранные координаты → координаты viewBox.
   Считаем вручную (а не через getScreenCTM) — на старых
   Android WebView матрица бывает null. */
function trToVB(clientX, clientY) {
  /* rect берём из кэша: пересчитывать его на каждое движение
     пальца — лишние рефлоу и заметные подтормаживания */
  var rect = TR.rect || TR.svg.getBoundingClientRect();
  var vb   = TR.vb;
  if (!rect.width || !rect.height) return null;

  /* preserveAspectRatio="xMidYMid meet": вписываем с полями */
  var scale = Math.min(rect.width / vb.w, rect.height / vb.h);
  var offX  = (rect.width  - vb.w * scale) / 2;
  var offY  = (rect.height - vb.h * scale) / 2;

  return {
    x: (clientX - rect.left - offX) / scale + vb.x,
    y: (clientY - rect.top  - offY) / scale + vb.y,
  };
}

function trEventPoint(e) {
  var cx, cy;
  if (e.touches && e.touches.length) {
    cx = e.touches[0].clientX; cy = e.touches[0].clientY;
  } else if (e.changedTouches && e.changedTouches.length) {
    cx = e.changedTouches[0].clientX; cy = e.changedTouches[0].clientY;
  } else {
    cx = e.clientX; cy = e.clientY;
  }
  if (cx == null) return null;
  return trToVB(cx, cy);
}

function trBindInput(svg) {
  /* Палец сыплет событиями чаще, чем экран успевает перерисоваться.
     Копим последнюю точку и обрабатываем раз в кадр — иначе телефон
     захлёбывается на длинных штрихах. */
  var pending = null, scheduled = false, lastDigitPoint = null;

  function flush() {
    scheduled = false;
    if (!TR.drawing || TR.done || !pending) return;
    var p = pending; pending = null;
    if (TR.set.id === 'digits' && lastDigitPoint && p) {
      var from=lastDigitPoint, distance=Math.hypot(p.x-from.x,p.y-from.y), parts=Math.max(1,Math.ceil(distance/7)), active=TR.active;
      for(var k=1;k<=parts && TR.drawing && !TR.done && !TR.strokeFinished && TR.active===active;k++)
        trMoveTo({x:from.x+(p.x-from.x)*k/parts,y:from.y+(p.y-from.y)*k/parts},false);
      lastDigitPoint=p;
    } else trMoveTo(p, false);
  }

  function down(e) {
    if (TR.done || TR.strokeFinished || svg !== TR.svg) return;
    if (e.preventDefault) e.preventDefault();
    /* Касание — единственный момент, когда iOS разрешает «разбудить»
       звук. Обводка закончится похвалой и следующим заданием, а они
       играют уже из таймера, поэтому будим их заранее, сейчас. */
    trUnlockNextSounds();
    pending = null; scheduled = false;
    TR.rect = svg.getBoundingClientRect();  /* обновляем на каждое касание:
                                               поворот экрана не собьёт */
    var p = trEventPoint(e);
    var stroke = TR.strokes[TR.active];
    if (!p || !stroke) return;
    if (TR.set.id === 'digits') lastDigitPoint=p;
    if (TR.set.id !== 'shapes') {
      var start = stroke.el.getPointAtLength(TR.progress);
      var distance = Math.sqrt(Math.pow(start.x-p.x,2) + Math.pow(start.y-p.y,2));
      if (distance > trTolerance()) { trPulseStart(); return; }
    }
    TR.drawing = true;
    trStopHand();
    trMoveTo(p, true);
  }
  function move(e) {
    if (!TR.drawing || TR.done) return;
    if (e.preventDefault) e.preventDefault();
    pending = trEventPoint(e);
    if (scheduled) return;
    scheduled = true;
    var raf = window.requestAnimationFrame || window.webkitRequestAnimationFrame;
    if (raf) raf(flush); else setTimeout(flush, 16);
  }
  function up() {
    flush();
    TR.drawing = false;
    /* не довёл штрих — снова показываем подсказку */
    if (!TR.done && !TR.strokeFinished) trStartHand();
  }

  if (window.PointerEvent) {
    svg.addEventListener('pointerdown', function (e) {
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}
      down(e);
    });
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
  } else {
    svg.addEventListener('touchstart', down, { passive: false });
    svg.addEventListener('touchmove',  move, { passive: false });
    svg.addEventListener('touchend',   up);
    svg.addEventListener('touchcancel', up);
    svg.addEventListener('mousedown', down);
    svg.addEventListener('mousemove', move);
    svg.addEventListener('mouseup',   up);
    svg.addEventListener('mouseleave', up);
  }
}

/* Главная механика: продвигаем прогресс к пальцу */
function trMoveTo(p, isStart) {
  if (!p || TR.strokeFinished) return;
  var s = TR.strokes[TR.active];
  if (!s || !s.samples.length) return;

  var samples = s.samples;

  /* Ищем только вперёд от текущего прогресса — нельзя
     срезать угол или перескочить на другой конец буквы */
  var i0 = Math.max(0, Math.floor(TR.progress / TR_STEP));
  var i1 = Math.min(samples.length - 1, i0 + Math.ceil((TR.set.id === 'shapes' ? TR_LOOKAHEAD : 16) / TR_STEP));

  var best = -1, bestD = Infinity;
  for (var i = i0; i <= i1; i++) {
    var dx = samples[i].x - p.x;
    var dy = samples[i].y - p.y;
    var d  = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }

  if (best < 0) return;

  if (Math.sqrt(bestD) > trTolerance()) {
    /* Палец мимо. На первом касании подсказываем, откуда начинать */
    if (isStart && TR.progress === 0) trPulseStart();
    return;
  }

  var newLen = samples[best].l;
  if (newLen > TR.progress) {
    trSetProgress(newLen);
  } else if (s.len <= TR_SNAP_END) {
    /* Штрих короче допуска (точки у Ё) — засчитываем само касание,
       иначе попадание точно в начало не сдвинуло бы прогресс */
    trSetProgress(s.len);
  }
}

/* Мигнуть стартовой точкой: «начинай отсюда» */
function trPulseStart() {
  var s = TR.strokes[TR.active];
  if (!s || !s.dots.length) return;
  var el = s.dots[0].el;
  el.setAttribute('class', 'tr-dot tr-dot-start');
  void el.getBoundingClientRect();   /* рефлоу — иначе анимация не перезапустится */
  el.setAttribute('class', 'tr-dot tr-dot-start tr-dot-pulse');
  try { tone(440, 0.1, 'sine', 0.18); } catch (e) {}
  setTimeout(function () {
    el.setAttribute('class', 'tr-dot tr-dot-start');
  }, 700);
}

/* ═══════════════════════════════════════════════════
   УПРАВЛЕНИЕ
═══════════════════════════════════════════════════ */
function trStopTimers() {
  trStopHand();
  if (TR.nextTimer)  { clearTimeout(TR.nextTimer);  TR.nextTimer  = null; }
  if (TR.advTimer)   { clearTimeout(TR.advTimer);   TR.advTimer   = null; }
  if (TR.voiceTimer) { clearTimeout(TR.voiceTimer); TR.voiceTimer = null; }
}

/* Вызывается при выходе с экрана */
function trLeave() {
  TR.token++;
  TR.done    = true;
  TR.drawing = false;
  trStopTimers();
}

function trRepeat() {
  stopAllAudio();
  trOpenItem(TR.idx);
}

function trPrev() { stopAllAudio(); tapSound(); trOpenItem(TR.idx - 1); }
function trNext() { stopAllAudio(); tapSound(); trOpenItem(TR.idx + 1); }

/* ═══════════════════════════════════════════════════
   ЭКРАН ВЫБОРА НАБОРА
═══════════════════════════════════════════════════ */
function initWriteSelect() {
  var grid = document.getElementById('write-select-grid');
  if (grid.childNodes.length) return;   /* строим один раз */

  var cards = [
    { id: 'digits',  icon: '123', text: 'Цифры', cls: 'w-digits', textIcon: true  },
    { id: 'letters', icon: 'АБВ', text: 'Печатные буквы', cls: 'w-letters', textIcon: true },
    { id: 'cursive', icon: 'Аа', text: 'Письменные буквы', cls: 'w-cursive', textIcon: true },
    { id: 'shapes',  icon: '⭐',  text: 'Формы', cls: 'w-shapes', textIcon: false },
  ];

  cards.forEach(function (c) {
    var card = document.createElement('div');
    card.className = 'write-card ' + c.cls;
    var icon = document.createElement('span');
    icon.className = 'write-card-icon' + (c.textIcon ? ' write-card-icon-text' : '');
    if (c.id === 'cursive') {
      var sample = trEl('svg', {viewBox:'0 0 150 160', 'aria-hidden':'true', 'class':'write-cursive-icon'});
      TRACE_SETS.cursive.items[0].strokes.forEach(function (d) {
        sample.appendChild(trEl('path',{d:d, fill:'none', stroke:'white', 'stroke-width':7, 'stroke-linecap':'round','stroke-linejoin':'round'}));
      });
      icon.appendChild(sample);
    } else icon.textContent = c.icon;
    var label = document.createElement('span');
    label.className = 'write-card-label';
    label.textContent = c.text;
    card.appendChild(icon);
    card.appendChild(label);
    card.addEventListener('click', function () {
      stopAllAudio();
      tapSound();
      trOpenSet(c.id);
    });
    grid.appendChild(card);
  });
}
/* Подложка не участвует в касаниях и проверке штрихов. */
function trPaper(mode) {
  var group = trEl('g', {'class':'tr-paper', 'aria-hidden':'true'});
  function line(x1,y1,x2,y2,cls) {
    group.appendChild(trEl('line',{x1:x1,y1:y1,x2:x2,y2:y2,'class':cls}));
  }
  if (mode === 'cursive') {
    [24,68,115,154].forEach(function(y){
      line(5,y,145,y,y===68 || y===115?'tr-rule':'tr-rule-light');
    });
    for (var x=-20;x<150;x+=30) line(x+41,5,x,155,'tr-slant');
  } else {
    line(9,20,91,20,'tr-rule-light');
    line(9,70,91,70,'tr-grid-mid');
    line(9,120,91,120,'tr-rule');
  }
  return group;
}
function trTolerance() {
  if (TR.set.id === 'shapes') return TR_TOL;
  if (TR.set.id === 'cursive') return 9;
  if (TR.set.id === 'digits') return 16;
  return 13;
}
function trUpdateInstruction() {
  var info = document.getElementById('trace-instruction');
  if (!info) return;
  if (TR.done) { info.textContent = 'Молодец! ⭐'; return; }
  if (TR.set.id === 'shapes') { info.textContent = ''; return; }
  info.textContent = 'Веди от точки по стрелке · ' + (TR.active + 1) + ' / ' + TR.strokes.length;
}
