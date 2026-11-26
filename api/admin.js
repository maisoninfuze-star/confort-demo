// The orders page, for the owner. One file: GET serves the page, POST serves
// the data behind a password.
//
// There is no database. Stripe already holds every order, so this reads from
// Stripe rather than keeping a second copy that could disagree with the money.
// Nothing here can move money: it lists, and it re-sends an email.
//
// Reached at /admin/ (a rewrite in vercel.json) or /api/admin/. Never linked
// from the storefront and served noindex, so it stays out of search results.
const crypto = require('crypto');
const { stripeKey } = require('./_stripe');
const mail = require('./_email');

const PASS = () => process.env.ADMIN_PASSWORD || '';
const MIN_PASS = 12;
const TTL = 8 * 3600; // one working day, then the owner signs in again

const json = (res, status, obj) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
};

// ── session token ──────────────────────────────────────────────────────────
// Signed with the password itself, so changing the password logs everyone out
// and no second secret has to be kept in sync.
function sign(exp) {
  return exp + '.' + crypto.createHmac('sha256', PASS()).update(String(exp)).digest('hex');
}
function valid(token) {
  const [exp, sig] = String(token || '').split('.');
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const want = Buffer.from(sign(Number(exp)).split('.')[1], 'utf8');
  const got = Buffer.from(sig, 'utf8');
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
// Compare digests, not the strings: equal-length buffers whatever was typed,
// so a wrong password cannot be measured against a right one.
function passwordMatches(given) {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(PASS()).digest();
  return crypto.timingSafeEqual(a, b);
}
const cookieOf = (req, name) => {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
};

// ── Stripe, read-only except for the one re-send ───────────────────────────
async function sGet(key, path) {
  const r = await fetch('https://api.stripe.com' + path, {
    headers: { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64') },
  });
  const j = await r.json().catch(() => null);
  return { ok: r.ok, j };
}

const DETAIL_CAP = 30; // how many orders get their line items fetched

async function report(key, mode, host) {
  const list = await sGet(key, '/v1/checkout/sessions?limit=100&expand[]=data.payment_intent');
  if (!list.ok) {
    return { error: 'stripe', detail: list.j && list.j.error && list.j.error.message };
  }
  const all = (list.j && list.j.data) || [];
  const paid = all.filter((s) => s.payment_status === 'paid');

  // Line items come one call per order, so only the orders actually shown get
  // them. The page says so rather than pretending the rest have none.
  const detailed = paid.slice(0, DETAIL_CAP);
  const items = await Promise.all(detailed.map(async (s) => {
    const r = await sGet(key, '/v1/checkout/sessions/' + s.id + '/line_items?limit=20');
    return r.ok && r.j ? (r.j.data || []) : null;
  }));

  const orders = detailed.map((s, i) => {
    const cd = s.customer_details || {};
    const ship = (s.shipping_details && s.shipping_details.address) || cd.address || {};
    const pi = typeof s.payment_intent === 'object' ? s.payment_intent : null;
    return {
      id: s.id,
      no: mail.orderNo(s),
      created: s.created,
      live: !!s.livemode,
      total: s.amount_total,
      tax: (s.total_details && s.total_details.amount_tax) || 0,
      currency: s.currency,
      name: cd.name || null,
      email: cd.email || null,
      phone: cd.phone || null,
      address: [ship.line1, ship.line2, [ship.city, ship.state, ship.postal_code].filter(Boolean).join(' ')]
        .filter(Boolean),
      lang: (s.metadata && s.metadata.lang) || 'fr',
      fulfil: (s.metadata && s.metadata.fulfil) || null,
      items: (items[i] || []).map((li) => ({
        d: li.description, q: li.quantity, amount: li.amount_total,
      })),
      itemsUnknown: items[i] === null,
      mailed: (pi && pi.metadata && pi.metadata.mcs_mail) || null,
      mailedAt: (pi && pi.metadata && pi.metadata.mcs_mail_at) || null,
      pi: pi ? pi.id : (typeof s.payment_intent === 'string' ? s.payment_intent : null),
    };
  });

  const now = Math.floor(Date.now() / 1000);
  const since = (d) => paid.filter((s) => s.created > now - d * 86400);
  const sum = (xs) => xs.reduce((a, s) => a + (s.amount_total || 0), 0);

  const hooks = await sGet(key, '/v1/webhook_endpoints?limit=100');
  const endpoints = hooks.ok && hooks.j
    ? (hooks.j.data || []).map((w) => ({
        url: w.url, status: w.status, events: w.enabled_events,
        // a webhook aimed at a host this deployment does not answer on is a
        // webhook whose deliveries go nowhere
        thisSite: String(w.url || '').includes(host),
      }))
    : null;

  return {
    mode,
    counts: {
      sessions: all.length,
      paid: paid.length,
      abandoned: all.length - paid.length,
      d1: since(1).length, d7: since(7).length, d30: since(30).length,
    },
    revenue: { all: sum(paid), d7: sum(since(7)), d30: sum(since(30)), currency: 'cad' },
    orders,
    shown: orders.length,
    more: Math.max(0, paid.length - orders.length),
    health: {
      stripeMode: mode,
      webhooks: endpoints,
      ghl: { token: !!(process.env.GHL_TOKEN || process.env.GHL_API || process.env.GHL_API_KEY),
             location: !!process.env.GHL_LOCATION_ID },
      hookSecret: !!process.env.HOOK_SECRET,
      capi: !!process.env.META_CAPI_TOKEN,
      email: mail.config(),
    },
  };
}

// ── the page ───────────────────────────────────────────────────────────────
const PAGE = `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Commandes — Meuble Confort &amp; Style</title>
<style>
  :root{--paper:#f4f4f3;--surface:#fff;--ink:#0d0d0d;--ink2:#3d3d3d;--ink3:#6e6e6e;
    --line:#e2e2e0;--brand:#bb3500;--ok:#0d0d0d;--bad:#bb3500}
  @media (prefers-color-scheme:dark){:root{--paper:#0e0e0e;--surface:#1a1a1a;--ink:#f2f1f0;
    --ink2:#adadaa;--ink3:#7e7e7b;--line:#282828;--brand:#e8724a;--ok:#f2f1f0;--bad:#e8724a}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--paper);color:var(--ink);
    font:400 15px/1.55 "Helvetica Neue",Arial,sans-serif;-webkit-text-size-adjust:100%}
  .wrap{max-width:1040px;margin:0 auto;padding:0 16px 72px}
  header{background:#050505;color:#fff;border-bottom:2px solid var(--brand);margin-bottom:28px}
  header .wrap{padding-top:20px;padding-bottom:20px;display:flex;flex-wrap:wrap;gap:12px;
    align-items:baseline;justify-content:space-between}
  h1{font:400 26px/1.1 Georgia,serif;margin:0;letter-spacing:-.02em}
  .eyebrow{font:500 10px/1 "Helvetica Neue",Arial,sans-serif;letter-spacing:.22em;
    text-transform:uppercase;color:#e8724a;margin:0 0 9px}
  .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  button{font:inherit;cursor:pointer}
  .btn{background:var(--brand);color:#fff;border:0;padding:11px 18px;letter-spacing:.04em}
  .btn:disabled{opacity:.5;cursor:default}
  .btn-q{background:transparent;color:var(--ink);border:1px solid var(--line);padding:7px 12px;font-size:13px}
  input{font:inherit;padding:11px 12px;border:1px solid var(--line);background:var(--surface);
    color:var(--ink);width:100%;max-width:320px}
  .card{background:var(--surface);border:1px solid var(--line);padding:18px;margin-bottom:14px}
  .stats{display:grid;gap:1px;background:var(--line);border:1px solid var(--line);margin-bottom:22px;
    grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
  .stat{background:var(--surface);padding:15px 17px}
  .stat b{display:block;font:400 26px/1.1 Georgia,serif;letter-spacing:-.02em}
  .stat span{display:block;margin-top:6px;font-size:10px;letter-spacing:.16em;
    text-transform:uppercase;color:var(--ink3)}
  h2{font:400 19px/1.2 Georgia,serif;margin:30px 0 12px}
  .ord{background:var(--surface);border:1px solid var(--line);padding:16px 18px;margin-bottom:10px}
  .ord-top{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:baseline;justify-content:space-between}
  .ord-who{font-weight:600}
  .ord-amt{font-weight:600;color:var(--brand);white-space:nowrap}
  .ord-meta{color:var(--ink3);font-size:13px;margin-top:3px}
  .ord-meta a{color:var(--brand)}
  .li{display:flex;justify-content:space-between;gap:14px;padding:5px 0;
    border-top:1px solid var(--line);font-size:14px;color:var(--ink2)}
  .li span:last-child{white-space:nowrap}
  .li:first-of-type{margin-top:11px}
  .tag{display:inline-block;font-size:10px;letter-spacing:.12em;text-transform:uppercase;
    padding:3px 7px;border:1px solid var(--line);color:var(--ink3);margin-right:5px}
  .tag.on{background:#0d0d0d;color:#fff;border-color:#0d0d0d}
  .tag.off{background:var(--brand);color:#fff;border-color:var(--brand)}
  .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px}
  .hl{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 14px;padding:8px 0;
    border-bottom:1px solid var(--line);font-size:14px}
  .hl:last-child{border-bottom:0}
  .hl b{font-weight:600;overflow-wrap:anywhere;text-align:right}
  .hl .mono{font-size:12px}
  .good{color:var(--ok)} .warn{color:var(--bad);font-weight:600}
  .msg{padding:11px 14px;border:1px solid var(--brand);color:var(--brand);margin:14px 0;font-size:14px}
  .muted{color:var(--ink3);font-size:13px}
  [hidden]{display:none!important}
</style></head>
<body>
<header><div class="wrap">
  <div><p class="eyebrow">Meuble Confort &amp; Style</p><h1>Commandes</h1></div>
  <button class="btn-q" id="out" hidden style="color:#fff;border-color:#444">Se déconnecter</button>
</div></header>

<div class="wrap">
  <section id="gate">
    <div class="card" style="max-width:420px">
      <p style="margin:0 0 14px">Mot de passe</p>
      <form id="f"><input type="password" id="pw" autocomplete="current-password" autofocus>
      <div class="row"><button class="btn" type="submit">Entrer</button></div></form>
      <p class="msg" id="err" hidden></p>
    </div>
  </section>

  <section id="app" hidden>
    <div class="stats" id="stats"></div>
    <div id="alerts"></div>
    <h2>Dernières commandes payées</h2>
    <div id="orders"></div>
    <p class="muted" id="more"></p>
    <h2>État des branchements</h2>
    <div class="card" id="health"></div>
    <div class="card">
      <p style="margin:0 0 10px"><b>Envoyer un courriel de test</b></p>
      <p class="muted" style="margin:0 0 12px">Une fausse commande de 1 380 $ envoyée à l’adresse ci-dessous. Aucun client n’est touché.</p>
      <input type="email" id="testto" placeholder="vous@exemple.com">
      <div class="row"><button class="btn-q" id="testbtn">Envoyer le test</button>
        <span class="muted" id="testout"></span></div>
    </div>
    <p class="muted" style="margin-top:22px">Les données viennent de Stripe à chaque chargement. Cette page ne conserve rien.</p>
  </section>
</div>

<script>
var $ = function(id){ return document.getElementById(id); };
var money = function(c, cur){
  // no narrow no-break space here: Georgia has no glyph for it and the
  // thousands separator silently disappears
  var v = ((c||0)/100).toLocaleString('fr-CA',{minimumFractionDigits:2,maximumFractionDigits:2});
  return v + (cur && String(cur).toLowerCase() !== 'cad' ? ' ' + String(cur).toUpperCase() : ' $');
};
var esc = function(s){
  return String(s==null?'':s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
};
var when = function(ts){
  var d = new Date(ts*1000);
  return d.toLocaleString('fr-CA',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
};

async function call(action, extra){
  var r = await fetch(location.pathname, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify(Object.assign({action:action}, extra||{}))
  });
  return { status:r.status, body: await r.json().catch(function(){ return null; }) };
}

$('f').addEventListener('submit', async function(e){
  e.preventDefault();
  $('err').hidden = true;
  var out = await call('login', { password: $('pw').value });
  if (out.status !== 200) {
    $('err').textContent = (out.body && out.body.why) || 'Mot de passe refusé.';
    $('err').hidden = false; return;
  }
  $('pw').value = '';
  load();
});

$('out').addEventListener('click', async function(){ await call('logout'); location.reload(); });

function tagFor(o){
  if (o.mailed) return '<span class="tag on">Courriels envoyés</span>';
  return '<span class="tag off">Aucun courriel</span>';
}

function render(d){
  $('gate').hidden = true; $('app').hidden = false; $('out').hidden = false;

  $('stats').innerHTML = [
    ['<b>'+d.counts.paid+'</b><span>commandes payées</span>'],
    ['<b>'+money(d.revenue.all,'cad')+'</b><span>encaissé en tout</span>'],
    ['<b>'+d.counts.d30+'</b><span>30 derniers jours</span>'],
    ['<b>'+d.counts.abandoned+'</b><span>paniers abandonnés</span>']
  ].map(function(s){ return '<div class="stat">'+s+'</div>'; }).join('');

  var al = [];
  if (!d.health.email.keySet) al.push('Aucune clé Resend : <b>le site n’envoie aucun courriel</b>. Ajoutez RESEND_API_KEY.');
  else if (!d.health.email.fromVerified) al.push('Le domaine d’envoi n’est pas vérifié : les clients ne reçoivent rien. Réglez ORDER_EMAIL_FROM sur une adresse du domaine vérifié chez Resend.');
  var hooks = d.health.webhooks || [];
  if (hooks.length && !hooks.some(function(w){ return w.thisSite && w.status === 'enabled'; }))
    al.push('Aucun webhook Stripe actif ne pointe vers ce site : <b>les commandes payées ne déclenchent rien</b>.');
  var stale = hooks.filter(function(w){ return !w.thisSite; });
  if (stale.length) al.push(stale.length + ' webhook(s) Stripe pointent ailleurs et échouent à chaque commande.');
  if (d.mode !== 'live') al.push('Stripe est en mode <b>'+d.mode+'</b> : aucun vrai paiement n’est encaissé.');
  $('alerts').innerHTML = al.map(function(m){ return '<p class="msg">'+m+'</p>'; }).join('');

  $('orders').innerHTML = d.orders.length ? d.orders.map(function(o){
    var items = o.itemsUnknown
      ? '<div class="li"><span class="muted">Articles non chargés</span><span></span></div>'
      : o.items.map(function(li){
          return '<div class="li"><span>'+esc(li.d)+(li.q>1?' × '+li.q:'')+'</span><span>'+money(li.amount,o.currency)+'</span></div>';
        }).join('');
    var tel = o.phone ? '<a href="tel:'+esc(String(o.phone).replace(/[^\\d+]/g,''))+'">'+esc(o.phone)+'</a>' : '';
    var mailto = o.email ? '<a href="mailto:'+esc(o.email)+'">'+esc(o.email)+'</a>' : '';
    var wait = {stock:'En stock', order:'Sur commande — 2 à 3 semaines', mixed:'Mixte'}[o.fulfil] || '';
    return '<div class="ord">'
      + '<div class="ord-top"><span class="ord-who">'+esc(o.name||'—')+'</span>'
      + '<span class="ord-amt">'+money(o.total,o.currency)+'</span></div>'
      + '<div class="ord-meta">'+when(o.created)+' · <span class="mono">'+esc(o.no)+'</span>'
      + (o.live?'':' · <b>TEST</b>')+'</div>'
      + '<div class="ord-meta">'+[tel,mailto].filter(Boolean).join(' · ')+'</div>'
      + (o.address.length?'<div class="ord-meta">'+o.address.map(esc).join(', ')+'</div>':'')
      + (wait?'<div class="ord-meta">'+esc(wait)+'</div>':'')
      + items
      + '<div class="row">'+tagFor(o)
      + '<button class="btn-q" data-send="'+esc(o.id)+'">'+(o.mailed?'Renvoyer les courriels':'Envoyer les courriels')+'</button>'
      + '</div></div>';
  }).join('') : '<div class="card">Aucune commande payée pour l’instant.</div>';

  $('more').textContent = d.more
    ? d.more + ' commande(s) payée(s) plus anciennes ne sont pas affichées ici — elles sont dans Stripe.'
    : '';

  var h = d.health, lines = [];
  var yn = function(ok, good, bad){
    return '<span class="'+(ok?'good':'warn')+'">'+(ok?good:bad)+'</span>';
  };
  lines.push(['Mode Stripe', yn(d.mode==='live','live','test — pas de vrais paiements')]);
  lines.push(['Clé Resend', yn(h.email.keySet,'configurée','absente — aucun courriel ne part')]);
  lines.push(['Adresse d’envoi', esc(h.email.from) + ' ' + yn(h.email.fromVerified,'(domaine vérifié)','(non vérifié — clients non joignables)')]);
  lines.push(['Alertes de commande à', esc(h.email.owner)]);
  lines.push(['Secret du webhook', yn(h.hookSecret,'configuré','absent')]);
  lines.push(['GoHighLevel', yn(h.ghl.token && h.ghl.location,'connecté','non configuré')]);
  lines.push(['Meta CAPI', h.capi?'configuré':'non configuré']);
  (h.webhooks||[]).forEach(function(w){
    lines.push(['Webhook Stripe', '<span class="mono" style="font-size:12px">'+esc(w.url.split('?')[0])+'</span> '
      + yn(w.thisSite && w.status==='enabled', w.status, w.thisSite ? w.status : 'pointe ailleurs')]);
  });
  if (!(h.webhooks||[]).length) lines.push(['Webhook Stripe', '<span class="warn">aucun enregistré</span>']);
  $('health').innerHTML = lines.map(function(l){
    return '<div class="hl"><span>'+l[0]+'</span><b>'+l[1]+'</b></div>';
  }).join('');

  Array.prototype.forEach.call(document.querySelectorAll('[data-send]'), function(b){
    b.addEventListener('click', async function(){
      if (!confirm('Envoyer la confirmation au client et l’alerte au magasin pour cette commande ?')) return;
      b.disabled = true; b.textContent = 'Envoi…';
      var out = await call('resend', { id: b.getAttribute('data-send') });
      b.textContent = (out.body && out.body.ok) ? 'Envoyé' : 'Échec — ' + ((out.body && out.body.why) || out.status);
      if (out.body && out.body.ok) setTimeout(load, 900);
    });
  });
}

$('testbtn').addEventListener('click', async function(){
  var to = $('testto').value.trim();
  if (!to) { $('testout').textContent = 'Entrez une adresse.'; return; }
  $('testbtn').disabled = true; $('testout').textContent = 'Envoi…';
  var out = await call('emailtest', { to: to });
  var b = out.body || {};
  $('testout').textContent = b.ok
    ? 'Envoyé. Vérifiez la boîte de réception (et les indésirables).'
    : 'Échec : ' + (b.why || out.status);
  $('testbtn').disabled = false;
});

async function load(){
  var out = await call('orders');
  if (out.status === 401) { $('gate').hidden = false; $('app').hidden = true; $('out').hidden = true; return; }
  if (out.status !== 200) {
    $('gate').hidden = false;
    $('err').textContent = (out.body && out.body.why) || 'Stripe n’a pas répondu.';
    $('err').hidden = false; return;
  }
  render(out.body);
}
load();
</script>
</body></html>`;

// ── handler ────────────────────────────────────────────────────────────────
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method === 'GET') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(PAGE);
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });

  // No password configured means no page. Never a default, never a blank one:
  // this lists customers' names, addresses and phone numbers.
  if (PASS().length < MIN_PASS) {
    return json(res, 503, { why: 'ADMIN_PASSWORD manquant ou trop court (' + MIN_PASS + ' caractères minimum).' });
  }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  const action = (body && body.action) || '';

  if (action === 'login') {
    if (!passwordMatches(body.password)) {
      await new Promise((r) => setTimeout(r, 400)); // a brute force should cost something
      return json(res, 401, { why: 'Mot de passe refusé.' });
    }
    const exp = Math.floor(Date.now() / 1000) + TTL;
    res.setHeader('Set-Cookie',
      'mcs_admin=' + encodeURIComponent(sign(exp)) + '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=' + TTL);
    return json(res, 200, { ok: true });
  }
  if (action === 'logout') {
    res.setHeader('Set-Cookie', 'mcs_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
    return json(res, 200, { ok: true });
  }

  if (!valid(cookieOf(req, 'mcs_admin'))) return json(res, 401, { why: 'Session expirée.' });

  // A fake $0 order to one named address. No customer involved, no marker
  // written: this answers "can the site send mail at all" and nothing else.
  if (action === 'emailtest') {
    const to = String((body && body.to) || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return json(res, 400, { why: 'adresse invalide' });
    const fake = {
      id: 'cs_selftest_' + Date.now(), livemode: false, currency: 'cad',
      amount_total: 138000, payment_intent: 'pi_selftest',
      metadata: { lang: 'fr', fulfil: 'order' },
      customer_details: { email: to, name: 'Vérification site web', phone: '438-879-8019' },
      shipping_details: { address: { line1: '7566 rue Saint-Hubert', city: 'Montréal',
                                     state: 'QC', postal_code: 'H2R 2N6', country: 'CA' } },
      line_items: { data: [{ description: 'TEST — Lit-coffre IF-5720 — velours gris — King',
                             quantity: 1, amount_total: 138000 }] },
    };
    const owner = await mail.sendOwner(fake, to).catch((e) => ({ error: String(e && e.message) }));
    const customer = await mail.sendCustomer(fake).catch((e) => ({ error: String(e && e.message) }));
    const ok = !!(owner.sent || customer.sent);
    return json(res, ok ? 200 : 502, {
      ok, to, owner, customer, config: mail.config(),
      why: ok ? undefined : (owner.skipped || owner.detail || customer.skipped || customer.detail || 'refusé'),
    });
  }

  const { key, mode } = stripeKey();
  if (!key) return json(res, 500, { why: 'Aucune clé Stripe pour le mode ' + mode + '.' });
  const host = req.headers.host || 'www.meublesconfortstyles.com';

  if (action === 'orders') {
    const out = await report(key, mode, host);
    return json(res, out.error ? 502 : 200, out);
  }

  // The one thing this page writes. It mails a real customer, so it only ever
  // acts on a PAID session re-fetched from Stripe — never on anything the
  // browser describes.
  if (action === 'resend') {
    const id = String((body && body.id) || '');
    if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return json(res, 400, { why: 'identifiant invalide' });
    const got = await sGet(key, '/v1/checkout/sessions/' + id + '?expand[]=line_items&expand[]=payment_intent');
    if (!got.ok || !got.j) return json(res, 502, { why: 'Stripe n’a pas trouvé cette commande.' });
    const s = got.j;
    if (s.payment_status !== 'paid') return json(res, 400, { why: 'Cette session n’a pas été payée.' });
    const owner = await mail.sendOwner(s).catch((e) => ({ error: String(e && e.message) }));
    const customer = await mail.sendCustomer(s).catch((e) => ({ error: String(e && e.message) }));
    const mark = [owner.sent ? 'owner' : null, customer.sent ? 'customer' : null].filter(Boolean).join('+');
    if (mark) {
      const q = new URLSearchParams();
      q.set('metadata[mcs_mail]', mark);
      q.set('metadata[mcs_mail_at]', new Date().toISOString());
      await fetch('https://api.stripe.com/v1/payment_intents/' + mail.piId(s), {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: q.toString(),
      }).catch(() => null);
    }
    return json(res, mark ? 200 : 502, {
      ok: !!mark, mark,
      why: mark ? undefined : (customer.skipped || owner.skipped || customer.detail || owner.detail || 'envoi refusé'),
      owner, customer,
    });
  }

  return json(res, 400, { why: 'action inconnue' });
};
