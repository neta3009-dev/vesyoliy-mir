/* ═══════════════════════════════════════════════════
   AUDIO — пользовательские записи
═══════════════════════════════════════════════════ */
var CLIPS = {};

(function preload() {
  var keys = [
    /* животные */
    'snd_cat','snd_dog','snd_cow','snd_frog',
    'snd_duck','snd_horse','snd_sheep','snd_pig',
    'snd_mouse','snd_parrot','snd_monkey','snd_chicken','snd_rooster',
    /* цифры-счёт (старые, для возможного повтора) */
    'snd_n1','snd_n2','snd_n3','snd_n4','snd_n5',
    'snd_n6','snd_n7','snd_n8','snd_n9','snd_n10','snd_done',
    /* формы */
    'snd_circle','snd_square','snd_triangle',
    'snd_star','snd_heart','snd_rectangle',
    /* пазлы */
    'snd_pz_car','snd_pz_airplane','snd_pz_train','snd_pz_cat',
    'snd_pz_helicopter','snd_pz_horse','snd_pz_tractor','snd_pz_excavator',
    'snd_pz_ok','snd_pz_wrong','snd_pz_win',
    /* фразы — приветствие */
    'snd_hello',
    /* фразы — задания форм */
    'snd_task_circle','snd_task_square','snd_task_triangle',
    'snd_task_star','snd_task_heart','snd_task_rectangle',
    /* фразы — правильно (формы) */
    'snd_ok_circle','snd_ok_square','snd_ok_triangle',
    'snd_ok_star','snd_ok_heart','snd_ok_rectangle',
    /* фразы — задания цифр 1–20 */
    'snd_num_1','snd_num_2','snd_num_3','snd_num_4','snd_num_5',
    'snd_num_6','snd_num_7','snd_num_8','snd_num_9','snd_num_10',
    'snd_num_11','snd_num_12','snd_num_13','snd_num_14','snd_num_15',
    'snd_num_16','snd_num_17','snd_num_18','snd_num_19','snd_num_20',
    /* фразы — молодец (5 вариантов) */
    'snd_numok_0','snd_numok_1','snd_numok_2','snd_numok_3','snd_numok_4',
    /* фразы — не верно (3 варианта) */
    'snd_numno_0','snd_numno_1','snd_numno_2',
  ];
  for (var i = 0; i < 30; i++) keys.push('snd_al_' + i);

  /* прописи — задания «Напиши букву А», «Напиши цифру пять», «Нарисуй круг» */
  for (var w = 0; w < 33; w++) keys.push('snd_wr_al_' + w);
  for (var n = 0; n <= 9;  n++) keys.push('snd_wr_n_' + n);
  ['circle','square','triangle','star','heart','rectangle'].forEach(function(s) {
    keys.push('snd_wr_' + s);
  });
  /* фразы при входе в раздел */
  keys.push('snd_wr_intro', 'snd_wr_set_digits',
            'snd_wr_set_letters', 'snd_wr_set_shapes');
  /* похвала прописей — своя, длиннее чем snd_numok_* в «Цифрах» */
  for (var o = 0; o <= 4; o++) keys.push('snd_wr_ok_' + o);

  keys.forEach(function(k) {
    var a = new Audio('assets/audio/' + k + '.m4a');
    a.preload = 'none'; /* не грузить файлы заранее — они могут не существовать */
    CLIPS[k] = a;
  });
})();

/* Клипы, которые реально запускали. Перебирать ради остановки все
   двести Audio-объектов — заметная пауза на телефоне, а играть
   одновременно может только один. */
var STARTED_CLIPS = [];

function stopAllClips() {
  for (var i = 0; i < STARTED_CLIPS.length; i++) {
    try { STARTED_CLIPS[i].pause(); STARTED_CLIPS[i].currentTime = 0; } catch(e) {}
  }
  STARTED_CLIPS.length = 0;
}

/* Файлы, которых не существует — запоминаем, чтобы следующий вызов был мгновенным */
var DEAD_CLIPS = {};

/* ── «Пробуждение» клипов ──
   iOS разрешает звук отдельно КАЖДОМУ аудиофайлу, и только если его
   впервые запустили прямо в момент касания. Похвала и следующее задание
   играют из таймера — то есть уже без касания, и остались бы немыми.
   Поэтому в обработчиках нажатий заранее дёргаем нужные файлы:
   play() и сразу pause() — не слышно, но файл становится «разрешённым»
   и начинает подгружаться. */
function unlockClips(keys) {
  for (var i = 0; i < keys.length; i++) {
    var c = CLIPS[keys[i]];
    if (!c || c._unlocked || DEAD_CLIPS[keys[i]]) continue;
    /* играющий клип не трогаем — play()+pause() оборвал бы фразу */
    if (!c.paused) continue;
    c._unlocked = true;
    try {
      var p = c.play();
      if (p && p.then) {
        p.then(function() {}, function() {});
      }
      c.pause();
      c.currentTime = 0;
    } catch(e) {}
  }
}

/* Воспроизвести клип; новый звук останавливает все предыдущие.
   fallbackText — фраза для speak() ТОЛЬКО если файл реально не загрузился */
function playClip(key, onEnd, fallbackText) {
  stopAllClips();

  /* Уже знаем, что файл не существует — сразу говорим.
     onEnd отдаём в speak(), иначе следующий звук оборвёт фразу */
  if (DEAD_CLIPS[key]) {
    if (fallbackText) { try { speak(fallbackText, onEnd); return; } catch(e) {} }
    if (onEnd) onEnd();
    return;
  }

  var clip = CLIPS[key];
  if (!clip) {
    if (fallbackText) { try { speak(fallbackText, onEnd); return; } catch(e) {} }
    if (onEnd) onEnd();
    return;
  }
  try { clip.currentTime = 0; } catch(e) {}

  var finished = false;
  var started  = false;
  var guard    = null;

  function cleanup() {
    clip.removeEventListener('ended', onDone);
    clip.removeEventListener('error', onErr);
    clip.removeEventListener('playing', onPlaying);
    if (guard) { clearTimeout(guard); guard = null; }
  }

  function finish() {
    if (finished) return; finished = true;
    cleanup();
    if (onEnd) onEnd();
  }
  function onPlaying() { started = true; }
  function onDone() { finish(); }
  function onErr() {
    DEAD_CLIPS[key] = true; /* помним: этот файл не существует */
    fallbackToSpeech();
  }

  /* Файл не зазвучал — договариваем фразу синтезом, чтобы ребёнок
     не остался в тишине */
  function fallbackToSpeech() {
    if (finished) return;
    finished = true;
    cleanup();
    try { clip.pause(); } catch(e) {}
    if (fallbackText) { try { speak(fallbackText, onEnd); return; } catch(e) {} }
    if (onEnd) onEnd();
  }

  clip.addEventListener('ended', onDone);
  clip.addEventListener('error', onErr);
  clip.addEventListener('playing', onPlaying);

  try {
    STARTED_CLIPS.push(clip);
    /* Не используем p.catch() для speak() — iOS иногда отклоняет promise
       даже когда аудио реально играет; событие 'error' надёжнее */
    var p = clip.play();
    if (p && p.catch) { p.catch(function() {}); }
  } catch(e) { onErr(); }

  /* Страховка: iOS умеет молча проигнорировать play() — ни звука,
     ни события ошибки. Если через полторы секунды файл так и не пошёл,
     озвучиваем текстом. */
  guard = setTimeout(function() {
    if (finished || started) return;
    if (!clip.paused && clip.currentTime > 0) return;   /* всё-таки играет */
    /* readyState >= 3 — данных хватает, файл вот-вот пойдёт:
       это просто медленная загрузка, обрывать её не надо */
    if (clip.readyState >= 3) return;
    fallbackToSpeech();
  }, 2200);
}

/* Буква алфавита: idx = индекс в массиве ALPHABET (0..29)
   Каждый клип snd_al_N содержит полную фразу "Буква. Слово" */
function playAlpha(idx) {
  playClip('snd_al_' + idx);
}
