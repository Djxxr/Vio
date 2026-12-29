// The language of a page, from a sample of its text. A wrong or missing "lang" is common, so clear words
// win over it.
(() => {
  const WORDS = {
    en: 'the and of to is in that for you with are this have not your from',
    pl: 'i w na z do nie się że to jest o jak dla po od za ale czy przez oraz',
    de: 'der die und das ist nicht mit den von zu ein eine auf für sich dem auch',
    fr: 'le la les et des est que une dans pour pas vous sur au avec du sont',
    es: 'el la los de que y en un una por con para las del es se no más',
    it: 'il di che la per un una non sono con del della le gli si più anche è',
    pt: 'o de que e do da em um para com não uma os no se na por mais as',
    nl: 'de het een van en in is dat op te zijn voor met niet aan er ook',
    cs: 'a se na je že v z do to s si jsou jako pro ale by nebo jeho',
    sk: 'a sa na je že v z do to s sú ako pre ale by alebo jeho aj',
    sv: 'och att det som en på är av för med den till inte om ett har',
    da: 'og at det er en til på som med af for den ikke der har et',
    nb: 'og det er på som en til av for med at den ikke har et jeg',
    fi: 'ja on ei se että oli hän mutta ovat myös kun tai niin mukaan',
    hu: 'a az és hogy nem egy is van ez volt meg csak mint de már',
    ro: 'și de la în a cu nu pe un este o care din mai pentru sau',
    tr: 've bir bu için da de ile çok ne gibi daha olarak olan var',
    lt: 'ir kad į iš su tai yra ne buvo kaip bet tik jo ar už',
    lv: 'un ir ka no uz ar par bija kā bet tas nav vai pie to',
    et: 'ja on ei see et ta oli kui ka mis aga oma või ning seda',
    sl: 'in je da se na za so ne z ki pa s ali bi tudi kot',
    vi: 'và của là có trong cho không được với các một người này đã khi',
    id: 'yang dan di dengan untuk dari ini itu tidak pada dalam akan ada juga',
  };
  const SCRIPTS = [
    ['ja', /[\u3040-\u30ff]/g, 0.05],
    ['ko', /[\uac00-\ud7af]/g, 0.2],
    ['zh', /[\u4e00-\u9fff]/g, 0.3],
    ['el', /[\u0370-\u03ff]/g, 0.3],
    ['he', /[\u0590-\u05ff]/g, 0.3],
    ['th', /[\u0e00-\u0e7f]/g, 0.3],
    ['ar', /[\u0600-\u06ff]/g, 0.3],
    ['cyrillic', /[\u0400-\u04ff]/g, 0.3],
  ];
  const root = document.documentElement;
  const said = (root?.lang || '').toLowerCase().replace('_', '-').split('-')[0];
  if (
    !document.body ||
    root.translate === false ||
    document.querySelector('meta[name="google"][content="notranslate"]')
  )
    return { lang: '', chars: 0 };

  let sample = '';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (n) =>
    /^(SCRIPT|STYLE|NOSCRIPT|CODE|PRE|TEXTAREA)$/.test(n.parentNode.nodeName)
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  );
  for (let i = 0; i < 1500 && sample.length < 4000 && walker.nextNode(); i++) {
    const s = walker.currentNode.data.trim();
    if (s.length > 2) sample += `${s} `;
  }
  const letters = (sample.match(/\p{L}/gu) || []).length;
  if (letters < 40) return { lang: '', chars: letters };
  for (const [lang, re, share] of SCRIPTS) {
    if ((sample.match(re) || []).length < letters * share) continue;
    if (lang === 'ar')
      return { lang: ['fa', 'ur', 'ug'].includes(said) ? said : 'ar', chars: letters };
    if (lang !== 'cyrillic') return { lang, chars: letters };
    const guess = /[іїєґ]/i.test(sample)
      ? 'uk'
      : /ў/i.test(sample)
        ? 'be'
        : /[ыэё]/i.test(sample)
          ? 'ru'
          : 'bg';
    return {
      lang: ['uk', 'ru', 'be', 'bg'].includes(said) && letters < 300 ? said : guess,
      chars: letters,
    };
  }
  const words = sample.toLowerCase().match(/\p{L}+/gu) || [];
  const score = Object.entries(WORDS)
    .map(([lang, list]) => {
      const set = new Set(list.split(' '));
      return [lang, words.filter((w) => set.has(w)).length / words.length];
    })
    .sort((a, b) => b[1] - a[1]);
  const [first, second] = score;
  const sure = words.length >= 25 && first[1] > 0.08 && first[1] > second[1] * 1.35;
  return { lang: sure ? first[0] : said || (first[1] > 0.12 ? first[0] : ''), chars: letters };
})();
