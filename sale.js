/* CROWmas Sale — pricing page banner, prices, countdown, upgrade modal */
(function () {
  'use strict';
  var _timer = null;
  var ALIASES = { '7 Days': '1 Week', '30 Days': '1 Month', '90 Days': '3 Months' };

  function money(n) {
    n = Number(n);
    if (!isFinite(n)) return '$0';
    return '$' + (Math.round(n * 100) % 100 === 0 ? String(Math.round(n)) : n.toFixed(2));
  }

  function stopTimer() {
    if (_timer) { clearInterval(_timer); _timer = null; }
  }

  function startTimer(endsAt, sale) {
    stopTimer();
    var el = document.getElementById('crowmas-countdown');
    function tick() {
      var ms = endsAt - Date.now();
      if (ms <= 0) {
        stopTimer();
        if (el) el.textContent = 'Sale ended';
        loadSale();
        return;
      }
      var s = Math.floor(ms / 1000);
      var d = Math.floor(s / 86400);
      var h = Math.floor((s % 86400) / 3600);
      var m = Math.floor((s % 3600) / 60);
      var sec = s % 60;
      if (el) el.textContent = (d > 0 ? d + 'd ' : '') + h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(sec).padStart(2, '0') + 's';
    }
    tick();
    _timer = setInterval(tick, 1000);
  }

  function applySale(sale) {
    var active = !!(sale && sale.active);
    var plans = (sale && sale.plans) || {};
    window.CC_SALE_ACTIVE = active;
    window.CC_SALE_PRICES = {};
    window.CC_SALE_NOTES = {};
    if (active) {
      Object.keys(plans).forEach(function (plan) {
        var info = plans[plan];
        if (info && info.now < info.regular) {
          window.CC_SALE_PRICES[plan] = money(info.now);
          window.CC_SALE_NOTES[plan] = (sale.name || 'Sale') + ' - normally ' + money(info.regular);
        }
      });
      Object.keys(ALIASES).forEach(function (alias) {
        var base = ALIASES[alias];
        if (window.CC_SALE_PRICES[base]) {
          window.CC_SALE_PRICES[alias] = window.CC_SALE_PRICES[base];
          window.CC_SALE_NOTES[alias] = window.CC_SALE_NOTES[base];
        }
      });
    }

    // Banner
    var banner = document.getElementById('crowmas-banner');
    if (banner) banner.style.display = active ? '' : 'none';
    if (active) {
      var sub = document.getElementById('crowmas-sub');
      if (sub) {
        var parts = [];
        ['1 Month', '3 Months', 'Lifetime', '1 Week'].forEach(function (p) {
          var info = plans[p];
          if (info && info.now < info.regular) {
            parts.push('<span>' + p + ' <b>' + money(info.now) + '</b> <s>' + money(info.regular) + '</s></span>');
          }
        });
        sub.innerHTML = parts.join(' &nbsp;·&nbsp; ');
      }
      startTimer(sale.endsAt, sale);
    } else {
      stopTimer();
    }

    // Pricing cards
    document.querySelectorAll('#view-pricing .plan-card[data-plan]').forEach(function (card) {
      var plan = card.getAttribute('data-plan');
      var info = plans[plan];
      var onSale = active && info && info.now < info.regular;
      card.classList.toggle('sale-card', !!onSale);
      var regularEl = card.querySelector('.price-regular');
      var saleEl = card.querySelector('.price-sale');
      var oldEl = card.querySelector('.price-old');
      var noteEl = card.querySelector('.plan-sale-note');
      var flagEl = card.querySelector('.plan-sale-flag');
      if (regularEl) regularEl.style.display = onSale ? 'none' : '';
      if (saleEl) {
        if (onSale) { saleEl.textContent = money(info.now); saleEl.style.display = 'inline'; }
        else saleEl.style.display = 'none';
      }
      if (oldEl) {
        if (onSale) { oldEl.textContent = money(info.regular); oldEl.style.display = 'inline'; }
        else oldEl.style.display = 'none';
      }
      if (noteEl) {
        if (onSale) { noteEl.textContent = (sale.name || 'Sale') + ' · ' + info.discount + '% off'; noteEl.style.display = 'block'; }
        else noteEl.style.display = 'none';
      }
      if (flagEl) {
        if (onSale) { flagEl.textContent = '-' + info.discount + '%'; flagEl.style.display = 'inline-block'; }
        else flagEl.style.display = 'none';
      }
    });

    // Upgrade modal plan buttons
    document.querySelectorAll('.upgrade-plan[data-upgrade-plan]').forEach(function (btn) {
      var plan = btn.getAttribute('data-upgrade-plan');
      var info = plans[plan];
      var onSale = active && info && info.now < info.regular;
      var priceEl = btn.querySelector('.upgrade-plan-price');
      if (priceEl) {
        priceEl.innerHTML = onSale
          ? (money(info.now) + ' <s>' + money(info.regular) + '</s>')
          : money(info ? info.regular : 0);
      }
      btn.classList.toggle('is-sale', !!onSale);
      var flag = btn.querySelector('.upgrade-sale-flag');
      if (onSale) {
        if (!flag) { flag = document.createElement('span'); flag.className = 'upgrade-sale-flag'; btn.appendChild(flag); }
        flag.textContent = '-' + info.discount + '%';
      } else if (flag) {
        flag.remove();
      }
    });
    var modalNote = document.getElementById('upgrade-sale-note');
    if (modalNote) {
      if (active) {
        modalNote.textContent = '🎄 ' + (sale.name || 'Sale') + ' — up to 40% off, ends Jan 2. Prices below already include the discount.';
        modalNote.style.display = '';
      } else {
        modalNote.style.display = 'none';
      }
    }

    // Chat plan <select>
    var sel = document.getElementById('chat-plan');
    if (sel) {
      Array.prototype.forEach.call(sel.options, function (opt) {
        var plan = opt.value;
        var info = plans[plan];
        var onSale = active && info && info.now < info.regular;
        if (info) {
          opt.textContent = onSale
            ? (plan + ' — ' + money(info.now) + ' (was ' + money(info.regular) + ')')
            : (plan + ' — ' + money(info.regular));
        }
      });
    }
  }

  function loadSale() {
    if (location.protocol === 'file:') return;
    fetch('/api/sale', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(applySale)
      .catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadSale);
  else loadSale();
})();
