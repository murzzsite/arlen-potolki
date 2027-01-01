const LEAD_ENDPOINT = 'https://lead-relay.leestygpt.workers.dev/lead/XTDUDL53MV';

// Add the label of the published link, never raw visitor parameters.
function withChecklistSource(lead) {
  if (typeof URLSearchParams !== 'function') return lead;
  const params = new URLSearchParams(location.search);
  const one = key => params.getAll(key).length === 1 ? params.get(key) : '';
  if (one('utm_campaign') !== 'start27') return lead;
  const labels = new Map([
    ["max_1/channel", "MAX · РЕМОНТ · ДИЗАЙН · ДЕКОР"],
    ["max_2/channel", "MAX · Дизайн и ремонт"],
    ["max_3/channel", "MAX · Москвичка · Московская Афиша"],
    ["max_4/channel", "MAX · Выходные в Подмосковье · Куда съездить"],
    ["qr/offline", "QR-код"],
    ["vk/post", "ВКонтакте"],
    ["partner/referral", "Партнёр"],
    ["maps/profile", "Карты"],
    ["message/reply", "Личное сообщение"],
    ["checklist/referral", "Памятка без метки площадки"]
  ]);
  const channel = labels.get(one('utm_source') + '/' + one('utm_medium'));
  return channel ? { ...lead, 'Метка источника': channel } : lead;
}

(() => {
  const fmt = n => Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ') + ' ₽';

  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // Sticky header
  const header = document.getElementById('header');
  const onScroll = () => header?.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Burger
  const burger = document.getElementById('burger');
  const nav = document.getElementById('nav');
  const setMenu = open => {
    burger.classList.toggle('is-open', open);
    nav.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', String(open));
  };
  burger?.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')));
  nav?.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setMenu(false)));

  // Phone mask
  // Preserve the full value during typing and paste. Format a complete local number on blur.
  function leadPhoneValue(raw) {
    const s = String(raw || '').trim();
    if (!/^\+?[\d\s().–—-]+$/.test(s)) return '';
    const digits = s.replace(/\D/g, '');
    if (s.startsWith('+')) {
      if (digits.startsWith('7')) return digits.length === 11 ? s : '';
      return /^[1-9]\d{7,14}$/.test(digits) ? s : '';
    }
    if (/^[78]\d{10}$/.test(digits)) return '+7' + digits.slice(1);
    if (/^[349]\d{9}$/.test(digits)) return '+7' + digits;
    return '';
  }
  function finishLeadPhone(field) {
    const phone = leadPhoneValue(field.value);
    if (!phone) return;
    if (!phone.startsWith('+7')) return;
    const d = phone.replace(/\D/g, '');
    field.value = '+7 (' + d.slice(1, 4) + ') ' + d.slice(4, 7) + '-' + d.slice(7, 9) + '-' + d.slice(9);
  }
  document.querySelectorAll('#leadForm input[name="phone"]').forEach(field => {
    field.addEventListener('blur', () => finishLeadPhone(field));
  });

  // ===== CALCULATOR =====
  const MATERIALS = {
    msd:    { label: 'ПВХ MSD Premium',       low: 1350, high: 1300 },
    bauf:   { label: 'ПВХ Bauf 205',          low: 1450, high: 1400 },
    color:  { label: 'ПВХ цветное',           low: 1400, high: 1300 },
    teqtum: { label: 'ПВХ TEQTUM',            low: 2100, high: 2000 },
    descor: { label: 'Ткань Descor',          low: 2100, high: 2000 },
    clipso: { label: 'Ткань Clipso',          low: 3500, high: 3500 },
  };
  const MIN_ORDER = 16000;
  const el = id => document.getElementById(id);
  const num = id => Math.max(0, parseFloat(el(id).value) || 0);
  let lastCalc = '';

  const calc = () => {
    const area = num('cArea');
    const mat = MATERIALS[el('cMat').value];
    const spots = Math.floor(num('cSpots'));
    const chand = Math.floor(num('cChand'));
    const floatM = num('cFloat');
    const twoM = num('cTwo');

    const canvas = area * (area > 20 ? mat.high : mat.low);
    const spotsSum = spots * (spots >= 15 ? 700 : 800);
    const chandSum = chand * (chand >= 10 ? 800 : 900);
    const raw = canvas + spotsSum + chandSum + floatM * 2000 + twoM * 2500;
    const total = raw > 0 ? Math.max(raw, MIN_ORDER) : 0;

    el('cTotal').textContent = fmt(total);
    el('cNote').textContent = total > 0 && raw < MIN_ORDER
      ? 'Применён минимальный заказ 16 000 ₽.'
      : 'Окончательную цену мастер впишет в договор после замера.';

    lastCalc = total > 0
      ? `Расчёт с сайта: ${area} м², ${mat.label}, светильников ${spots}, люстр ${chand}` +
        (floatM ? `, парящий ${floatM} м` : '') + (twoM ? `, двухуровневый ${twoM} м` : '') +
        `. Итого ориентировочно ${fmt(total)}.`
      : '';
  };
  const calculator = el('calcForm');
  if (calculator) {
    calculator.addEventListener('input', calc);
    calc();
  }

  const quote = el('calcQuote');
  const quoteText = el('calcQuoteText');
  el('cSend')?.addEventListener('click', () => {
    if (!lastCalc) return;
    if (!quote || !quoteText) {
      const comment = el('leadForm')?.elements.comment;
      if (comment && !comment.value) comment.value = lastCalc;
      return;
    }
    quoteText.textContent = lastCalc;
    quote.hidden = false;
  });
  el('removeCalcQuote')?.addEventListener('click', () => {
    quote.hidden = true;
    el('leadForm').elements.comment.focus();
  });

  // ===== FORM SUBMIT → CLOUDFLARE WORKER =====
  const form = el('leadForm');
  let sendingLead = false;
  async function submitLead(options) {
    const request = new AbortController();
    const deadline = setTimeout(() => request.abort(), 15000);
    sendingLead = true;
    try {
      const response = await fetch(LEAD_ENDPOINT, { ...options, signal: request.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const receipt = await response.json();
      if (!receipt || receipt.ok !== true) throw new Error('No delivery confirmation');
    } finally {
      clearTimeout(deadline);
      sendingLead = false;
    }
  }

  form?.addEventListener('submit', async e => {
    e.preventDefault();
    const phoneInput = e.currentTarget.elements.namedItem('phone');
    const dial = leadPhoneValue(phoneInput.value);
    if (dial && !phoneInput.value.trim().startsWith('+')) phoneInput.value = dial;
    if (sendingLead) return;
    const btn = form.querySelector('button[type="submit"]');
    if (btn.disabled) return;
    const orig = btn.textContent;
    const status = el('leadStatus');
    const backup = el('leadBackup');
    const show = message => {
      if (status) status.textContent = message;
      else btn.textContent = message || orig;
    };
    const {consent, ...payload} = Object.fromEntries(new FormData(form));
    if (payload._gotcha) return;

    if (!payload.name.trim() || !dial) {
      show('Укажите имя и телефон полностью.');
      form.elements[payload.name.trim() ? 'phone' : 'name'].focus();
      return;
    }

    if (!consent) {
      show('Отметьте согласие на обработку персональных данных.');
      form.elements.consent.focus();
      return;
    }

    if (quote && !quote.hidden) {
      payload.comment = [quoteText.textContent, payload.comment.trim()].filter(Boolean).join('\n\n');
    }
    show('');
    if (backup) backup.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Отправляем…';
    try {
      await submitLead({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(withChecklistSource(payload)),
      });
      form.reset();
      if (quote) quote.hidden = true;
      show('Заявка отправлена. Перезвоним, чтобы согласовать время.');
    } catch {
      show('Не удалось подтвердить отправку. Данные остались в форме. Попробуйте ещё раз или позвоните.');
      if (backup) backup.hidden = false;
    } finally {
      if (status) btn.textContent = orig;
      btn.disabled = false;
    }
  });

  // Reveal on scroll
  const targets = document.querySelectorAll('.adv, .srv, .step, .case, .price-box, .faq__item, .calc');
  targets.forEach(t => t.classList.add('reveal'));
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); } });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  targets.forEach(t => io.observe(t));
})();
