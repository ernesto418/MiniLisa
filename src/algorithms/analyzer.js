// Text analyzer (lexical search): tokenize, lowercase, strip accents, stopwords (es/en/de).

// Chunking, keyword index (BM25 with prefix/infix matching), vector search and hybrid fusion.
const normalize = (s) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss');

const WORD_RE = /[\p{L}\p{N}]+/gu;

const tokenize = (s) => (normalize(s).match(WORD_RE) || []).filter((t) => t.length > 1 || /\d/.test(t));

const STOP = new Set(('a al algo ante antes como con contra cual cuando de del desde donde durante e el ella ellas ellos en entre era es esa ese eso esta este esto estos fue ha han hay la las le les lo los mas me mi mis muy no nos o para pero por porque que quien se sea segun ser si sin sobre son su sus tambien te tiene tu un una uno unos y ya yo cual cuales que qué como cómo donde dónde ' +
  'the and or of to in on for with is are was were be been by at as it its this that these those from an have has had not but if then than so do does did can could should would what which who whom how when where why about into over ' +
  'der die das den dem des ein eine einer eines einem einen und oder ist sind war waren zu im in am an auf mit fur von vom zum zur bei aus nicht auch als wie was wer wo warum wann es er sie wir ihr ich du sich dass hat haben wird werden noch nur schon').split(/\s+/).map(normalize));

export { normalize, WORD_RE, tokenize, STOP };
