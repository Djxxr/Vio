'use strict';

// Places where a click of a program can cost money or an account: Vio asks before an extension works there.
const { hostOf, siteOf } = require('../lib/site.cjs');

const BANKS = new Set(
  `pkobp.pl ipko.pl inteligo.pl mbank.pl mbank.cz santander.pl centrum24.pl ing.pl ing.com ingbusiness.pl
  pekao24.pl pekao.com.pl bnpparibas.pl aliorbank.pl kantor.pl bankmillennium.pl credit-agricole.pl
  velobank.pl nestbank.pl citibankonline.pl citihandlowy.pl bosbank.pl pocztowy.pl pocztowy24.pl
  toyotabank.pl plusbank.pl bps.pl sgb.pl sgb24.pl e-skok.pl kasastefczyka.pl cinkciarz.pl walutomat.pl
  xtb.com xstation5.com revolut.com wise.com n26.com monzo.com starlingbank.com bunq.com zen.com
  chase.com bankofamerica.com wellsfargo.com citi.com citibank.com capitalone.com usbank.com pnc.com
  americanexpress.com discover.com schwab.com fidelity.com vanguard.com robinhood.com etrade.com
  hsbc.com hsbc.co.uk barclays.co.uk lloydsbank.co.uk natwest.com nationwide.co.uk santander.co.uk
  santander.com deutsche-bank.de commerzbank.de sparkasse.de dkb.de comdirect.de ing.de postbank.de
  bnpparibas.fr credit-agricole.fr societegenerale.fr labanquepostale.fr unicredit.it intesasanpaolo.com
  bbva.es bbva.com caixabank.es abnamro.nl rabobank.nl ing.nl csob.cz csas.cz kb.cz tatrabanka.sk
  binance.com coinbase.com kraken.com zondacrypto.com bybit.com crypto.com metamask.io`
    .split(/\s+/)
    .filter(Boolean),
);
const PAYMENTS = new Set(
  `paypal.com przelewy24.pl payu.com payu.pl tpay.com dotpay.pl autopay.pl autopay.eu paynow.pl blik.com
  hotpay.pl cashbill.pl imoje.pl klarna.com paypo.pl twisto.pl adyen.com paysafecard.com skrill.com
  neteller.com payoneer.com venmo.com cash.app zelle.com`
    .split(/\s+/)
    .filter(Boolean),
);
const PAYMENT_HOSTS = new Set([
  'checkout.stripe.com',
  'buy.stripe.com',
  'pay.google.com',
  'payments.google.com',
  'pay.amazon.com',
  'secure.payu.com',
]);
const SIGN_IN_HOSTS = new Set(['login.gov.pl', 'pz.gov.pl', 'appleid.apple.com']);
const SIGN_IN_NAME = /^(login|signin|logowanie|accounts?|sso|auth|idp|konto)\./;
const SIGN_IN_PATH =
  /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/)?(?:[\w-]+\/){0,2}(log-?in|sign-?in|logowanie|zaloguj)(?:[/.?#]|$)/i;

/** @returns {'bank' | 'payment' | 'signin' | ''} */
function kindOfAddress(url) {
  if (!/^https?:/i.test(String(url || ''))) return '';
  const host = hostOf(url);
  const site = siteOf(url);
  if (BANKS.has(site)) return 'bank';
  if (PAYMENTS.has(site) || PAYMENT_HOSTS.has(host)) return 'payment';
  if (SIGN_IN_HOSTS.has(host) || (host !== site && SIGN_IN_NAME.test(host))) return 'signin';
  try {
    if (SIGN_IN_PATH.test(new URL(url).pathname)) return 'signin';
  } catch {}
  return '';
}

// Runs in every frame: fields for a password, a card or a code from a bank that the user can see.
const FIELDS = `(() => {
  const seen = (sel) => [...document.querySelectorAll(sel)].some((el) => el.getClientRects().length > 0);
  if (seen('input[autocomplete^="cc-n"], input[autocomplete^="cc-c"], input[name="cardnumber"]')) return 'payment';
  return seen('input[type="password"]') ? 'signin' : '';
})()`;

/** What the page itself asks for, or null when it does not answer in time. */
async function kindOfFields(tab, waitMs = 1500) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, waitMs, null);
  });
  const ask = async (frame) => {
    try {
      return /^https?:/i.test(frame.url)
        ? String((await frame.executeJavaScript(FIELDS)) || '')
        : '';
    } catch {
      return '';
    }
  };
  const all = Promise.all(tab.mainFrame.framesInSubtree.slice(0, 40).map(ask)).then((kinds) =>
    kinds.includes('payment') ? 'payment' : kinds.includes('signin') ? 'signin' : '',
  );
  try {
    return await Promise.race([all, late]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { kindOfAddress, kindOfFields };
