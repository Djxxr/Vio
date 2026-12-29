const assert = require('node:assert/strict');
const {
  decideWindowOpen,
  isOauthProvider,
  looksLikeOauthUrl,
  looksLikePopupFeatures,
  parseFeatureSize,
} = require('../electron/security/popup-policy.cjs');

assert.equal(looksLikeOauthUrl('https://accounts.google.com/o/oauth2'), true);
assert.equal(looksLikeOauthUrl('https://github.com/login/oauth/authorize'), true);
assert.equal(looksLikeOauthUrl('https://example.com/oauth/start'), true);
assert.equal(looksLikeOauthUrl('https://example.com/blog'), false);

assert.equal(looksLikePopupFeatures('width=500,height=600'), true);
assert.equal(looksLikePopupFeatures('noopener,noreferrer'), false);
assert.equal(parseFeatureSize('width=400,height=300', 'width', 900), 400);
assert.equal(parseFeatureSize('', 'width', 900), 900);
assert.equal(parseFeatureSize('width=50', 'width', 900), 200);
assert.equal(parseFeatureSize('width=9999', 'width', 900), 1600);

assert.equal(
  decideWindowOpen({
    url: 'https://example.com/',
    disposition: 'foreground-tab',
    features: '',
    navOk: true,
  }),
  'open-tab',
);

assert.equal(
  decideWindowOpen({
    url: 'https://example.com/',
    disposition: 'new-window',
    features: 'width=520,height=680',
    navOk: true,
    hasGesture: true,
  }),
  'allow-popup',
);

assert.equal(
  decideWindowOpen({
    url: 'https://example.com/',
    disposition: 'new-window',
    features: 'width=520,height=680',
    navOk: true,
    hasGesture: false,
  }),
  'block',
);

// Empty window: like any other popup, only after a click or key press
for (const [hasGesture, expected] of [
  [false, 'block'],
  [true, 'allow-popup'],
]) {
  assert.equal(
    decideWindowOpen({
      url: 'about:blank',
      disposition: 'new-window',
      features: 'width=520,height=680',
      navOk: true,
      hasGesture,
    }),
    expected,
  );
}

// Known sign-in providers may open late; lookalike addresses may not
for (const url of [
  'https://ads-x.com/pop',
  'https://www.netflix.com/',
  'https://google.com.evil.net/',
  'https://login.ads.net/',
  'https://ads.net/login',
]) {
  assert.equal(isOauthProvider(url), false, url);
  assert.equal(
    decideWindowOpen({
      url,
      disposition: 'new-window',
      features: 'width=300',
      navOk: true,
      hasGesture: false,
    }),
    'block',
    url,
  );
}

assert.equal(
  decideWindowOpen({
    url: 'https://accounts.google.com/o/oauth2/auth',
    disposition: 'new-window',
    features: 'width=520,height=680',
    navOk: true,
    hasGesture: false,
  }),
  'allow-popup',
);

assert.equal(
  decideWindowOpen({
    url: 'https://example.com/',
    disposition: 'new-window',
    features: 'width=520,height=680',
    navOk: true,
    hasGesture: true,
    torMode: true,
  }),
  'open-tab',
);

for (const [more, expected] of [
  [{ hasGesture: false }, 'block'],
  [{ hasGesture: true }, 'open-tab'],
  [{ hasGesture: false, originAllowed: true }, 'open-tab'],
  [{ hasGesture: false, torMode: true }, 'block'],
])
  assert.equal(
    decideWindowOpen({ url: 'https://example.com/', disposition: 'foreground-tab', navOk: true, ...more }),
    expected,
    JSON.stringify(more),
  );

console.log('popup-policy.test.mjs: ok');
