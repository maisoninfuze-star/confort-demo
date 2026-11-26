// Order email. Underscore-prefixed, so Vercel does not route it.
//
// Nothing in this project sent mail until now: a buyer paid and heard nothing,
// and the store learned about the sale by opening Stripe. Stripe's own receipt
// is a Dashboard toggle we cannot see, test or word — and a receipt is not an
// order confirmation. A furniture order needs to say when the thing arrives.
//
// So the webhook sends both emails itself, through Resend, from an address on
// the store's own domain. Both are best-effort: a mail failure is reported and
// shown on the admin page, never allowed to undo a paid order.
const RESEND = 'https://api.resend.com/emails';

const key = () => process.env.RESEND_API_KEY || null;
// Until the domain is verified at Resend, onboarding@resend.dev delivers only
// to the account's own address. That is enough for the owner alert and wrong
// for customers, which is why sendCustomer() refuses to use it.
const FROM = () => process.env.ORDER_EMAIL_FROM || 'onboarding@resend.dev';
const FROM_NAME = 'Meuble Confort & Style';
const OWNER = () => process.env.ORDER_EMAIL_TO || 'meubleconfortstyle@gmail.com';
const REPLY = () => process.env.ORDER_REPLY_TO || 'meubleconfortstyle@gmail.com';
const PHONE = '438-879-8019';
const SITE = 'https://www.meublesconfortstyles.com';

const verifiedFrom = () => !/@resend\.dev$/i.test(FROM());

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function money(cents, lang) {
  const v = (cents || 0) / 100;
  return lang === 'en'
    ? '$' + v.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    // plain no-break space: an email client substitutes its own font, and a
    // font without U+202F drops the separator instead of falling back
    : v.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $';
}

// What the buyer was told on the product page, carried through checkout so the
// email repeats it rather than inventing a date. 'mixed' is its own answer: a
// cart holding one of each must not promise the faster of the two.
const WAIT = {
  fr: {
    stock: 'Tout est en stock à notre entrepôt de Montréal. On vous appelle pour fixer le jour de livraison.',
    order: 'Ces pièces sont sur commande : comptez 2 à 3 semaines. On vous appelle dès qu’elles arrivent pour fixer la livraison.',
    mixed: 'Une partie de votre commande est en stock, le reste est sur commande (2 à 3 semaines). On vous appelle pour organiser la livraison — en une fois ou en deux, comme vous préférez.',
  },
  en: {
    stock: 'Everything is in stock at our Montréal warehouse. We will call you to book your delivery day.',
    order: 'These pieces are made to order: allow 2 to 3 weeks. We will call you as soon as they arrive to book the delivery.',
    mixed: 'Part of your order is in stock, the rest is made to order (2 to 3 weeks). We will call you to arrange delivery — in one trip or two, whichever you prefer.',
  },
};

const T = {
  fr: {
    subject: (n) => 'Votre commande est confirmée — ' + n,
    h: 'Merci, votre commande est confirmée',
    lede: 'Votre paiement est accepté. Voici ce que nous préparons pour vous.',
    items: 'Votre commande', total: 'Total', tax: 'TPS et TVQ incluses',
    deliver: 'La livraison', ship: 'Adresse de livraison',
    assembled: 'On monte le meuble à l’étage et on l’assemble chez vous. La livraison est gratuite dès 400 $ à Montréal, Laval et Longueuil.',
    helpH: 'Une question ?',
    help: 'Appelez-nous au ' + PHONE + ', du lundi au samedi de 10 h à 18 h et le dimanche de 11 h à 17 h. Vous pouvez aussi simplement répondre à ce courriel.',
    ret: 'Retours et garantie',
    order_no: 'Numéro de commande',
    foot: 'Meuble Confort & Style · Montréal, QC · ' + PHONE,
  },
  en: {
    subject: (n) => 'Your order is confirmed — ' + n,
    h: 'Thank you, your order is confirmed',
    lede: 'Your payment went through. Here is what we are preparing for you.',
    items: 'Your order', total: 'Total', tax: 'GST and QST included',
    deliver: 'Delivery', ship: 'Delivery address',
    assembled: 'We carry it up your stairs and assemble it in your home. Delivery is free from $400 in Montréal, Laval and Longueuil.',
    helpH: 'Any questions?',
    help: 'Call us at ' + PHONE + ', Monday to Saturday 10am–6pm and Sunday 11am–5pm. You can also just reply to this email.',
    ret: 'Returns and warranty',
    order_no: 'Order number',
    foot: 'Meuble Confort & Style · Montréal, QC · ' + PHONE,
  },
};

// One inline-styled table. Email clients have no cascade worth relying on and
// several strip <style> entirely, so every rule lives on the element.
const WRAP = (inner) => `<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f3;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e2e0">
${inner}
</table></td></tr></table></body></html>`;

const HEAD = (title) => `<tr><td style="background:#0d0d0d;padding:22px 26px">
  <div style="font:500 11px/1 'Helvetica Neue',Arial,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#e8724a">Meuble Confort &amp; Style</div>
  <div style="font:400 24px/1.25 Georgia,serif;color:#ffffff;margin-top:10px">${esc(title)}</div>
</td></tr>`;

const FOOT = (t) => `<tr><td style="padding:18px 26px;border-top:1px solid #e2e2e0;background:#fafaf9">
  <div style="font:400 12px/1.6 'Helvetica Neue',Arial,sans-serif;color:#6e6e6e">${esc(t.foot)}</div>
</td></tr>`;

function itemRows(items, lang) {
  return items.map((li) => `<tr>
    <td style="padding:9px 0;border-bottom:1px solid #eeeeec;font:400 14px/1.45 'Helvetica Neue',Arial,sans-serif;color:#0d0d0d">
      ${esc(li.description)}${li.quantity > 1 ? ' <span style="color:#6e6e6e">× ' + li.quantity + '</span>' : ''}
    </td>
    <td align="right" style="padding:9px 0 9px 14px;border-bottom:1px solid #eeeeec;font:400 14px/1.45 'Helvetica Neue',Arial,sans-serif;color:#0d0d0d;white-space:nowrap">
      ${esc(money(li.amount_total, lang))}
    </td></tr>`).join('');
}

function addressLines(s) {
  const ship = (s.shipping_details && s.shipping_details.address) || (s.customer_details && s.customer_details.address) || {};
  return [ship.line1, ship.line2, [ship.city, ship.state, ship.postal_code].filter(Boolean).join(' ')]
    .filter(Boolean);
}

// Stripe ids are long and unquotable over the phone. The last 8 characters are
// enough to find the order and short enough to read out loud.
const orderNo = (s) => String(s.id || '').slice(-8).toUpperCase();

// expand[]=payment_intent turns the field into an object; without the expand it
// is still the bare id. Both shapes reach here.
const piId = (s) => (typeof s.payment_intent === 'string'
  ? s.payment_intent
  : (s.payment_intent && s.payment_intent.id) || '');

function customerHtml(s, lang) {
  const t = T[lang];
  const items = (s.line_items && s.line_items.data) || [];
  const wait = WAIT[lang][(s.metadata && s.metadata.fulfil) || 'order'] || WAIT[lang].order;
  const addr = addressLines(s);
  const retUrl = SITE + (lang === 'fr' ? '/fr/retours/' : '/en/returns/');
  return WRAP(HEAD(t.h) + `<tr><td style="padding:26px">
  <p style="margin:0 0 20px;font:400 15px/1.65 'Helvetica Neue',Arial,sans-serif;color:#3d3d3d">${esc(t.lede)}</p>

  <div style="font:500 11px/1 'Helvetica Neue',Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#6e6e6e;margin-bottom:10px">${esc(t.items)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows(items, lang)}
    <tr><td style="padding:14px 0 0;font:600 16px/1.4 'Helvetica Neue',Arial,sans-serif;color:#0d0d0d">${esc(t.total)}</td>
        <td align="right" style="padding:14px 0 0;font:600 16px/1.4 'Helvetica Neue',Arial,sans-serif;color:#bb3500;white-space:nowrap">${esc(money(s.amount_total, lang))}</td></tr>
    <tr><td colspan="2" style="padding:3px 0 0;font:400 11px/1.4 'Helvetica Neue',Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#6e6e6e">${esc(t.tax)}</td></tr>
  </table>

  <div style="margin-top:26px;padding-top:20px;border-top:1px solid #e2e2e0">
    <div style="font:500 11px/1 'Helvetica Neue',Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#6e6e6e;margin-bottom:10px">${esc(t.deliver)}</div>
    <p style="margin:0 0 10px;font:400 15px/1.65 'Helvetica Neue',Arial,sans-serif;color:#0d0d0d">${esc(wait)}</p>
    <p style="margin:0;font:400 14px/1.6 'Helvetica Neue',Arial,sans-serif;color:#3d3d3d">${esc(t.assembled)}</p>
    ${addr.length ? `<p style="margin:14px 0 0;font:400 14px/1.55 'Helvetica Neue',Arial,sans-serif;color:#3d3d3d">
      <span style="color:#6e6e6e">${esc(t.ship)} :</span><br>${addr.map(esc).join('<br>')}</p>` : ''}
  </div>

  <div style="margin-top:26px;padding-top:20px;border-top:1px solid #e2e2e0">
    <div style="font:500 11px/1 'Helvetica Neue',Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#6e6e6e;margin-bottom:10px">${esc(t.helpH)}</div>
    <p style="margin:0;font:400 14px/1.65 'Helvetica Neue',Arial,sans-serif;color:#3d3d3d">${esc(t.help)}</p>
    <p style="margin:12px 0 0;font:400 13px/1.6 'Helvetica Neue',Arial,sans-serif;color:#6e6e6e">
      ${esc(t.order_no)} : <b style="color:#0d0d0d">${esc(orderNo(s))}</b> &nbsp;·&nbsp;
      <a href="${retUrl}" style="color:#bb3500">${esc(t.ret)}</a></p>
  </div>
</td></tr>` + FOOT(t));
}

function customerText(s, lang) {
  const t = T[lang];
  const items = (s.line_items && s.line_items.data) || [];
  const wait = WAIT[lang][(s.metadata && s.metadata.fulfil) || 'order'] || WAIT[lang].order;
  return [
    t.h, '', t.lede, '',
    t.items + ':',
    ...items.map((li) => ` - ${li.description}${li.quantity > 1 ? ' x ' + li.quantity : ''} — ${money(li.amount_total, lang)}`),
    '', `${t.total}: ${money(s.amount_total, lang)} (${t.tax})`,
    '', t.deliver + ': ' + wait, t.assembled,
    ...(addressLines(s).length ? ['', t.ship + ': ' + addressLines(s).join(', ')] : []),
    '', t.help, '', t.order_no + ': ' + orderNo(s), '', t.foot,
  ].join('\n');
}

function ownerHtml(s) {
  const cd = s.customer_details || {};
  const items = (s.line_items && s.line_items.data) || [];
  const addr = addressLines(s);
  const lang = (s.metadata && s.metadata.lang) === 'en' ? 'en' : 'fr';
  const fulfil = (s.metadata && s.metadata.fulfil) || 'order';
  const wait = { stock: 'En stock', order: 'Sur commande — 2 à 3 semaines', mixed: 'Mixte — une partie sur commande' }[fulfil] || fulfil;
  const row = (k, v) => v
    ? `<tr><td style="padding:5px 14px 5px 0;font:400 13px/1.5 'Helvetica Neue',Arial,sans-serif;color:#6e6e6e;white-space:nowrap">${esc(k)}</td>
          <td style="padding:5px 0;font:400 14px/1.5 'Helvetica Neue',Arial,sans-serif;color:#0d0d0d">${v}</td></tr>`
    : '';
  const tel = String(cd.phone || '').replace(/[^\d+]/g, '');
  return WRAP(HEAD('Nouvelle commande — ' + money(s.amount_total, 'fr')) + `<tr><td style="padding:26px">
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%">
    ${row('Client', esc(cd.name || '—'))}
    ${row('Téléphone', tel ? `<a href="tel:${esc(tel)}" style="color:#bb3500;font-weight:600">${esc(cd.phone)}</a>` : '')}
    ${row('Courriel', cd.email ? `<a href="mailto:${esc(cd.email)}" style="color:#bb3500">${esc(cd.email)}</a>` : '')}
    ${row('Livraison', addr.map(esc).join('<br>'))}
    ${row('Délai', esc(wait))}
    ${row('Langue', lang === 'fr' ? 'Français' : 'English')}
    ${row('Commande', esc(orderNo(s)))}
  </table>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;border-top:1px solid #e2e2e0;padding-top:4px">
    ${itemRows(items, 'fr')}
    <tr><td style="padding:14px 0 0;font:600 16px/1.4 'Helvetica Neue',Arial,sans-serif;color:#0d0d0d">Total encaissé</td>
        <td align="right" style="padding:14px 0 0;font:600 16px/1.4 'Helvetica Neue',Arial,sans-serif;color:#bb3500;white-space:nowrap">${esc(money(s.amount_total, 'fr'))}</td></tr>
    <tr><td colspan="2" style="padding:3px 0 0;font:400 11px/1.4 'Helvetica Neue',Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#6e6e6e">TPS et TVQ incluses${s.livemode ? '' : ' · PAIEMENT TEST'}</td></tr>
  </table>

  <p style="margin:24px 0 0;font:400 13px/1.6 'Helvetica Neue',Arial,sans-serif;color:#6e6e6e">
    <a href="${SITE}/admin/" style="color:#bb3500">Toutes les commandes</a> &nbsp;·&nbsp;
    <a href="https://dashboard.stripe.com/payments/${esc(piId(s))}" style="color:#bb3500">Voir dans Stripe</a><br>
    Répondez à ce courriel pour écrire directement au client.</p>
</td></tr>` + FOOT(T.fr));
}

async function post(payload) {
  const k = key();
  if (!k) return { skipped: 'RESEND_API_KEY not set' };
  const r = await fetch(RESEND, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) return { error: 'resend', status: r.status, detail: (j && (j.message || j.name)) || null };
  return { sent: true, id: j && j.id };
}

async function sendOwner(s, toOverride) {
  const cd = s.customer_details || {};
  return post({
    from: `${FROM_NAME} <${FROM()}>`,
    // the override exists for the self-test: a test addressed to you must
    // arrive at you, not at whatever ORDER_EMAIL_TO happens to be
    to: [toOverride || OWNER()],
    // the order email answers itself: hitting reply writes to the buyer
    reply_to: cd.email || undefined,
    subject: `Nouvelle commande — ${money(s.amount_total, 'fr')} — ${cd.name || 'client'}${s.livemode ? '' : ' (TEST)'}`,
    html: ownerHtml(s),
  });
}

async function sendCustomer(s) {
  const cd = s.customer_details || {};
  if (!cd.email) return { skipped: 'no customer email' };
  // An unverified sender can only reach the Resend account holder. Writing to
  // a customer from it would bounce silently, and a confirmation that bounces
  // is worse than none: say so instead, and let the admin page show it.
  if (!verifiedFrom()) return { skipped: 'ORDER_EMAIL_FROM is not on a verified domain' };
  const lang = (s.metadata && s.metadata.lang) === 'en' ? 'en' : 'fr';
  return post({
    from: `${FROM_NAME} <${FROM()}>`,
    to: [cd.email],
    reply_to: REPLY(),
    subject: T[lang].subject(orderNo(s)),
    html: customerHtml(s, lang),
    text: customerText(s, lang),
  });
}

module.exports = {
  sendOwner, sendCustomer, orderNo, money, piId,
  config: () => ({
    provider: 'resend',
    keySet: !!key(),
    from: FROM(),
    fromVerified: verifiedFrom(),
    owner: OWNER(),
  }),
};
