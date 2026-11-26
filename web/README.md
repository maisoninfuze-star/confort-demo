# Marquise — meubleconfort.com, rebuilt

A working bilingual storefront for **Meuble Confort & Style**, generated from the
store's own live catalogue. 362 pages, real products, real photography, real prices.

## Run it

```bash
python3 -m http.server 4173 --directory web/dist
```

Then open <http://localhost:4173/fr/>. (Or use the `marquise` config in
`.claude/launch.json`.)

## Rebuild it

```bash
cd web
curl -s "https://meubleconfort.com/products.json?limit=250" -o raw1.json
curl -s "https://meubleconfort.com/products.json?limit=250&page=2" -o raw2.json
python3 normalize.py     # raw feed  -> catalogue.json
python3 build.py         # catalogue -> dist/
```

### Which origin the build claims

Canonicals, hreflang, `og:` tags and the sitemap are absolute, so the build has
to be told where it lives:

```bash
python3 build.py                                          # production
SITE_URL=https://confort-demo.vercel.app python3 build.py # the demo
```

The committed `dist/` is built for the **demo** origin. Rebuild without
`SITE_URL` before pointing the real domain at it, or every canonical will send
crawlers to the demo.

| File | What it does |
|---|---|
| `normalize.py` | Parses the live feed: human names for the 24 SKU-titled products, one canonical category per item, dimensions pulled out of the description prose, colours/materials/features, variant options split back into Colour + Size, and the break-down model the fit check runs on. |
| `build.py` | Emits every page in both languages, plus `sitemap.xml`, `robots.txt` and `redirects.txt`. |
| `dist/assets/marquise.css` | The design system. Light and dark, both themes explicit. |
| `dist/assets/marquise.js` | Delivery dates, facets, gallery, variant pricing, fit check. |

## Brand

Colour is sampled from the store's own logo, not invented:

Black and red, at the client's request.

| Token | Light | Dark | Role |
|---|---|---|---|
| `--brand` | `#C62828` | `#E85A5F` | the red — the store's own theme primary |
| `--ink` | `#0D0D0D` | `#F2F1F0` | true black |
| `--paper` | `#F4F4F3` | `#0E0E0E` | neutral ground |

The red is not invented: `#C62828` is already the `--color-primary` in the
store's live Shopify theme. The `#B30000` announcement-bar red is retired so the
identity reads as a single red.

**Red is the only chroma in the system.** Stock, fit and warning states are
carried by weight and neutral value rather than by hue — the green "in stock"
chip and the amber "tight, but it goes" state are gone. That restraint is what
stops a red-and-black furniture site reading as a clearance flyer, which is
exactly the trap the current site fell into. If the semantic green is wanted
back for scannability, it is one token (`--signal`) in each theme block.

Every text pair clears WCAG AA in both themes; the numbers are checked, not
assumed.

Type: **Fraunces** for headlines, product names and reviews; **Familjen Grotesk**
for navigation, prices, buttons and body; **IBM Plex Mono** for labels, specs, SKUs
and dates. The serif carries what a person feels, the sans carries what they have
to read in order to buy.

The rust appears roughly three times on any page — a hairline before a section
label, one italic word in a headline, the underline on a link. That restraint is
what reads as high end; the photography does the selling.

## What's in it

- **`/fr/` and `/en/`** — both fully built and indexed, reciprocal `hreflang`, no
  translation widget. 10,668 internal links, zero broken.
- **Stock status on every card** — *En stock à Montréal* / *In stock in Montréal*,
  or *Sur commande — 2 à 3 semaines* when a product has no available variant.
  (Right now every product has at least one available variant, so the back-order
  chip never renders — the path is there for when stock runs out.)

  **Date-certain delivery is switched off.** `SHOW_DELIVERY_DATES = False` in
  `build.py`. The mechanic is still wired end to end — the weekday calculation,
  the 2pm cutoff, the cached-page guard — but nothing on the site claims a day.
  It needs two things the business does not have yet: inventory that is true at
  the SKU level, and a delivery calendar the site can read. Flip the flag when
  both exist and the chips go back to naming a weekday, with no other change.
- **Monthly price everywhere** — price ÷ 36, on cards and product pages.
- **The fit check** — on all 83 products whose dimensions could be parsed. It models
  how a piece actually comes apart: beds, tables and desks break into flat panels and
  clear almost anything; sectionals break into modules that keep their depth. When
  nothing fits it says so and gives the phone number rather than inventing options,
  and any alternatives it does offer stay in the same product family.
- **Real facets** — type, colour, material, price band, in stock, on sale. Filter
  state lives in the URL, so a filtered listing is a shareable link.
- **Schema** — `FurnitureStore` with hours and rating on the homepage, `Product` +
  `Offer` + `AggregateRating` on all 342 product pages, `BreadcrumbList` on listings.
- **`redirects.txt`** — 177 rules mapping every retired URL (`/collections/chanbre`,
  the emoji handle, all the `/products/if-XXXX` slugs) to its replacement.

## The hero

Three rooms pinned for the length of the section, cross-fading as you scroll,
with a rail on the right that is also navigation. Each panel names a room, gives
its live piece count and links to that category — the hero does work, it isn't
just atmosphere.

**The room photographs are AI-generated** (Higgsfield `soul_location`, three
scenes chosen from six variants, in `web/gen/`). They are art direction, not
inventory: no piece in them is a product the store actually sells. They are fine
as a hero — a hero sells a feeling, and every product image on the site is the
store's own — but **they must be replaced by a real shoot of the Saint-Hubert
showroom before launch**, and they must never migrate onto a product page.

Optimised to WebP at three widths, 242 KB for all nine files.

Progressive enhancement, in that order:

1. **No JavaScript** — an ordinary full-bleed hero showing room one. The section
   is a normal height; nothing is hidden waiting to be revealed.
2. **JavaScript** — the section becomes 280vh, the stage pins, the rooms
   cross-fade, the rail tracks.
3. **`prefers-reduced-motion`** — back to the static hero, and the scroll cue
   is hidden.

Two things worth knowing if you touch this code:

- The paint is driven by **both** a visibility-gated rAF loop and a scroll
  listener. Scroll events silently stopped reaching `window` once `html` had
  `overflow-x: hidden`, because that makes the root its own scroll container —
  it is now `overflow-x: clip`, which clips without creating one.
- Captions **do not cross-fade**; the outgoing one leaves before the incoming
  one arrives. Fading text over text turns two room names into mush.

## Buy now, pay later — removed

Klarna, Afterpay, Affirm and a 36-month lender plan used to appear on product
pages, in the footer payment row and as a comparison table on the financing
page. **None of them was ever connected.** A live Checkout Session for a $644
order offers exactly two things: card (Visa, Mastercard, Amex) and Apple Pay.

Advertising a method the customer cannot choose is a false claim, and in Québec
buy-now-pay-later is regulated as consumer credit, with French disclosure
obligations on top. So every mention is gone: the `BNPL` list, `bnpl_block()`,
the product-page financing line, the `pc-mo` card badge, the paint logic in
`marquise.js` and the provider names in the footer.

`/fr/financement/` and `/en/financing/` keep their URLs — 173 legacy redirects
and the nav point at them — but the page is now **Modes de paiement / Ways to
pay**: cards accepted, Apple Pay, Stripe security, taxes already in the price.

If a merchant account is approved later, the order is: enable it in Stripe,
**confirm it renders on a live session**, and only then put it on a page.

## Supplier promotions

IFDC publishes a seasonal sale sheet. **Its "Reg" column is the dealer cost x2
— the store's own markup — so the "Special" column is a RETAIL price, not a
cost.** This was checked against `supplier-cost.json` on the 15 items that
matched exactly before anything was published; read the other way, IF-6125
would have gone on sale at $1,799.98 against a regular price of $1,100. Check
it again on the next flyer. A wrong reading here halves the catalogue or
doubles it, and neither is something to learn from a customer.

`promo-bf2026.json` holds the products (pre-tax `price` = Special, `was` =
Reg) and `apply_promo.py` merges them into `catalogue.json`. It is
**idempotent**: it drops everything carrying `promo.id == 'bf2026'` before
writing, so re-running it never duplicates. It also reprices IF-9027, which
was already on the site as "Drift", instead of adding a second page for it.
Photos are resolved from `supplier-raw.json` by the entry's **name, not its
slug** — IFDC's slugs lie: `if-2610-1` is IF-2611 and `t-1230-c-1231` is
IF-1230.

    python3 apply_promo.py && python3 build.py

Use plain `python3`, not `python3 -I`: the pipeline needs Pillow from user
site-packages.

### Where the promotion appears

`build.py` treats the promotion as a **section of the site**, not as a price
change that happens to be visible on cards. One definition — `PROMO_ID`,
`PROMO_FROM`, `PROMO_SLUG`, `PROMO_LABEL`, `PROMO_COPY` — drives all of it:

| Where | What |
|---|---|
| `/fr/vendredi-fou/`, `/en/black-friday/` | the section: dark masthead, the window, the deepest cut, every promoted piece grouped by room, and three notes (back-order, taxes, what happens after) |
| top bar | takes the third slot, in place of "Boutique en ligne" |
| main nav | an entry between the rooms and Catalogue |
| footer | first link under Magasiner / Shop |
| home page | its own band under the hero, 8 pieces, linking to the section |
| product cards | a black `Vendredi fou` chip above the `-N%` chip |
| `redirects.txt` | the old Shopify `promotions` collection points at the section |

`PROMO_ON` is filled in by `main()` from the catalogue — count, deepest
discount, end date — so the masthead cannot claim a number the grid below it
contradicts. Everything above is gated on it: **when the window closes, every
entry point disappears in the same build as the prices.**

The section page is still built in both languages after the window closes. An
ad, an Instagram post or a printed flyer outlives the sale, and "it ended, here
is what is reduced now" is a better answer for those visitors than a 404. That
version is `noindex,follow` and lists the real current markdowns.

### The sale ends by itself

Each promoted product carries a `promo` block with an `ends` date.
`apply_promo_window()` in `build.py` reads `datetime.date.today()` before any
page, price map or structured data is written, and restores the regular price
— per size — once that date has passed. So the date lives in one place and the
page and `api/prices.json` can never disagree about which price is in force.

A static site has no clock of its own, so **the site must be rebuilt and
pushed once after the end date**:

    cd web && git pull --ff-only && python3 build.py
    cd .. && git add web/dist api/prices.json && git commit -m "Black Friday is over" && git push

The build prints `N promotions have ended` when it does this, and the summary
line changes from `Vendredi fou: 37 products...` to `no promotion running`. Any
build run after the end date is correct whether or not anyone remembers — the
risk is only that an old build stays deployed.

To see that end state before it happens, build with a faked clock. Redirect
**both** outputs: `DIST` alone is not enough, because `write_price_map()` wrote
to the real `api/prices.json` until `API_DIR` was added — a dry run repriced
the live checkout at regular price while the site was still on sale.

    API_DIR=/tmp/after python3 - <<'EOF'
    import sys, types, datetime; sys.path.insert(0, '.')
    import build
    class D(datetime.date):
        @classmethod
        def today(cls): return cls(2026, 12, 13)
    build.datetime = types.SimpleNamespace(date=D, timedelta=datetime.timedelta)
    build.DIST = '/tmp/after/dist'
    build.main()
    EOF

## Orders: the admin page and the two emails

Until 26 November 2026 **nothing in this project sent an email**. A buyer paid
and heard nothing back; the store learned about a sale by opening Stripe. The
only candidates were Stripe's own receipt — a Dashboard toggle nobody here can
see, test or word — and a GoHighLevel workflow that was never built. So the
site sends its own, and shows the owner what it sent.

### `/admin/` — the orders page

`api/admin.js`, reached through a rewrite in `vercel.json`. One file: `GET`
serves the page, `POST` serves the data behind a password. There is **no
database** — Stripe already holds every order, and a second copy could
disagree with the money. Each load lists the recent Checkout Sessions, paid
separated from abandoned, with the buyer, the address, the line items, the
lead time the cart was quoted, and whether the emails went out.

It also reports the plumbing, which is what makes it a diagnostic and not just
a list: Stripe mode, the registered webhook endpoints (**flagging any that
point at a host this deployment does not answer on** — those fail on every
order), whether GoHighLevel is connected, and whether email can be sent at all.

| Env var | What happens without it |
|---|---|
| `ADMIN_PASSWORD` | the page refuses every request. No default, ever: it lists customers' names, addresses and phone numbers. Minimum 12 characters |

Sign-in sets an HttpOnly, Secure, SameSite=Strict cookie holding an 8-hour
token signed with the password itself — so changing the password signs
everyone out and there is no second secret to keep in sync. Wrong passwords
cost 400 ms and are compared as digests, not strings. The page is served
`X-Robots-Tag: noindex, nofollow` and is linked from nowhere.

The one thing it writes is **Renvoyer les courriels**, which re-sends both
emails for an order. It re-fetches the session from Stripe and refuses
anything not `paid`: the browser never says what to send, only which order.

### The two emails

`api/_email.js`, sent from `api/stripe-webhook.js` the moment Stripe confirms
a paid session — **before** the GoHighLevel step, because that step returns 500
to make Stripe retry, and a CRM outage must not cost the buyer their
confirmation.

- **To the buyer** — FR or EN from the session's own `metadata.lang`: what they
  bought, the total marked taxes-included, the lead time, the delivery promise,
  the phone number and the order number. HTML and plain text.
- **To the store** — name, phone, email, address, items, total, lead time, with
  `reply_to` set to the customer so hitting reply writes to them.

| Env var | Effect |
|---|---|
| `RESEND_API_KEY` | without it nothing is sent, and the admin page says so in red |
| `ORDER_EMAIL_FROM` | must be on a domain verified at Resend. While it is an `@resend.dev` address the **customer email is refused on purpose** — it would only reach the Resend account holder, and a confirmation that silently bounces is worse than none |
| `ORDER_EMAIL_TO` | where the store alert goes. Defaults to `meubleconfortstyle@gmail.com` |
| `ORDER_REPLY_TO` | reply-to on the customer email. Same default |

**Sent once.** Stripe retries a webhook whose handler returned 500, and this
one does exactly that when GoHighLevel is down. The marker lives in
`payment_intent.metadata.mcs_mail`, written only after something was actually
delivered — a run that sent nothing stays free to try again — and it comes back
with the session when the admin page expands it, which is how the page knows.

The lead time is not guessed at send time. `write_price_map()` publishes each
product's availability as `a`, `api/checkout.js` reduces the cart to
`metadata[fulfil]` = `stock` | `order` | `mixed`, and the email repeats what
the product page already said. A cart holding one of each says so rather than
promising the faster of the two.

### Proving it without emailing a customer

**Envoyer un courriel de test**, at the bottom of `/admin/`. A fake $0 order
goes to the one address typed in the box — including the store alert, which
takes an override so a test addressed to you arrives at you rather than at
`ORDER_EMAIL_TO`. No customer is touched and no marker is written. It sits
above the Stripe-key check on purpose: a broken configuration is exactly when
someone reaches for this button, and proving mail works must not require
Stripe to be configured first.

The same probe exists on the webhook for anyone holding `HOOK_SECRET` — note
that the secret is not in `.env.local`; its stored copy is the `?key=` on the
endpoint URL in Stripe's own webhook settings.

    curl -s -X POST "https://www.meublesconfortstyles.com/api/stripe-webhook/?key=$HOOK_SECRET" \
      -H 'Content-Type: application/json' \
      -d '{"type":"email-selftest","to":"you@example.com"}'

## Known gaps — deliberate, not oversights

1. **88 of 171 products have no parsed dimensions**, so they get no fit check. The
   numbers are buried in inconsistent prose in the live descriptions. This is the
   Phase 2 data task: move dimensions into structured fields at the source.
2. **English product descriptions are generated from the parsed attributes**, not
   translated. The French copy is genuinely good and stays; the English needs a
   writer, not a machine.
3. **The returns and warranty terms need the owner's sign-off.** The store never
   wrote a policy down, so `/retours/` and `/returns/` were drafted here: 14 days
   to change your mind, one year on frames and mechanisms, refund to the original
   payment method in 5–10 business days. The page no longer says any of that is
   provisional — it reads as policy, because a half-written policy on a live
   store is worse than a firm one. That makes confirming it urgent, not optional.
4. **Photography.** Product imagery is the store's own, from the Shopify CDN. The
   hero rooms are AI-generated stand-ins (see above) and the 23 single-image
   products still need a real shoot.

## The supplier catalogue

`supplier_fetch.py` harvests the supplier's dealer catalogue from their sitemap
into `supplier-raw.json` — **976 products, 948 of which
are not on the site today.**

Their product pages are a Wix store and carry a JSON-LD block with a code and a
photograph **and nothing else**. Descriptions, dimensions, categories and prices
load client-side and are not in the HTML. So these deliberately do *not* become
product pages: with no dimensions there is no fit check, with no attributes there
are no filters, and with no margins there is no price. 948 hollow product pages
would bury the 171 real ones.

They live at `/fr/catalogue/` and `/en/catalogue/` instead — one browsable index,
filterable by SKU family and searchable by code, every tile marked *prix sur
demande*. It shows the range honestly without pretending to be a shop.

Families are derived from the SKU prefix (`IF` upholstery, `T` tables, `C`
chairs, `B` bunk beds, `ST`, plus named collections), because the supplier's own room
categories are not in the page source.

**When the margins arrive**, these graduate into the main catalogue: add price
and the parsed attributes to the importer and they become ordinary products,
fit check and all.

## Fitting the photography

`measure_images.py` records the aspect ratio of every product's primary
photograph into `catalogue.json`, and the grid fits the photographs rather than
forcing them into a shape.

The catalogue is shot landscape at a **median of 1.4**, so the tile is **7:5**.
It used to be 4:5 portrait, which cut away **39.6% of every photo on average and
up to 54%** — more than a third of each product invisible. Measured across 120
photos, 7:5 is the tightest fit of the ratios considered:

| Tile | Average of the photo cropped away |
|---|---|
| 4:5 (old) | 39.6% |
| 1:1 | 28.3% |
| 5:4 | 14.7% |
| 4:3 | 11.5% |
| **7:5** | **10.7%** |
| 3:2 | 13.2% |

The **17 pieces shot portrait or panoramic** (a floor lamp, a recliner, a vase)
fall outside the 1.15–1.75 band and are shown whole on a white tile instead of
being cropped to a ratio they were never shot for. Re-run `measure_images.py`
whenever products are added.

**Photographs are hotlinked**, not hosted: 1,495 from the store's Shopify CDN and
973 from the supplier's Wix CDN. All 2,475 resolve today, but that is two third parties
who can move or remove a file. Self-hosting the 171 primary product photos would
cost roughly 10 MB in the repo and remove that risk on the shoppable range; the
the supplier index is better left pointing at the supplier.
