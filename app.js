/* Bloodhound prototype
 * Plain JS, no build step. Everything runs on demo data in the browser:
 * no Gmail, no bank, no server. See README.md for what a real version needs.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Demo data
  // Days are relative to "today" so the demo always looks fresh.
  //   history:      previous charges (oldest first), used for price-increase detection
  //   lastUsedDays: days since we last saw a usage signal (login email, weekly summary...)
  //   renewsInDays: days until the next charge
  // ---------------------------------------------------------------------------
  const SUBSCRIPTIONS = [
    {
      id: 'netflix', name: 'Netflix', plan: 'Standard', category: 'Streaming',
      amount: 15.49, cycle: 'monthly', history: [15.49, 15.49, 15.49, 15.49],
      lastUsedDays: 2, renewsInDays: 12, color: '#b20710',
      cancel: {
        to: 'Netflix (cancel online, no email needed)',
        steps: ['Sign in at netflix.com and open Account.', 'Choose "Cancel membership".', 'Confirm. You keep access until the end of the billing period.'],
      },
    },
    {
      id: 'spotify', name: 'Spotify', plan: 'Premium Individual', category: 'Music',
      amount: 11.99, cycle: 'monthly', history: [11.99, 11.99, 11.99, 11.99],
      lastUsedDays: 0, renewsInDays: 20, color: '#1a8f47',
      cancel: {
        to: 'Spotify Support',
        steps: ['Sign in at spotify.com and open your Account page.', 'Go to "Manage your plan".', 'Choose "Cancel Premium" and confirm.'],
      },
    },
    {
      id: 'adobe', name: 'Adobe Creative Cloud', plan: 'All Apps', category: 'Software',
      amount: 59.99, cycle: 'monthly', history: [59.99, 59.99, 59.99, 59.99],
      lastUsedDays: 122, renewsInDays: 18, color: '#c4210f',
      cancel: {
        to: 'Adobe Customer Care',
        steps: ['Sign in to your Adobe account and open "Plans".', 'Choose "Manage plan", then "Cancel your plan".', 'Heads up: annual plans paid monthly can charge an early cancellation fee. Ask about it in your email.'],
      },
    },
    {
      id: 'gym', name: 'PulseFit Gym', plan: 'Monthly membership', category: 'Fitness',
      amount: 49.0, cycle: 'monthly', history: [49, 49, 49, 49],
      lastUsedDays: 214, renewsInDays: 9, color: '#5b3fd1',
      cancel: {
        to: 'PulseFit Gym membership desk',
        steps: ['Check your membership agreement for the notice period (often 30 days).', 'Send the cancellation in writing (email counts at most gyms) and keep a copy.', 'If they insist on in-person cancellation, ask for written confirmation at the desk.'],
      },
    },
    {
      id: 'hbomax', name: 'HBO Max', plan: 'With Ads', category: 'Streaming',
      amount: 16.99, cycle: 'monthly', history: [16.99, 16.99, 16.99],
      lastUsedDays: 47, renewsInDays: 3, color: '#4b2bb5',
      cancel: {
        to: 'HBO Max (cancel online)',
        steps: ['Sign in and open your profile, then "Subscription".', 'Choose "Cancel subscription" and confirm.', 'Signed up through an app store or your cable provider? Cancel there instead.'],
      },
    },
    {
      id: 'duolingo', name: 'Duolingo', plan: 'Super', category: 'Learning',
      amount: 12.99, cycle: 'monthly', history: [12.99, 12.99, 12.99],
      lastUsedDays: 39, renewsInDays: 5, color: '#3f8a00',
      cancel: {
        to: 'Duolingo Support',
        steps: ['Bought on iPhone? Settings > your name > Subscriptions > Duolingo > Cancel.', 'Bought on Android? Play Store > Payments & subscriptions > Subscriptions > Duolingo > Cancel.', 'Bought on the web? Settings > Super > Cancel subscription.'],
      },
    },
    {
      id: 'hellofresh', name: 'HelloFresh', plan: '3 meals for 2 people, weekly', category: 'Food',
      amount: 89.99, cycle: 'monthly', history: [76.91, 76.91, 76.91, 76.91],
      lastUsedDays: 6, renewsInDays: 14, color: '#5a8a1f',
      cancel: {
        to: 'HelloFresh Customer Care',
        steps: ['Sign in and open Account settings, then Plan settings.', 'Choose "Cancel plan" (it may be at the bottom of the page).', 'Cancel before the weekly cutoff, or the next box still ships.'],
      },
    },
    {
      id: 'icloud', name: 'iCloud+', plan: '50 GB', category: 'Storage',
      amount: 2.99, cycle: 'monthly', history: [2.99, 2.99, 2.99, 2.99],
      lastUsedDays: 0, renewsInDays: 22, color: '#1f6fd1',
      cancel: {
        to: 'Apple (change plan in Settings)',
        steps: ['On iPhone: Settings > your name > iCloud > Manage storage.', 'Choose "Change storage plan", then "Downgrade options".', 'Pick Free. Make sure your photos and backups fit in 5 GB first.'],
      },
    },
    {
      id: 'chatgpt', name: 'ChatGPT', plan: 'Plus', category: 'Software',
      amount: 20.0, cycle: 'monthly', history: [20, 20, 20, 20],
      lastUsedDays: 1, renewsInDays: 16, color: '#0d7a63',
      cancel: {
        to: 'OpenAI Support',
        steps: ['Open Settings, then your plan or subscription page.', 'Choose "Cancel subscription" and confirm.', 'Subscribed through the iPhone app? Cancel in your App Store subscriptions.'],
      },
    },
    {
      id: 'headspace', name: 'Headspace', plan: 'Annual', category: 'Wellness',
      amount: 69.99, cycle: 'yearly', history: [69.99],
      lastUsedDays: 11, renewsInDays: 140, color: '#d6561f',
      cancel: {
        to: 'Headspace Support',
        steps: ['Sign in on the web and open Account, then Subscription.', 'Choose "Cancel subscription" to turn off auto-renew.', 'You keep access until the year runs out.'],
      },
    },
  ];

  // ---------------------------------------------------------------------------
  // Flag rules (the core product logic)
  // ---------------------------------------------------------------------------
  const RULES = {
    UNUSED_DAYS: 60,         // no usage signal for this long = unused
    FORGOTTEN_RENEW_DAYS: 7, // renews within this window...
    FORGOTTEN_IDLE_DAYS: 30, // ...and not used for this long = forgotten
    PRICEUP_RATIO: 0.10,     // > 10% above historical average = price up
  };

  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const monthly = (s) => (s.cycle === 'yearly' ? s.amount / 12 : s.cycle === 'weekly' ? (s.amount * 52) / 12 : s.amount);

  function computeFlags(s) {
    const flags = [];
    if (s.lastUsedDays >= RULES.UNUSED_DAYS) flags.push('unused');
    else if (s.renewsInDays <= RULES.FORGOTTEN_RENEW_DAYS && s.lastUsedDays >= RULES.FORGOTTEN_IDLE_DAYS) flags.push('forgotten');
    const base = s.history.length ? avg(s.history) : s.amount;
    if (s.amount > base * (1 + RULES.PRICEUP_RATIO)) flags.push('priceup');
    return flags;
  }

  // Yearly money the user loses to this subscription's flags.
  // Unused/forgotten: the whole thing. Price up only: just the increase.
  function yearlyWaste(s) {
    if (s.flags.includes('unused') || s.flags.includes('forgotten')) return monthly(s) * 12;
    if (s.flags.includes('priceup')) return (s.amount - avg(s.history)) * (s.cycle === 'yearly' ? 1 : 12);
    return 0;
  }

  function reasonFor(s) {
    if (s.flags.includes('unused')) {
      const months = Math.floor(s.lastUsedDays / 30);
      return `No sign you've used it in ${months} months.`;
    }
    if (s.flags.includes('forgotten')) {
      return `Renews ${s.renewsInDays === 1 ? 'tomorrow' : `in ${s.renewsInDays} days`}. Last used ${Math.floor(s.lastUsedDays / 7)} weeks ago.`;
    }
    if (s.flags.includes('priceup')) {
      const old = avg(s.history);
      return `Went from ${money(old)} to ${money(s.amount)}. Nobody asked you.`;
    }
    return '';
  }

  // ---------------------------------------------------------------------------
  // State (cancelled ids persist between visits)
  // ---------------------------------------------------------------------------
  const STORE_KEY = 'bloodhound-demo-v1';
  const saved = load();
  const state = {
    subs: SUBSCRIPTIONS.map((s) => {
      const withFlags = { ...s, flags: computeFlags(s) };
      return { ...withFlags, waste: yearlyWaste(withFlags), cancelled: saved.cancelled.includes(s.id) };
    }),
    scanned: saved.scanned,
    filter: 'all',
    query: '',
    openId: null,
  };

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return { cancelled: Array.isArray(raw.cancelled) ? raw.cancelled : [], scanned: !!raw.scanned };
    } catch (e) {
      return { cancelled: [], scanned: false };
    }
  }
  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        cancelled: state.subs.filter((s) => s.cancelled).map((s) => s.id),
        scanned: state.scanned,
      }));
    } catch (e) { /* private mode: fine, demo just won't remember */ }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const money = (n, digits = 2) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const money0 = (n) => money(Math.round(n), 0);
  const isFlagged = (s) => s.flags.length > 0;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const PILL = {
    unused: ['Unused', 'pill-unused'],
    forgotten: ['Forgotten', 'pill-forgotten'],
    priceup: ['Price ↑', 'pill-priceup'],
    cancelled: ['Cancelled', 'pill-cancelled'],
  };
  const pill = (flag, extra) => el('span', 'pill ' + PILL[flag][1], PILL[flag][0] + (extra ? ' ' + extra : ''));
  const pct = (s) => Math.round((s.amount / avg(s.history) - 1) * 100) + '%';

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------
  function show(view) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    $('#navDashboard').hidden = !state.scanned || view === 'dashboard';
    window.scrollTo({ top: 0 });
    if (view === 'dashboard') renderDashboard();
  }

  // ---------------------------------------------------------------------------
  // Scan (simulated)
  // ---------------------------------------------------------------------------
  let scanning = false;
  function startScan() {
    if (scanning) return;
    scanning = true;
    show('scan');
    const feed = $('#scanFeed');
    const fill = $('#scanFill');
    const bar = $('#scanBar');
    const count = $('#scanCount');
    const status = $('#scanStatus');
    feed.innerHTML = '';
    count.textContent = '0';
    fill.style.width = '0%';

    const phases = [
      'Connecting to Gmail (read-only)',
      'Searching for receipts and renewal emails',
      'Matching charges to services',
      'Checking for price increases',
      'Looking for signs of life (logins, activity)',
    ];
    const order = [...state.subs].sort(() => Math.random() - 0.5);
    const total = order.length;
    const fast = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = fast ? 60 : 380;
    let i = 0;

    status.textContent = phases[0];
    const timer = setInterval(() => {
      if (i < total) {
        const s = order[i];
        const li = el('li');
        const left = el('span');
        left.appendChild(el('strong', null, s.name));
        if (isFlagged(s)) { left.appendChild(document.createTextNode(' ')); left.appendChild(pill(s.flags[0])); }
        li.appendChild(left);
        li.appendChild(el('span', 'feed-amt', money(s.amount) + (s.cycle === 'yearly' ? '/yr' : '/mo')));
        feed.prepend(li);
        while (feed.children.length > 4) feed.lastElementChild.remove();
        i++;
        count.textContent = String(i);
        const p = Math.round((i / total) * 100);
        fill.style.width = p + '%';
        bar.setAttribute('aria-valuenow', String(p));
        status.textContent = phases[Math.min(phases.length - 1, Math.floor((i / total) * phases.length))];
      } else {
        clearInterval(timer);
        status.textContent = 'Done. Brace yourself.';
        setTimeout(() => {
          scanning = false;
          state.scanned = true;
          persist();
          show('dashboard');
        }, fast ? 100 : 700);
      }
    }, tick);
  }

  // ---------------------------------------------------------------------------
  // Dashboard
  // ---------------------------------------------------------------------------
  function totals() {
    const active = state.subs.filter((s) => !s.cancelled);
    const monthlyTotal = active.reduce((a, s) => a + monthly(s), 0);
    const waste = active.reduce((a, s) => a + s.waste, 0);
    const saved = state.subs.filter((s) => s.cancelled).reduce((a, s) => a + monthly(s) * 12, 0);
    const flagged = active.filter(isFlagged).length;
    return { monthlyTotal, yearly: monthlyTotal * 12, waste, saved, flagged, count: active.length };
  }

  function matches(s) {
    const f = state.filter;
    if (f === 'cancelled' && !s.cancelled) return false;
    if (f !== 'cancelled' && f !== 'all' && s.cancelled) return false;
    if (f === 'flagged' && !isFlagged(s)) return false;
    if (['unused', 'forgotten', 'priceup'].includes(f) && !s.flags.includes(f)) return false;
    const q = state.query.trim().toLowerCase();
    if (q && !(s.name + ' ' + s.category + ' ' + s.plan).toLowerCase().includes(q)) return false;
    return true;
  }

  function counts() {
    const c = { all: state.subs.length, flagged: 0, unused: 0, forgotten: 0, priceup: 0, cancelled: 0 };
    state.subs.forEach((s) => {
      if (s.cancelled) { c.cancelled++; return; }
      if (isFlagged(s)) c.flagged++;
      s.flags.forEach((f) => { c[f]++; });
    });
    return c;
  }

  function renderDashboard() {
    const t = totals();
    $('#headlineMonthly').textContent = money0(t.monthlyTotal);
    $('#headlineSub').textContent = t.flagged
      ? `${t.count} active subscriptions. ${t.flagged} of them look like a waste of ${money0(t.waste)} a year.`
      : `${t.count} active subscriptions, and nothing flagged. Clean.`;
    $('#statMonthly').textContent = money(t.monthlyTotal);
    $('#statYearly').textContent = money0(t.yearly);
    $('#statWaste').textContent = money0(t.waste);
    $('#statSaved').textContent = money0(t.saved);

    const c = counts();
    $$('[data-count]').forEach((n) => { n.textContent = c[n.dataset.count]; });
    $$('#filters .chip').forEach((b) => {
      const on = b.dataset.filter === state.filter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });

    const list = $('#subList');
    list.innerHTML = '';
    const items = state.subs
      .filter(matches)
      .sort((a, b) => (a.cancelled - b.cancelled) || (isFlagged(b) - isFlagged(a)) || (b.waste - a.waste) || (monthly(b) - monthly(a)));

    items.forEach((s) => list.appendChild(renderSub(s)));
    $('#emptyState').hidden = items.length > 0;
  }

  function renderSub(s) {
    const li = el('li', 'sub' + (isFlagged(s) && !s.cancelled ? ' is-flagged' : '') + (s.cancelled ? ' is-cancelled' : ''));

    const logo = el('div', 'sub-logo', s.name.charAt(0));
    logo.style.background = s.color;
    logo.setAttribute('aria-hidden', 'true');
    li.appendChild(logo);

    const main = el('div', 'sub-main');
    const top = el('div', 'sub-top');
    top.appendChild(el('span', 'sub-name', s.name));
    if (s.cancelled) top.appendChild(pill('cancelled'));
    else s.flags.forEach((f) => top.appendChild(pill(f, f === 'priceup' ? pct(s) : '')));
    main.appendChild(top);
    const renew = s.cancelled ? 'Cancelled' : `Renews ${s.renewsInDays === 0 ? 'today' : s.renewsInDays === 1 ? 'tomorrow' : 'in ' + s.renewsInDays + ' days'}`;
    main.appendChild(el('div', 'sub-meta', `${s.plan} · ${s.category} · ${renew}`));
    const reason = !s.cancelled && reasonFor(s);
    if (reason) main.appendChild(el('div', 'sub-reason', reason));
    li.appendChild(main);

    const price = el('div', 'sub-price');
    if (s.flags.includes('priceup')) price.appendChild(el('div', 'sub-old', money(avg(s.history))));
    price.appendChild(el('div', 'sub-amt', money(s.amount)));
    price.appendChild(el('div', 'sub-cycle', s.cycle === 'yearly' ? `per year (${money(monthly(s))}/mo)` : 'per month'));
    li.appendChild(price);

    const action = el('div', 'sub-action');
    if (s.cancelled) {
      const undo = el('button', 'btn btn-ghost btn-sm', 'Undo');
      undo.addEventListener('click', () => setCancelled(s.id, false));
      action.appendChild(undo);
    } else {
      const btn = el('button', 'btn btn-sm' + (isFlagged(s) ? '' : ' btn-ghost'), 'Cancel it');
      btn.setAttribute('aria-label', 'Draft cancellation for ' + s.name);
      btn.addEventListener('click', () => openModal(s.id));
      action.appendChild(btn);
    }
    li.appendChild(action);
    return li;
  }

  function setCancelled(id, value) {
    const s = state.subs.find((x) => x.id === id);
    if (!s) return;
    s.cancelled = value;
    persist();
    renderDashboard();
    if (value) {
      const stat = $('#statSaved').closest('.stat');
      stat.classList.remove('stat-bump');
      void stat.offsetWidth; // restart the animation
      stat.classList.add('stat-bump');
      toast(`Nice. ${money0(monthly(s) * 12)} a year back in your pocket.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Cancellation draft modal
  // ---------------------------------------------------------------------------
  function draftFor(s) {
    const subject = `Cancel my ${s.name} subscription`;
    const lines = [
      `Hi ${s.name} team,`,
      '',
      `Please cancel my ${s.name} ${s.plan} subscription on the account linked to this email address, effective at the end of the current billing period. Please do not renew it or charge me again.`,
    ];
    if (s.flags.includes('priceup')) {
      lines.push('', `I noticed my price went from ${money(avg(s.history))} to ${money(s.amount)}, and I'm not willing to pay the higher rate.`);
    }
    if (s.category === 'Fitness') {
      lines.push('', 'I am sending this cancellation in writing as required by my membership agreement. Please keep it on file.');
    }
    lines.push(
      '',
      'Please reply to confirm the cancellation and the date of my final charge.',
      '',
      'Thanks,',
      '[Your name]',
    );
    return { subject, body: lines.join('\n') };
  }

  let lastFocus = null;
  function openModal(id) {
    const s = state.subs.find((x) => x.id === id);
    if (!s) return;
    state.openId = id;
    lastFocus = document.activeElement;
    const d = draftFor(s);
    $('#modalTitle').textContent = 'Cancel ' + s.name;
    $('#modalSave').textContent = `Cancelling saves you ${money0(monthly(s) * 12)} a year.`;
    $('#draftTo').textContent = s.cancel.to;
    $('#draftSubject').textContent = d.subject;
    $('#draftBody').textContent = d.body;
    $('#mailBtn').href = 'mailto:?subject=' + encodeURIComponent(d.subject) + '&body=' + encodeURIComponent(d.body);
    const ol = $('#guideSteps');
    ol.innerHTML = '';
    s.cancel.steps.forEach((step) => ol.appendChild(el('li', null, step)));
    $('.guide').open = false;
    $('#modal').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#copyBtn').focus();
  }

  function closeModal() {
    $('#modal').hidden = true;
    document.body.style.overflow = '';
    state.openId = null;
    if (lastFocus) lastFocus.focus();
  }

  async function copyDraft() {
    const text = `Subject: ${$('#draftSubject').textContent}\n\n${$('#draftBody').textContent}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = el('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (err) { /* ignore */ }
      ta.remove();
    }
    toast('Copied. Paste it, send it, done.');
  }

  // ---------------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) { show(go.dataset.go); return; }
    if (e.target.closest('[data-start-scan]')) startScan();
  });

  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    state.filter = b.dataset.filter;
    renderDashboard();
  });
  $('#search').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderDashboard();
  });

  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  $('#copyBtn').addEventListener('click', copyDraft);
  $('#markBtn').addEventListener('click', () => {
    const id = state.openId;
    closeModal();
    setCancelled(id, true);
  });
  document.addEventListener('keydown', (e) => {
    if ($('#modal').hidden) return;
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Tab') { // keep focus inside the modal
      const f = $$('#modal button, #modal a[href], #modal summary');
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  // Landing hero number matches the demo data.
  const heroTotal = $('.hero-card-total strong');
  if (heroTotal) heroTotal.textContent = money0(state.subs.reduce((a, s) => a + s.waste, 0)) + '/yr';

  $('#navDashboard').hidden = !state.scanned;

  // Expose the pure logic for quick console checks.
  window.Bloodhound = { RULES, computeFlags, yearlyWaste, monthly, state };
})();
