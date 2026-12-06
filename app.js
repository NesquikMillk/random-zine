/* ===========================================================
   RANDOM — интерактивный зин
   Логика: рендер страниц, кликабельные кнопки (push-button из PDF),
   навигация стрелками / клавиатурой / свайпом.
   =========================================================== */
(function () {
  'use strict';

  var DATA = window.SITE_DATA;
  if (!DATA) {
    console.error('SITE_DATA не найден — проверьте data.js');
    return;
  }

  // маркер сборки: видно в консоли, помогает отличить старый кеш от нового кода
  try {
    console.info('[RANDOM] сборка v7 · мобильная версия + публичный доступ');
  } catch (e) { /* ignore */ }

  var stage = document.getElementById('stage');
  var loader = document.getElementById('loader');
  var loaderBar = document.getElementById('loaderBar');
  var hint = document.getElementById('hint');
  var counterNow = document.getElementById('counterNow');
  var counterAll = document.getElementById('counterAll');

  var PAGE_W = DATA.page.w;   // 595.276
  var PAGE_H = DATA.page.h;   // 841.89
  var pages = DATA.pages;
  var total = pages.length;

  var current = 0;             // индекс текущей страницы (0-based)
  var built = [];              // DOM-узлы страниц
  var randomHistory = [];      // история для кнопки «назад» в random-режиме

  /* ---------- утилиты ---------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // WebP заметно легче PNG — на мобильном интернете это критично
  var WEBP_OK = (function () {
    try {
      var c = document.createElement('canvas');
      return c.toDataURL('image/webp').indexOf('data:image/webp') === 0;
    } catch (e) { return false; }
  })();

  // page1.png?v=6  ->  page1.webp?v=6
  function pick(src) {
    return WEBP_OK ? src.replace(/\.png(\?|$)/, '.webp$1') : src;
  }

  // Телефону не нужна картинка в 3× — отдаём лёгкую версию (srcset).
  // path — как в data.js (png), wSm/w — ширины лёгкой и полной версии.
  function setSrc(img, path, wSm, w, sizes) {
    if (!WEBP_OK) {
      img.src = path;
      return;
    }
    var big = pick(path);
    var small = big.replace(/\.webp/, '_sm.webp');

    if (wSm && w) {
      img.srcset = small + ' ' + wSm + 'w, ' + big + ' ' + w + 'w';
      img.sizes = sizes;
    }
    img.src = small;

    // страховка: если WebP нет — откатываемся на PNG
    img.onerror = function () {
      img.onerror = null;
      img.removeAttribute('srcset');
      img.src = path;
    };
  }

  var SIZES_PAGE = '(max-width: 900px) 100vw, 70vw';
  var SIZES_BTN = '(max-width: 900px) 55vw, 34vw';

  function preload(src, wSm, w) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(src); };
      img.onerror = function () {
        // WebP не загрузился — пробуем PNG, но не зацикливаемся
        if (img.currentSrc && img.currentSrc.indexOf('.webp') !== -1) {
          img.onerror = function () { resolve(src); };
          img.src = src;
        } else {
          resolve(src);
        }
      };
      if (WEBP_OK && wSm && w) {
        var big = pick(src);
        img.srcset = big.replace(/\.webp/, '_sm.webp') + ' ' + wSm + 'w, ' + big + ' ' + w + 'w';
      }
      img.src = WEBP_OK ? pick(src) : src;
    });
  }

  /* ---------- масштаб под окно ---------- */

  function fit() {
    // visualViewport точнее на телефоне: учитывает адресную строку и клавиатуру
    var vp = window.visualViewport;
    var vw = vp ? vp.width : window.innerWidth;
    var vh = vp ? vp.height : window.innerHeight;

    var narrow = vw < 640;
    var pad = narrow ? 10 : 40;
    var availW = vw - pad * 2;
    var availH = vh - pad * 2;
    // место под подсказку сверху и панель навигации снизу
    availH -= narrow ? 74 : 96;

    var s = Math.min(availW / PAGE_W, availH / PAGE_H);
    s = Math.max(0.2, Math.min(s, 2.2));
    document.documentElement.style.setProperty('--s', s.toFixed(4));
  }

  /* ---------- построение страниц ---------- */

  function buildPage(page, index) {
    var el = document.createElement('section');
    el.className = 'page';
    el.dataset.index = String(index);
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('aria-label', 'Страница ' + (index + 1));

    var art = document.createElement('img');
    art.className = 'page__art';
    setSrc(art, page.art, page.wSm, page.w, SIZES_PAGE);
    art.alt = 'Страница ' + (index + 1) + ' зина RANDOM';
    art.decoding = 'async';
    art.draggable = false;
    el.appendChild(art);

    page.buttons.forEach(function (btn, bi) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'hotspot';
      b.dataset.action = typeof btn.action === 'number' ? 'goto' : btn.action;
      if (typeof btn.action === 'number') b.dataset.target = String(btn.action);
      b.setAttribute('aria-label', btn.label);

      // координаты из PDF: x, y — левый нижний угол; CSS считает от левого верхнего
      b.style.left = btn.rect[0] + 'px';
      b.style.top = (PAGE_H - btn.rect[1] - btn.rect[3]) + 'px';
      b.style.width = btn.rect[2] + 'px';
      b.style.height = btn.rect[3] + 'px';

      var base = document.createElement('img');
      base.className = 'hotspot__img hotspot__img--base';
      setSrc(base, btn.normal, btn.wSm, btn.w, SIZES_BTN);
      base.alt = '';
      base.draggable = false;
      base.decoding = 'async';

      var over = document.createElement('img');
      over.className = 'hotspot__img hotspot__img--over';
      setSrc(over, btn.hover, btn.wSm, btn.w, SIZES_BTN);
      over.alt = '';
      over.draggable = false;
      over.decoding = 'async';

      b.appendChild(base);
      b.appendChild(over);
      b.addEventListener('click', onHotspotClick);
      el.appendChild(b);
    });

    return el;
  }

  /* ---------- навигация ---------- */

  function show(index, opts) {
    opts = opts || {};
    if (index < 0 || index >= total || index === current) {
      if (index === current) return;
      return;
    }
    var prevEl = built[current];
    var nextEl = built[index];

    prevEl.classList.remove('is-active');
    prevEl.setAttribute('aria-hidden', 'true');

    nextEl.classList.add('is-active');
    nextEl.setAttribute('aria-hidden', 'false');

    current = index;
    updateHud();

    if (opts.push !== false) {
      try {
        history.pushState({ page: index + 1 }, '', '#' + (index + 1));
      } catch (e) { /* file:// может не поддерживать */ }
    }
  }

  function updateHud() {
    counterNow.textContent = pad2(current + 1);
  }

  function next() { if (current < total - 1) show(current + 1); }
  function prev() { if (current > 0) show(current - 1); }

  // Рандом никогда не ведёт на первую страницу: она доступна только
  // через кнопки HOME / «НОМЕ ??». И никогда не остаётся на текущей.
  var FIRST_INDEX = 0;

  function randomPage() {
    if (total < 2) return;
    var pool = [];
    for (var i = 0; i < total; i++) {
      if (i === FIRST_INDEX) continue;   // первую страницу рандом не выдаёт
      if (i === current) continue;       // и на месте не оставляем
      pool.push(i);
    }
    if (!pool.length) {
      // крайний случай (например, всего 2 страницы) — уходим на первую
      pool.push(FIRST_INDEX);
    }
    var pick = pool[Math.floor(Math.random() * pool.length)];
    randomHistory.push(current);
    if (randomHistory.length > 20) randomHistory.shift();
    show(pick);
  }

  function goBack() {
    var last = randomHistory.pop();
    if (typeof last === 'number') show(last);
    else prev();
  }

  /* ---------- клики по кнопкам ---------- */

  function onHotspotClick(event) {
    var el = event.currentTarget;
    var action = el.dataset.action;

    if (action === 'random') {
      randomPage();
      return;
    }
    if (action === 'back') {
      goBack();
      return;
    }
    if (action === 'goto') {
      var target = parseInt(el.dataset.target, 10);
      if (!isNaN(target)) show(target - 1);   // в данных страницы 1-based
    }
  }

  /* ---------- подсказка ---------- */

  var hintTimer = null;
  function showHint(text, ms) {
    if (!hint) return;
    hint.textContent = text;
    hint.classList.add('is-visible');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () {
      hint.classList.remove('is-visible');
    }, ms || 4200);
  }

  /* ---------- жесты и клавиатура ---------- */

  function bindInput() {
    document.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.nav === 'next') next();
        else prev();
      });
    });

    window.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        prev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        show(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        show(total - 1);
      } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        randomPage();
      }
    });

    // свайпы
    var startX = 0, startY = 0, tracking = false;
    stage.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      tracking = true;
      startX = e.clientX;
      startY = e.clientY;
    }, { passive: true });

    stage.addEventListener('pointerup', function (e) {
      if (!tracking) return;
      tracking = false;
      var dx = e.clientX - startX;
      var dy = e.clientY - startY;
      if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy)) return;
      if (dx < 0) next(); else prev();
    }, { passive: true });

    // колесо мыши (с защитой от горизонтальных жестов тачпада)
    var wheelLock = 0;
    window.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      var now = Date.now();
      if (now < wheelLock) return;
      if (Math.abs(e.deltaY) < 24) return;
      wheelLock = now + 520;
      if (e.deltaY > 0) next(); else prev();
    }, { passive: true });

    window.addEventListener('popstate', function (e) {
      var st = e.state && e.state.page;
      if (typeof st === 'number' && st >= 1 && st <= total) {
        show(st - 1, { push: false });
      }
    });

    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fit);
      window.visualViewport.addEventListener('scroll', fit);
    }
  }

  /* ---------- старт ---------- */

  function boot() {
    fit();

    // Стартовая страница (или та, что в хэше)
    var fromHash = parseInt((location.hash || '').replace('#', ''), 10);
    var start = (!isNaN(fromHash) && fromHash >= 1 && fromHash <= total) ? fromHash - 1 : 0;

    // 1) Сначала грузим только стартовую страницу и её кнопки —
    //    на мобильном интернете сайт открывается сразу, а не через 10 секунд.
    var firstAssets = [{ src: pages[start].art, wSm: pages[start].wSm, w: pages[start].w }];
    pages[start].buttons.forEach(function (b) {
      firstAssets.push({ src: b.normal, wSm: b.wSm, w: b.w });
      firstAssets.push({ src: b.hover, wSm: b.wSm, w: b.w });
    });

    var loaded = 0;
    var totalFirst = firstAssets.length;

    function tick() {
      loaded++;
      if (loaderBar) loaderBar.style.width = Math.round((loaded / totalFirst) * 100) + '%';
      if (loaded >= totalFirst) finish();
    }

    function finish() {
      pages.forEach(function (page, i) {
        var el = buildPage(page, i);
        built.push(el);
        stage.appendChild(el);
      });

      built.forEach(function (el, i) {
        if (i === start) {
          el.classList.add('is-active');
          el.setAttribute('aria-hidden', 'false');
        }
      });
      current = start;
      counterAll.textContent = pad2(total);
      updateHud();

      bindInput();

      setTimeout(function () {
        loader.classList.add('is-done');
        showHint('Кнопки на странице кликабельны · листайте ← →', 5200);
      }, 200);

      // 2) Остальные страницы догружаем в фоне — уже после показа
      preloadRest(start);
    }

    if (!totalFirst) { finish(); return; }
    firstAssets.forEach(function (a) { preload(a.src, a.wSm, a.w).then(tick); });
  }

  function preloadRest(startIdx) {
    var rest = [];
    pages.forEach(function (p, i) {
      if (i === startIdx) return;
      rest.push({ src: p.art, wSm: p.wSm, w: p.w });
      p.buttons.forEach(function (b) {
        rest.push({ src: b.normal, wSm: b.wSm, w: b.w });
        rest.push({ src: b.hover, wSm: b.wSm, w: b.w });
      });
    });
    // грузим по одной, чтобы не забивать канал на мобильном
    (function step(i) {
      if (i >= rest.length) return;
      var a = rest[i];
      preload(a.src, a.wSm, a.w).then(function () { step(i + 1); });
    })(0);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
