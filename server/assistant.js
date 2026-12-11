'use strict';
/**
 * Washivo assistant — answers customer questions from LIVE data.
 *
 * Two modes:
 *  1. llm  — set WASHIVO_LLM_URL + WASHIVO_LLM_KEY (+ optional WASHIVO_LLM_MODEL) to any
 *            OpenAI-compatible endpoint (Mistral, NIM, LiteLLM, OpenRouter…). The live data is
 *            injected as the system prompt, so answers stay grounded in this app's centres,
 *            prices, hours and the customer's own bookings.
 *  2. data — no key configured: a deterministic engine that answers the same questions from the
 *            same live data. It is not a language model, and the API says so (mode: 'data').
 */
const { get, all } = require('./db');

function lang(text) {
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu'; // Gujarati
  if (/[\u0900-\u097F]/.test(text)) return 'hi'; // Hindi
  return 'en';
}

function centreLine(c) {
  const svcs = all('SELECT name, price, duration_min FROM centre_services WHERE centre_id=? AND active=1 ORDER BY price ASC', c.id);
  const prices = svcs.map((s) => s.price);
  const range = prices.length ? `₹${Math.min(...prices)}–₹${Math.max(...prices)}` : 'price on request';
  return `${c.name} (${c.area}) · ${c.hours_open}–${c.hours_close} · ★${Number(c.rating).toFixed(1)} · ${range} · ${svcs.map((s) => s.name).join(', ')}`;
}

function liveData(user) {
  const centres = all("SELECT * FROM centres WHERE status='active' ORDER BY rating DESC");
  const services = all('SELECT centre_id, name, category, price, duration_min FROM centre_services WHERE active=1');
  const bookings = user
    ? all(`SELECT b.code, b.date, b.slot_start, b.status, b.stage, c.name AS centre, v.reg_no
           FROM bookings b JOIN centres c ON c.id=b.centre_id JOIN vehicles v ON v.id=b.vehicle_id
           WHERE b.user_id=? AND b.status IN ('confirmed','in_progress','pending_approval') ORDER BY b.date ASC LIMIT 5`, user.id)
    : [];
  return { centres, services, bookings };
}

function money(n) { return '₹' + Number(n).toLocaleString('en-IN'); }

function dataAnswer(q, user, d) {
  const L = lang(q);
  const t = q.toLowerCase();
  const pick = (gu, hi, en) => (L === 'gu' ? gu : L === 'hi' ? hi : en);
  const has = (...words) => words.some((w) => t.includes(w));

  // greeting
  if (has('hello', 'hi ', 'hey', 'નમસ્તે', 'નમસ્તે!', 'नमस्ते') && t.length < 24) {
    return pick('નમસ્તે! હું વોશિવો સહાયક છું. પૂછો: ભાવ, સમય, સેવાઓ, બુકિંગ સ્થિતિ કે રદ કરવું કેવી રીતે.',
                'नमस्ते! मैं वॉशिवो सहायक हूँ। पूछें: कीमत, समय, सेवाएँ, बुकिंग स्थिति या रद्द कैसे करें।',
                'Hi! I\'m the Washivo assistant. Ask me about prices, timings, services, your booking status or cancellations.');
  }

  // my booking / where is my car
  if (has('my booking', 'my car', 'where is', 'status', 'track', 'મારી', 'ક્યાં', 'સ્થિતિ', 'मेरी', 'कहाँ', 'स्थिति')) {
    if (!user) return pick('ટ્રેકિંગ જોવા માટે પહેલા લોગિન કરો.', 'ट्रैकिंग देखने के लिए पहले लॉगिन करें.', 'Please sign in to see your bookings and live tracking.');
    if (!d.bookings.length) return pick('તમારું કોઈ ચાલુ બુકિંગ નથી. નવું બુકિંગ કરવા હોમ સ્ક્રીન પરથી સેન્ટર પસંદ કરો.',
      'आपकी कोई चालू बुकिंग नहीं है। नई बुकिंग के लिए होम स्क्रीन से सेंटर चुनें।',
      'You have no active booking. Pick a centre on the home screen to book one.');
    const stages = { queued: 'queue', exterior: 'exterior wash', interior: 'interior cleaning', drying: 'drying', completed: 'done' };
    const lines = d.bookings.map((b) => `${b.code}: ${b.centre} · ${b.date} ${b.slot_start} · ${b.status === 'pending_approval' ? 'awaiting centre approval' : (stages[b.stage] || b.stage)}`);
    return pick('તમારાં બુકિંગ: ' + lines.join(' | '), 'आपकी बुकिंग: ' + lines.join(' | '), 'Your bookings: ' + lines.join(' | '));
  }

  // price
  if (has('price', 'cost', 'rate', 'charge', 'કિંમત', 'ભાવ', 'કેટલા', 'कीमत', 'कितना', 'दाम')) {
    const rows = d.centres.slice(0, 5).map((c) => {
      const svcs = d.services.filter((s) => s.centre_id === c.id);
      const min = Math.min(...svcs.map((s) => s.price));
      const max = Math.max(...svcs.map((s) => s.price));
      return `${c.name}: ${money(min)}–${money(max)}`;
    });
    return pick('સેવાના ભાવ: ' + rows.join(' · ') + '. બધા ભાવ એપમાં દેખાય છે, પેમેન્ટ ઓનલાઇન છે.',
      'सेवा की कीमतें: ' + rows.join(' · ') + '। सभी कीमतें ऐप में दिखती हैं, भुगतान ऑनलाइन है।',
      'Service prices: ' + rows.join(' · ') + '. Full price list is on each centre page; payment is online only.');
  }

  // hours / open
  if (has('time', 'hour', 'open', 'close', 'timing', 'સમય', 'ક્યારે', 'खुल', 'समय', 'बंद')) {
    const rows = d.centres.slice(0, 5).map((c) => `${c.name}: ${c.hours_open}–${c.hours_close}${c.weekly_off ? ` (off: ${c.weekly_off})` : ''}`);
    return pick('સેન્ટરના સમય: ' + rows.join(' · '),
      'सेंटर के समय: ' + rows.join(' · '),
      'Centre timings: ' + rows.join(' · '));
  }

  // address / location
  if (has('where', 'address', 'location', 'near', 'ક્યાં આવેલું', 'સરનામું', 'ક્યાં છે', 'पता', 'कहाँ है', 'नज़दीक')) {
    const rows = d.centres.slice(0, 5).map((c) => `${c.name} — ${c.address}`);
    return pick('સરનામાં: ' + rows.join(' | '), 'पते: ' + rows.join(' | '), 'Addresses: ' + rows.join(' | '));
  }

  // availability / slots
  if (has('slot', 'available', 'free', 'book', 'time slot', 'સ્લોટ', 'ખાલી', 'બુક', 'સ્લોટ ખાલી', 'स्लॉट', 'खाली', 'बुक')) {
    const c = d.centres[0];
    if (!c) return pick('હાલ કોઈ સેન્ટર ઉપલબ્ધ નથી.', 'अभी कोई सेंटर उपलब्ध नहीं है।', 'No centres are available right now.');
    return pick(`સ્લોટ બુકિંગ સ્ક્રીન પર તારીખ પ્રમાણે દેખાય છે — ભરાયેલા સ્લોટ બંધ દેખાય છે. ${c.name} ${c.hours_open}થી ${c.hours_close} સુધી ખુલ્લું છે.`,
      `स्लॉट बुकिंग स्क्रीन पर तारीख के अनुसार दिखते हैं — भरे स्लॉट बंद दिखते हैं। ${c.name} ${c.hours_open} से ${c.hours_close} तक खुला है।`,
      `Slots appear on the booking screen by date; taken slots show as blocked. ${c.name} is open ${c.hours_open}–${c.hours_close}.`);
  }

  // services
  if (has('service', 'wash', 'interior', 'exterior', 'clean', 'સેવા', 'વોશ', 'ધોવા', 'सेवा', 'वॉश', 'सफाई')) {
    const cats = { exterior: 'exterior wash', interior: 'interior cleaning', full: 'full car wash' };
    const c = d.centres[0];
    const rows = c ? d.services.filter((s) => s.centre_id === c.id).map((s) => `${s.name} (${cats[s.category] || s.category}) ${money(s.price)} · ${s.duration_min} min`) : [];
    return pick('સેવાઓ: ' + (rows.join(' · ') || 'એપમાં જુઓ') + '.',
      'सेवाएँ: ' + (rows.join(' · ') || 'ऐप में देखें') + '।',
      'Services: ' + (rows.join(' · ') || 'see the app') + '.');
  }

  // cancel / refund
  if (has('cancel', 'refund', 'money back', 'રદ', 'પૈસા', 'રિફંડ', 'रद्द', 'पैसे', 'रिफंड')) {
    return pick('રદ કરવું: બુકિંગ → રદ કરો. સ્લોટના 4 કલાક પહેલાં પૂરો રિફંડ, 4 કલાકમાં 50%. સેન્ટર જ સ્વીકારે નહીં તો પૂરો રિફંડ.',
      'रद्द करना: बुकिंग → रद्द करें। स्लॉट से 4 घंटे पहले पूरा रिफंड, 4 घंटे के भीतर 50%। सेंटर अस्वीकार करे तो पूरा रिफंड।',
      'To cancel: open the booking → Cancel. Full refund up to 4 hours before the slot, 50% within 4 hours. If the centre declines, you get a full refund.');
  }

  // payment
  if (has('pay', 'upi', 'card', 'payment', 'પેમેન્ટ', 'ચુકવણી', 'ભરવા', 'भुगतान', 'पेमेंट')) {
    return pick('પેમેન્ટ ફક્ત ઓનલાઇન — UPI, ડેબિટ કાર્ડ, ક્રેડિટ કાર્ડ. પેમેન્ટ થયા પછી જ બુકિંગ પક્કી થાય.',
      'भुगतान केवल ऑनलाइन — UPI, डेबिट कार्ड, क्रेडिट कार्ड। भुगतान के बाद ही बुकिंग पक्की होती है।',
      'Payment is online only — UPI, debit or credit card. The booking is confirmed after payment.');
  }

  // phone / contact
  if (has('phone', 'contact', 'call', 'નંબર', 'ફોન', 'संपर्क', 'नंबर')) {
    const rows = d.centres.filter((c) => c.phone).slice(0, 5).map((c) => `${c.name}: ${c.phone}`);
    return rows.length ? pick('સંપર્ક: ' + rows.join(' · '), 'संपर्क: ' + rows.join(' · '), 'Contact: ' + rows.join(' · '))
      : pick('સેન્ટર પેજ પર કૉલ બટન છે.', 'सेंटर पेज पर कॉल बटन है।', 'Each centre page has a call button.');
  }

  // fallback — summarise the catalogue
  const top = d.centres.slice(0, 3).map((c) => c.name).join(', ');
  return pick(`હું વોશિવો વિશે મદદ કરી શકું: સેન્ટર (${top}), ભાવ, સમય, સ્લોટ, બુકિંગ સ્થિતિ, રદ/રિફંડ, પેમેન્ટ.`,
    `मैं वॉशिवो के बारे में मदद कर सकता हूँ: सेंटर (${top}), कीमत, समय, स्लॉट, बुकिंग स्थिति, रद्द/रिफंड, भुगतान।`,
    `I can help with: centres (${top}), prices, timings, slots, your booking status, cancellations/refunds and payments.`);
}

function setting(name, fallback = '') {
  const row = get('SELECT value FROM app_settings WHERE key=?', name);
  return (row && row.value) || fallback;
}

async function llmAnswer(q, user, d) {
  // settings in the database win, so the model can be switched from the admin console
  const url = setting('llm_url', process.env.WASHIVO_LLM_URL || '');
  const key = setting('llm_key', process.env.WASHIVO_LLM_KEY || '');
  if (!url || !key) return null;
  const model = setting('llm_model', process.env.WASHIVO_LLM_MODEL || 'mistral-small-latest');
  const endpoint = /\/chat\/completions$/.test(url) ? url : url.replace(/\/$/, '') + '/chat/completions';

  // small local models are weak outside English — the deterministic engine is accurate there
  const langs = setting('llm_langs', 'en');
  if (!langs.split(',').map(s => s.trim()).includes(lang(q))) return null;
  const catalogue = d.centres.map((c) => ({
    name: c.name, area: c.area, address: c.address, phone: c.phone, hours: `${c.hours_open}-${c.hours_close}`,
    rating: Number(c.rating), services: d.services.filter((s) => s.centre_id === c.id).map((s) => ({ name: s.name, price: s.price, minutes: s.duration_min, category: s.category })),
  }));
  const priced = d.centres.map((c) => ({
    name: c.name,
    min: Math.min(...d.services.filter((s) => s.centre_id === c.id).map((s) => Number(s.price)).concat([Infinity])),
  })).filter((x) => Number.isFinite(x.min)).sort((a, b) => a.min - b.min);
  const cheapest = priced[0];
  const facts = [
    cheapest ? `cheapest centre = ${cheapest.name} at ₹${cheapest.min}` : '',
    `active centres = ${d.centres.length}`,
  ].filter(Boolean).join('; ');

  const sys = [
    'You are the Washivo assistant inside a car-wash booking app for Kalol, Gujarat.',
    'Answer in the language the customer writes in (Gujarati, Hindi or English). Be brief (max 3 sentences), warm and concrete.',
    'Use ONLY the data below for centres, prices, hours, services and the customer\'s bookings. Never invent a centre, price or slot.',
    'Payments are online-only (UPI/card). Cancelling >4h before the slot = full refund; within 4h = 50%; if the centre declines or cannot accept = full refund.',
    'Live status stages: queue → exterior wash → interior cleaning → drying → completed.',
    'When you talk about one of their bookings, always include its booking code (starts with WSH) so they can match it in the app.',
    'For slot availability, tell them to pick the date on the booking screen where taken slots appear blocked.',
    'FACTS (authoritative, never contradict): ' + facts,
    'DATA: ' + JSON.stringify({ centres: catalogue, myBookings: d.bookings }),
  ].join('\n');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Number(setting('llm_timeout_s', '15')) * 1000);
  try {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, temperature: 0.3, max_tokens: 220, messages: [{ role: 'system', content: sys }, { role: 'user', content: q }] }),
      signal: ctrl.signal,
    });
    if (!r.ok) return null;
    const j = await r.json();
    const reply = (j.choices?.[0]?.message?.content || '').trim();
    if (!reply) return null;
    // guard: any price the model quotes must exist in the live catalogue
    const prices = new Set(d.services.map((s) => String(Math.round(Number(s.price)))));
    const quoted = [...reply.matchAll(/₹\s?([0-9][0-9,]*)/g)].map((m) => String(Number(m[1].replace(/,/g, ''))));
    if (quoted.some((p) => !prices.has(p))) return null;
    // "cheapest" questions must name the actually cheapest centre and its price
    if (/cheap|lowest|budget|sasta|સસ્ત/i.test(q) && cheapest) {
      const namesIt = reply.toLowerCase().includes(cheapest.name.toLowerCase().slice(0, 12));
      const hasPrice = reply.includes(String(Math.round(cheapest.min)));
      if (!namesIt || !hasPrice) return null;
    }
    return reply;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

/* keep a local model warm so the first real question is not a 50-second wait */
async function warm() {
  const url = setting('llm_url', process.env.WASHIVO_LLM_URL || '');
  const key = setting('llm_key', process.env.WASHIVO_LLM_KEY || '');
  if (!url || !key) return false;
  const endpoint = /\/chat\/completions$/.test(url) ? url : url.replace(/\/$/, '') + '/chat/completions';
  try {
    const r = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: setting('llm_model', 'qwen2.5:3b'), max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] }),
      signal: AbortSignal.timeout(60000),
    });
    return r.ok;
  } catch { return false; }
}

async function answer(question, user) {
  const q = String(question || '').trim().slice(0, 500);
  if (!q) return { reply: 'Ask me anything about your car wash.', mode: 'data' };
  const d = liveData(user);
  const viaLlm = await llmAnswer(q, user, d);
  const withCode = (text) => {
    // only when the question is about THEIR wash — a price question must not get a booking code
    const personal = /\bmy\b|where is|how long|ready|queue|status/i.test(q);
    if (!personal) return text;
    const active = (d.bookings || []).find((b) => ['confirmed', 'in_progress', 'awaiting_approval'].includes(b.status));
    if (!active || !text || /WSH[A-Z0-9]{6,}/i.test(text)) return text;
    return `${text.replace(/\s+$/, '')} Booking ${active.code}${active.stage ? ` · ${String(active.stage).replace(/_/g, ' ')}` : ''}.`;
  };
  if (viaLlm) return { reply: withCode(viaLlm), mode: 'llm' };
  return { reply: withCode(dataAnswer(q, user, d)), mode: 'data' };
}

module.exports = {
  warm, answer, liveData, centreLine };
