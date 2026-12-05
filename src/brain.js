'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const START = '__START__';
const END = '__END__';
const SEP = '\u0001';
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.BRAIN_DB_PATH || path.join(DATA_DIR, 'brain.db');

const HYBRID_JUMP_CHANCE = 0.35;
const RECENT_LIMIT = 25;
const ANTI_VERBATIM_ATTEMPTS = 10;
const DEFAULT_REACT_CHANCE = 3;
const FALLBACK_EMOJIS = ['💀', '😭', '🔥', '🗿', '🧢', '👀', '🫡'];

const CHAOS_CHANCE = 1;
const CHAOS_MIN_MESSAGES = 7;
const CHAOS_MAX_MESSAGES = 14;
const CHAOS_DELAY = 670;//nya~
const CHAOS_COOLDOWN = 10 * 60 * 1000;
const cooldownCHAOS = new Map()

const EMOTION_LEXICON = {
  angry: ['angry', 'mad', 'furious', 'hate', 'hated', 'stupid', 'idiot', 'annoying', 'rage', 'raging', 'trash', 'garbage', 'trash', 'unacceptable', 'wtf', 'cringe', 'clown', 'seethe', '😡', '🤬', '😤', '💢'],
  sad: ['sad', 'cry', 'crying', 'cried', 'depressed', 'depressing', 'miss', 'missing', 'lonely', 'hurt', 'hurts', 'pain', 'painful', 'sorry', 'empty', 'hopeless', 'tired', '😭', '😢', '💔', '🥲', '😞'],
  hyped: ['hyped', 'hype', 'excited', 'hype', 'lets go', 'pog', 'insane', 'crazy', 'lit', 'fire', 'goated', 'win', 'winning', 'clutch', 'letsgo', 'woo', '🚀', '🔥', '💯', '⚡', '🥳', '🤩'],
  confused: ['confused', 'confusing', 'huh', 'why', 'how', 'what', 'lost', 'weird', 'makes no sense', 'idk', '???', '🤔', '😵', '😵‍💫', '❓', '❔', '🤨'],
  toxic: ['toxic', 'cringe', 'cancer', 'ratio', 'skill issue', 'touch grass', 'copium', 'cope', 'seethe', 'malding', 'clown', 'dumb', 'trash', 'washed', 'mid', 'nobody asked', '🤡', '☠️', '💀', '🗿'],
  happy: ['happy', 'glad', 'joy', 'great', 'awesome', 'love', 'nice', 'good', 'lol', 'lmao', 'haha', 'excited', 'win', 'pog', '😂', '😄', '😁', '🥳', '❤️', '💯'],
  hype: ['hype', 'lets go', 'pog', 'insane', 'crazy', 'lit', 'fire', 'goated', 'win', '🚀', '🔥', '💯', '⚡'],
  bored: ['bored', 'boring', 'meh', 'whatever', 'tired', 'sleep', '😴', '🥱', '🫠'],
  love: ['love', 'crush', 'cute', 'adorable', '❤️', '🥰', '😍', '💕', '💘'],
  fear: ['scared', 'afraid', 'terrified', 'nervous', 'anxious', '😨', '😰', '😱'],
  chill: ['chill', 'relax', 'vibes', 'chilling', 'calm', '😎', '🍃', '🌊'],
};

const EMOTION_FALLBACKS = {
  angry: 'this is actually infuriating and i am not okay with it',
  sad: 'honestly this one hurt and i am still not over it',
  hyped: 'that was absolutely insane and i am still hyped about it',
  confused: 'i have read this five times and i am still confused',
  toxic: 'that is a certified skill issue and nobody can save you',
};

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)];
}

const EMOTION_DELIVERY_ALIASES = {
  angry: 'angry',
  mad: 'angry',
  furious: 'angry',
  rage: 'angry',
  ragey: 'angry',
  irate: 'angry',
  sad: 'sad',
  depressed: 'sad',
  blue: 'sad',
  crying: 'sad',
  hyped: 'hyped',
  hype: 'hyped',
  excited: 'hyped',
  lit: 'hyped',
  fired: 'hyped',
  confused: 'confused',
  lost: 'confused',
  puzzled: 'confused',
  baffled: 'confused',
  toxic: 'toxic',
  cringe: 'toxic',
  seethe: 'toxic',
  cope: 'toxic',
  copium: 'toxic',
};

function resolveEmotionDeliveryKey(emotion) {
  const key = String(emotion || '').trim().toLowerCase().replace(/[%_]/g, '');
  return EMOTION_DELIVERY_ALIASES[key] || null;
}

const EMOTION_DELIVERY = {
  angry: (body) => {
    const opener = pickOne([
      'listen up',
      'okay but',
      'i will not',
      'stop right there',
      'i am so done with',
      'do not make me',
      'i am literally shaking',
    ]);
    return `${opener.toUpperCase()} ${String(body || '').trim().toUpperCase()} 🤬`;
  },
  sad: (body) => `${String(body || '').trim().toLowerCase()} ... 💔🥀`,
  hyped: (body) => `NO WAYYY ${String(body || '').trim()}! ${'!'.repeat(3)} 🔥`,
  confused: (body) => `wait huh?? ${String(body || '').trim()}???`,
  toxic: (body) => {
    const opener = pickOne([
      'nobody asked, but',
      'no thoughts, just',
      'and it is what it is,',
      'certified skill issue:',
      'this is a core memory of',
      'we do not talk about',
    ]);
    return `${opener} ${String(body || '').trim()} 💀`;
  },
};

function applyEmotionDelivery(body, emotion) {
  if (!body) return body;
  const key = resolveEmotionDeliveryKey(emotion);
  const decorator = key ? EMOTION_DELIVERY[key] : null;
  if (!decorator) return String(body).trim();
  try {
    return decorator(body);
  } catch {
    return String(body).trim();
  }
}

const STOPWORDS = new Set(
  `a about above after again against all am an and any are as at be because been before being below between both but by
  could did do does doing down during each few for from further had has have having he her here hers herself him himself
  his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours
  ourselves out over own same she should so some such than that the their theirs them themselves then there these they
  this those through to too under until up very was we were what when where which while who whom why will with would you
  your yours yourself yourselves lol lmao lmfao haha yeah yep nope ok okay im ive idk dont didnt cant couldnt wouldnt
  shouldnt thats theres youre theyre were were gonna wanna gotta bro bruh dude literally actually really pretty
  thing things stuff like just get got make made know think want need going go also still even much many way one two`
    .split(/\s+/)
    .filter(Boolean),
);

const FALLBACK_RHYME_PAIRS = [
  ['flow', 'go'],
  ['night', 'light'],
  ['day', 'way'],
  ['time', 'rhyme'],
  ['fire', 'higher'],
  ['mind', 'find'],
  ['dream', 'scheme'],
  ['sound', 'ground'],
];

const SONG_FILLERS = [
  'the server keeps saying',
  'i swear that',
  'someone in here said',
  'all of us know',
  'and then we all agree',
];

const SONG_MAX_WORDS = 7;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    author_id TEXT,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS allowed_channels (
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, channel_id)
  );

  CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    url TEXT NOT NULL,
    author_id TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gifs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    url TEXT NOT NULL,
    author_id TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS emojis (
    guild_id TEXT NOT NULL,
    emoji TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, emoji)
  );

  CREATE TABLE IF NOT EXISTS settings (
    guild_id TEXT PRIMARY KEY,
    react_chance REAL NOT NULL DEFAULT 3,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS guild_settings (
    guild_id TEXT PRIMARY KEY,
    reply_chance REAL NOT NULL DEFAULT 3,
    updated_at INTEGER NOT NULL
  );
`);

const messageColumns = db.prepare('PRAGMA table_info(messages)').all();
if (!messageColumns.some((column) => column.name === 'message_id')) {
  db.exec('ALTER TABLE messages ADD COLUMN message_id TEXT');
}

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_messages_guild ON messages (guild_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_unique
    ON messages (guild_id, channel_id, author_id, created_at, content);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_message_id ON messages (message_id);
  CREATE INDEX IF NOT EXISTS idx_messages_author ON messages (guild_id, author_id);
  CREATE INDEX IF NOT EXISTS idx_media_guild ON media (guild_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_media_unique
    ON media (guild_id, channel_id, url);
  CREATE INDEX IF NOT EXISTS idx_gifs_guild ON gifs (guild_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_gifs_unique
    ON gifs (guild_id, channel_id, url);
  CREATE INDEX IF NOT EXISTS idx_emojis_guild ON emojis (guild_id);
`);

const stmt = {
  insertMessage: db.prepare(`
    INSERT OR IGNORE INTO messages (guild_id, channel_id, author_id, content, created_at, message_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `),
  selectContents: db.prepare('SELECT content FROM messages WHERE guild_id = ?'),
  selectContentsByAuthor: db.prepare(
    'SELECT content FROM messages WHERE guild_id = ? AND author_id = ?',
  ),
  selectRecentContents: db.prepare(
    'SELECT content FROM messages WHERE guild_id = ? ORDER BY created_at DESC LIMIT 400',
  ),
  selectContentsLike: db.prepare(
    'SELECT content FROM messages WHERE guild_id = ? AND content LIKE ? LIMIT 200',
  ),
  countMessages: db.prepare('SELECT COUNT(*) AS c FROM messages WHERE guild_id = ?'),
  selectAuthorCounts: db.prepare(`
    SELECT author_id, COUNT(*) AS c
    FROM messages
    WHERE guild_id = ? AND author_id IS NOT NULL
    GROUP BY author_id
    ORDER BY c DESC
  `),
  countMedia: db.prepare('SELECT COUNT(*) AS c FROM media WHERE guild_id = ?'),
  countGifs: db.prepare('SELECT COUNT(*) AS c FROM gifs WHERE guild_id = ?'),
  countEmojis: db.prepare('SELECT COUNT(*) AS c FROM emojis WHERE guild_id = ?'),
  deleteMessages: db.prepare('DELETE FROM messages WHERE guild_id = ?'),
  deleteMedia: db.prepare('DELETE FROM media WHERE guild_id = ?'),
  deleteGifs: db.prepare('DELETE FROM gifs WHERE guild_id = ?'),
  deleteEmojis: db.prepare('DELETE FROM emojis WHERE guild_id = ?'),
  addChannel: db.prepare(`
    INSERT OR IGNORE INTO allowed_channels (guild_id, channel_id, added_at)
    VALUES (?, ?, ?)
  `),
  removeChannel: db.prepare('DELETE FROM allowed_channels WHERE guild_id = ? AND channel_id = ?'),
  listChannels: db.prepare('SELECT channel_id FROM allowed_channels WHERE guild_id = ? ORDER BY added_at ASC'),
  findChannel: db.prepare('SELECT 1 AS ok FROM allowed_channels WHERE guild_id = ? AND channel_id = ?'),
  insertMedia: db.prepare(`
    INSERT OR IGNORE INTO media (guild_id, channel_id, url, author_id, created_at)
    VALUES (?, ?, ?, ?, ?)
  `),
  randomMedia: db.prepare('SELECT url FROM media WHERE guild_id = ? ORDER BY RANDOM() LIMIT 1'),
  insertGif: db.prepare(`
    INSERT OR IGNORE INTO gifs (guild_id, channel_id, url, author_id, created_at)
    VALUES (?, ?, ?, ?, ?)
  `),
  randomGif: db.prepare('SELECT url FROM gifs WHERE guild_id = ? ORDER BY RANDOM() LIMIT 1'),
  insertEmoji: db.prepare(`
    INSERT OR IGNORE INTO emojis (guild_id, emoji, added_at)
    VALUES (?, ?, ?)
  `),
  randomEmoji: db.prepare('SELECT emoji FROM emojis WHERE guild_id = ? ORDER BY RANDOM() LIMIT 1'),
  getSetting: db.prepare('SELECT reply_chance FROM guild_settings WHERE guild_id = ?'),
  upsertSetting: db.prepare(`
    INSERT INTO guild_settings (guild_id, reply_chance, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET reply_chance = excluded.reply_chance, updated_at = excluded.updated_at
  `),
  getReactSetting: db.prepare('SELECT react_chance FROM settings WHERE guild_id = ?'),
  upsertReactSetting: db.prepare(`
    INSERT INTO settings (guild_id, react_chance, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET react_chance = excluded.react_chance, updated_at = excluded.updated_at
  `),
};

const modelCache = new Map();
const dirtyGuilds = new Set();
const recentOutputs = new Map();

function normalizeWhitespace(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

function matchNormalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripNoise(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/www\.\S+/gi, ' ')
    .replace(/<@[!&]?\d+>/g, ' ')
    .replace(/<#\d+>/g, ' ');
}

const KEYCAP_PATTERN = '[0-9#*]\\uFE0F?\\u20E3';
const EMOJI_SEQ_PATTERN =
  '(?:\\p{Extended_Pictographic}|\\p{Emoji_Modifier}|\\u200D|\\uFE0F|\\u20E3|[\\u{1F1E6}-\\u{1F1FF}])+';
const TOKEN_RE = new RegExp(
  `<a?:[a-zA-Z0-9_]+:\\d+>|${KEYCAP_PATTERN}|${EMOJI_SEQ_PATTERN}|[\\p{L}\\p{N}'\\u2019\\-]+`,
  'gu',
);
const KEYCAP_RE = /^[0-9#*]\uFE0F?\u20E3$/;

function isEmojiToken(token) {
  if (!token) return false;
  if (token.startsWith('<')) return true;
  if (KEYCAP_RE.test(token)) return true;
  if (/\p{Extended_Pictographic}/u.test(token)) return true;
  if (/[\u{1F1E6}-\u{1F1FF}]/u.test(token)) return true;
  return false;
}

function extractEmojis(text) {
  const found = new Set();
  const source = String(text || '');
  TOKEN_RE.lastIndex = 0;
  let match;
  while ((match = TOKEN_RE.exec(source)) !== null) {
    if (isEmojiToken(match[0])) found.add(match[0]);
  }
  return [...found];
}

function splitSentences(text) {
  return normalizeWhitespace(stripNoise(text))
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function tokenize(sentence) {
  const tokens = [];
  const source = String(sentence);
  TOKEN_RE.lastIndex = 0;
  let match;
  while ((match = TOKEN_RE.exec(source)) !== null) {
    const token = match[0];
    if (isEmojiToken(token)) {
      tokens.push(token);
      continue;
    }
    const lower = token.toLowerCase();
    if (lower.length > 0 && lower.length <= 40) tokens.push(lower);
  }
  return tokens;
}

function keyOf(w1, w2) {
  return w1 + SEP + w2;
}

function addTransition(model, w1, w2, next) {
  const k = keyOf(w1, w2);
  let node = model.transitions.get(k);
  if (!node) {
    node = { w1, w2, next: new Map() };
    model.transitions.set(k, node);
  }
  node.next.set(next, (node.next.get(next) || 0) + 1);

  if (w1 !== START) {
    let set = model.byWord.get(w1);
    if (!set) model.byWord.set(w1, (set = new Set()));
    set.add(k);
  }
  if (w2 !== START) {
    let set = model.byWord.get(w2);
    if (!set) model.byWord.set(w2, (set = new Set()));
    set.add(k);
  }
  if (next !== START && next !== END) model.vocab.add(next);
}

function addOrder1(model, w1, next) {
  if (w1 === START || w1 === END) return;
  let dist = model.order1.get(w1);
  if (!dist) model.order1.set(w1, (dist = new Map()));
  dist.set(next, (dist.get(next) || 0) + 1);
}

function ingestSentence(model, sentence) {
  const words = tokenize(sentence);
  if (words.length === 0) return;
  const tokens = [START, START, ...words, END];
  for (let i = 0; i + 2 < tokens.length; i += 1) {
    addTransition(model, tokens[i], tokens[i + 1], tokens[i + 2]);
  }
  for (let i = 0; i + 1 < tokens.length; i += 1) {
    addOrder1(model, tokens[i], tokens[i + 1]);
  }
  for (const w of words) model.vocab.add(w);
}

function buildModelFromRows(rows) {
  const model = {
    transitions: new Map(),
    byWord: new Map(),
    order1: new Map(),
    vocab: new Set(),
    corpus: '',
  };
  const corpus = [];
  for (const row of rows) {
    const normalized = matchNormalize(row.content);
    if (normalized) corpus.push(normalized);
    for (const sentence of splitSentences(row.content)) ingestSentence(model, sentence);
  }
  model.corpus = corpus.join('\n');
  return model;
}

function buildModel(guildId) {
  return buildModelFromRows(stmt.selectContents.all(String(guildId)));
}

function getModel(guildId) {
  const id = String(guildId);
  if (dirtyGuilds.has(id) || !modelCache.has(id)) {
    modelCache.set(id, buildModel(id));
    dirtyGuilds.delete(id);
  }
  return modelCache.get(id);
}

function weightedPick(dist) {
  let total = 0;
  for (const count of dist.values()) total += count;
  if (total <= 0) return undefined;
  let roll = Math.random() * total;
  for (const [word, count] of dist) {
    roll -= count;
    if (roll <= 0) return word;
  }
  return dist.keys().next().value;
}

function cleanSeed(seedWord) {
  const words = tokenize(String(seedWord || ''));
  return words.length ? words[0] : '';
}

function cleanBeginPhrase(beginPhrase) {
  if (!beginPhrase) return [];
  return tokenize(String(beginPhrase)).slice(0, 12);
}

function emotionKeywords(emotion) {
  const raw = String(emotion || '').trim();
  const key = raw.toLowerCase();
  if (EMOTION_LEXICON[key]) return EMOTION_LEXICON[key];
  const words = tokenize(raw).map((word) => word.replace(/[%_]/g, '')).filter(Boolean);
  if (words.length) return words;
  const fallback = key.replace(/[%_]/g, '');
  return fallback ? [fallback] : [];
}

function pickOrder1(model, pivot) {
  const dist = model.order1.get(pivot);
  if (!dist || dist.size === 0) return null;
  const filtered = new Map();
  for (const [word, count] of dist) {
    if (word !== START && word !== END) filtered.set(word, count);
  }
  return weightedPick(filtered) || null;
}

function walk(model, seedWord, beginPhrase) {
  const out = [];
  let w1 = START;
  let w2 = START;
  let seeded = false;

  const beginWords = cleanBeginPhrase(beginPhrase);
  if (beginWords.length > 0) {
    for (const word of beginWords) out.push(word);
    w1 = beginWords.length >= 2 ? beginWords[beginWords.length - 2] : START;
    w2 = beginWords[beginWords.length - 1];
    seeded = true;
  } else {
    const seed = cleanSeed(seedWord);
    if (seed) {
      const keySet = model.byWord.get(seed);
      if (keySet && keySet.size) {
        const keys = [...keySet];
        const node = model.transitions.get(keys[Math.floor(Math.random() * keys.length)]);
        if (node) {
          w1 = node.w1;
          w2 = node.w2;
          if (w1 !== START) out.push(w1);
          if (w2 !== START && w2 !== w1) out.push(w2);
          if (!out.includes(seed)) out.push(seed);
          seeded = true;
        }
      }
    }
  }
  if (!seeded) {
    w1 = START;
    w2 = START;
  }

  const maxWords = seeded ? 28 : 30;
  const bigramUses = new Map();

  while (out.length < maxWords) {
    const pivot = w2 !== START ? w2 : w1 !== START ? w1 : null;
    const doJump = Boolean(pivot) && out.length > 0 && Math.random() < HYBRID_JUMP_CHANCE;

    let next = doJump ? pickOrder1(model, pivot) : null;

    if (!next) {
      const node = model.transitions.get(keyOf(w1, w2));
      if (node && node.next.size) next = weightedPick(node.next);
    }

    if (!next && pivot) next = pickOrder1(model, pivot);
    if (!next || next === END || next === START) break;

    const k = keyOf(w1, w2);
    const uses = (bigramUses.get(k) || 0) + 1;
    bigramUses.set(k, uses);
    if (uses > 4) break;

    out.push(next);
    w1 = w2;
    w2 = next;
  }

  const words = out.filter((w) => w !== START && w !== END);
  if (words.length === 0) return null;

  const collapsed = [];
  for (const w of words) {
    if (collapsed[collapsed.length - 1] !== w) collapsed.push(w);
  }
  return collapsed;
}

function generateOnce(model, seedWord, beginPhrase) {
  let best = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const words = walk(model, seedWord, beginPhrase);
    if (!words || words.length === 0) continue;
    if (!best || words.length > best.length) best = words;
    if (best.length >= 6) break;
  }
  return best;
}

function styleOutput(words) {
  const text = words
    .filter((w) => w && w !== START && w !== END)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

function isVerbatim(model, text) {
  if (!model || !model.corpus) return false;
  const normalized = matchNormalize(text);
  if (!normalized) return false;
  return model.corpus.includes(normalized);
}

function getRecent(guildId) {
  const id = String(guildId);
  let list = recentOutputs.get(id);
  if (!list) recentOutputs.set(id, (list = []));
  return list;
}

function isRecent(guildId, text) {
  const normalized = matchNormalize(text);
  if (!normalized) return false;
  return getRecent(guildId).includes(normalized);
}

function rememberOutput(guildId, text) {
  const normalized = matchNormalize(text);
  if (!normalized) return;
  const list = getRecent(guildId);
  list.push(normalized);
  while (list.length > RECENT_LIMIT) list.shift();
}

function generateText(guildId, seedWord, beginPhrase) {
  const id = String(guildId);
  const model = getModel(id);
  if (!model || model.transitions.size === 0) return null;

  for (let attempt = 0; attempt < ANTI_VERBATIM_ATTEMPTS; attempt += 1) {
    const words = generateOnce(model, seedWord, beginPhrase);
    if (!words || words.length === 0) continue;
    const text = styleOutput(words);
    if (!text) continue;
    if (!beginPhrase && isVerbatim(model, text)) continue;
    if (isRecent(id, text)) continue;
    rememberOutput(id, text);
    return text;
  }

  return null;
}

function generateForUser(guildId, authorId, seedWord, beginPhrase) {
  const id = String(guildId);
  const aid = String(authorId);
  const userRows = stmt.selectContentsByAuthor.all(id, aid);
  if (userRows.length === 0) return null;

  let rows = userRows;
  if (userRows.length < 15) {
    const serverRows = stmt.selectRecentContents.all(id);
    rows = userRows.concat(serverRows);
  }

  const model = buildModelFromRows(rows);
  if (!model || model.transitions.size === 0) return null;

  for (let attempt = 0; attempt < ANTI_VERBATIM_ATTEMPTS; attempt += 1) {
    const words = generateOnce(model, seedWord, beginPhrase);
    if (!words || words.length === 0) continue;
    const text = styleOutput(words);
    if (!text) continue;
    if (!beginPhrase && isVerbatim(model, text)) continue;
    if (isRecent(id, text)) continue;
    return text;
  }

  return null;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreEmotionMessage(content, keywords, emojiSet) {
  const text = String(content || '');
  if (!text.trim()) return 0;

  let score = 0;
  const lower = text.toLowerCase();

  for (const keyword of keywords) {
    if (!keyword) continue;
    if (isEmojiToken(keyword)) {
      if (text.includes(keyword)) score += 3;
      continue;
    }
    const needle = String(keyword).toLowerCase();
    if (!needle) continue;
    if (needle.includes(' ')) {
      if (lower.includes(needle)) score += 3;
      continue;
    }
    if (new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(needle)}([^\\p{L}\\p{N}]|$)`, 'iu').test(text)) {
      score += 2;
    }
  }

  for (const emoji of extractEmojis(text)) {
    if (emojiSet.has(emoji)) score += 3;
  }

  const letters = text.replace(/[^a-z]/gi, '');
  if (letters.length >= 4) {
    const capitals = text.replace(/[^A-Z]/g, '').length;
    const ratio = capitals / letters.length;
    if (ratio > 0.5) score += Math.round(ratio * 4);
  }

  if (/!{3,}/.test(text)) score += 3;
  else if (/!{2,}/.test(text)) score += 2;
  if (/\?{3,}/.test(text)) score += 3;
  else if (/\?{2,}/.test(text)) score += 2;

  const words = tokenize(text).filter((token) => !isEmojiToken(token));
  if (words.length > 0 && words.length <= 8) score += 2;
  else if (words.length <= 14) score += 1;

  return score;
}

function generateEventText(guildId, emotion, beginPhrase) {
  const id = String(guildId);
  const raw = String(emotion || '').trim();
  if (!raw) return null;

  const keywords = emotionKeywords(raw);
  const emojiSet = new Set(keywords.filter((keyword) => isEmojiToken(keyword)));
  const allRows = stmt.selectContents.all(id);
  if (allRows.length === 0) return null;

  const scored = allRows.map((row) => ({
    content: row.content,
    score: scoreEmotionMessage(row.content, keywords, emojiSet),
  }));
  scored.sort((a, b) => b.score - a.score);

  const top = scored.slice(0, Math.min(200, scored.length));
  const strong = top.filter((row) => row.score > 0);
  const sourceRows = strong.length >= 5 ? strong : top;
  if (sourceRows.length === 0) return null;

  const seedWord = keywords.find((keyword) => !isEmojiToken(keyword)) || null;
  const model = buildModelFromRows(sourceRows);

  if (model && model.transitions.size > 0) {
    for (let attempt = 0; attempt < ANTI_VERBATIM_ATTEMPTS; attempt += 1) {
      const words = generateOnce(model, seedWord, beginPhrase);
      if (!words || words.length === 0) continue;
      const text = styleOutput(words);
      if (!text) continue;
      if (!beginPhrase && isVerbatim(model, text)) continue;
      if (isRecent(id, text)) continue;
      rememberOutput(id, text);
      return applyEmotionDelivery(text, raw);
    }
  }

  const fallback = sourceRows.find((row) => row.content && row.content.trim());
  if (fallback) {
    const text = normalizeWhitespace(stripNoise(fallback.content)).slice(0, 280).trim();
    if (text) return applyEmotionDelivery(text, raw);
  }

  const base =
    EMOTION_FALLBACKS[raw.toLowerCase()] ||
    generateText(id) ||
    'the server has no words left for this feeling';

  return applyEmotionDelivery(base, raw);
}

function rhymeKey(word) {
  const clean = String(word || '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (clean.length < 2) return null;

  const core = clean.replace(/e$/, '') || clean;
  const match = core.match(/[aeiouy]+[^aeiouy]*$/);
  if (!match) return null;
  return match[0];
}

function buildRhymeGroups(vocab) {
  const groups = new Map();
  for (const word of vocab) {
    const clean = String(word || '').toLowerCase();
    if (!/^[a-z][a-z'-]+$/.test(clean)) continue;
    if (clean.length < 3) continue;
    const key = rhymeKey(clean);
    if (!key || key.length < 2) continue;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = new Set()));
    group.add(clean.replace(/[^a-z]/g, ''));
  }
  return groups;
}

function pickRhymePair(groups, excludeKeys) {
  const usable = [];
  for (const [key, group] of groups) {
    if (excludeKeys && excludeKeys.has(key)) continue;
    if (group.size >= 2) usable.push(group);
  }
  if (usable.length === 0) return null;

  const group = usable[Math.floor(Math.random() * usable.length)];
  const words = [...group];
  return pickTwoDistinct(words);
}

function pickTwoDistinct(words) {
  const unique = [...new Set(words)].filter(Boolean);
  if (unique.length < 2) return null;
  const first = unique[Math.floor(Math.random() * unique.length)];
  let second = unique[Math.floor(Math.random() * unique.length)];
  let guard = 0;
  while (second === first && guard < 20) {
    second = unique[Math.floor(Math.random() * unique.length)];
    guard += 1;
  }
  if (second === first) second = unique[(unique.indexOf(first) + 1) % unique.length];
  return [first, second];
}

function buildSongLine(model, endWord, seedWord) {
  let phrase = '';
  if (model && model.transitions.size > 0) {
    const words = generateOnce(model, seedWord);
    if (words && words.length > 0) {
      const parts = styleOutput(words).split(/\s+/).filter(Boolean).slice(0, SONG_MAX_WORDS);
      phrase = parts.join(' ').replace(/[.,!?;:]+$/g, '').trim();
    }
  }

  if (phrase) {
    const parts = phrase.split(/\s+/);
    if (parts.length && parts[parts.length - 1].toLowerCase() === endWord.toLowerCase()) parts.pop();
    phrase = parts.join(' ').trim();
  }

  let line = phrase ? `${phrase} ${endWord}` : `${SONG_FILLERS[Math.floor(Math.random() * SONG_FILLERS.length)]} ${endWord}`;
  line = line.replace(/\s+/g, ' ').trim();
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function generateSong(guildId, seed) {
  const id = String(guildId);
  const model = getModel(id);
  const seedWord = cleanSeed(seed);
  const vocab = model && model.vocab ? model.vocab : new Set();
  const groups = buildRhymeGroups(vocab);

  let pairA = null;
  let pairB = null;
  const usedKeys = new Set();

  if (seedWord) {
    const key = rhymeKey(seedWord);
    if (key && groups.has(key) && groups.get(key).size >= 2) {
      pairA = pickTwoDistinct([...groups.get(key)]);
      if (pairA) usedKeys.add(key);
    }
  }

  if (!pairA) {
    pairA = pickRhymePair(groups);
    const first = pairA ? rhymeKey(pairA[0]) : null;
    if (first) usedKeys.add(first);
  }

  pairB = pickRhymePair(groups, usedKeys);
  if (!pairB) pairB = pickRhymePair(groups);
  if (!pairB) {
    const pair = FALLBACK_RHYME_PAIRS[Math.floor(Math.random() * FALLBACK_RHYME_PAIRS.length)];
    pairB = [...pair];
  }
  if (!pairA) {
    const pair = FALLBACK_RHYME_PAIRS[Math.floor(Math.random() * FALLBACK_RHYME_PAIRS.length)];
    pairA = [...pair];
  }

  const lines = [
    buildSongLine(model, pairA[0], seedWord || null),
    buildSongLine(model, pairA[1], seedWord || null),
    buildSongLine(model, pairB[0], null),
    buildSongLine(model, pairB[1], null),
  ];

  return lines.join('\n');
}

function extractTopicKeywords(input, limit = 3) {
  const texts = Array.isArray(input) ? input : [input];
  const counts = new Map();

  for (const text of texts) {
    const tokens = tokenize(String(text || ''));
    for (const token of tokens) {
      if (isEmojiToken(token)) continue;
      const word = token
        .toLowerCase()
        .replace(/[\u2019']/g, '')
        .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
      if (word.length < 3) continue;
      if (/^\d+$/.test(word)) continue;
      if (STOPWORDS.has(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word]) => word);
}

function getAuthorCounts(guildId, minMessages = 1, limit = 1000) {
  return stmt.selectAuthorCounts
    .all(String(guildId))
    .filter((row) => row.c >= minMessages)
    .slice(0, limit)
    .map((row) => ({ authorId: row.author_id, count: row.c }));
}

function getActiveAuthors(guildId, minMessages = 15, limit = 100) {
  return getAuthorCounts(guildId, minMessages, limit);
}

function getTopAuthors(guildId, limit = 5) {
  return getAuthorCounts(guildId, 1, limit);
}

function getTopEmojis(guildId, limit = 8) {
  const rows = stmt.selectContents.all(String(guildId));
  const counts = new Map();
  for (const row of rows) {
    for (const emoji of extractEmojis(row.content)) {
      counts.set(emoji, (counts.get(emoji) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([emoji, count]) => ({ emoji, count }));
}

function learnMessage(guildId, channelId, authorId, content, createdAt = Date.now(), messageId = null) {
  const id = String(guildId);
  const emojis = extractEmojis(content);
  for (const emoji of emojis) stmt.insertEmoji.run(id, emoji, Date.now());

  const text = normalizeWhitespace(stripNoise(content));
  if (!text) return false;
  const info = stmt.insertMessage.run(
    id,
    String(channelId),
    authorId ? String(authorId) : null,
    String(content).slice(0, 4000),
    Number(createdAt) || Date.now(),
    messageId ? String(messageId) : null,
  );
  if (info.changes > 0) dirtyGuilds.add(id);
  return info.changes > 0;
}

const learnMany = db.transaction((guildId, channelId, entries) => {
  let learned = 0;
  for (const entry of entries) {
    if (
      learnMessage(
        guildId,
        channelId,
        entry.authorId,
        entry.content,
        entry.createdAt,
        entry.messageId,
      )
    ) {
      learned += 1;
    }
  }
  return learned;
});

function learnMessages(guildId, channelId, entries) {
  if (!Array.isArray(entries) || entries.length === 0) return 0;
  return learnMany(String(guildId), String(channelId), entries);
}

function isChannelAllowed(guildId, channelId) {
  return Boolean(stmt.findChannel.get(String(guildId), String(channelId)));
}

function addAllowedChannel(guildId, channelId) {
  stmt.addChannel.run(String(guildId), String(channelId), Date.now());
}

function removeAllowedChannel(guildId, channelId) {
  return stmt.removeChannel.run(String(guildId), String(channelId)).changes > 0;
}

function getAllowedChannels(guildId) {
  return stmt.listChannels.all(String(guildId)).map((r) => r.channel_id);
}

function saveMedia(guildId, channelId, url, authorId, createdAt = Date.now()) {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  return (
    stmt.insertMedia.run(
      String(guildId),
      String(channelId),
      String(url),
      authorId ? String(authorId) : null,
      Number(createdAt) || Date.now(),
    ).changes > 0
  );
}
if (!message.guild || message.author.bot) return;
  triggerChaos(message).catch(error => {
  console.error('Chaos mode error:', error);
});
function getRandomMedia(guildId) {
  const row = stmt.randomMedia.get(String(guildId));
  return row ? row.url : null;
}

const TENOR_MEDIA_HOSTS = new Set(['media.tenor.com', 'media1.tenor.com']);

function parseUrl(url) {
  if (!url) return null;
  try {
    return new URL(String(url).trim());
  } catch {
    return null;
  }
}

function isTenorViewUrl(url) {
  const parsed = parseUrl(url);
  if (!parsed) return false;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'tenor.com' && host !== 'www.tenor.com') return false;
  return /^\/(?:view|search)\//i.test(parsed.pathname);
}

function isGifUrl(url) {
  const parsed = parseUrl(url);
  if (!parsed) return false;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (isTenorViewUrl(parsed.href)) return false;
  return /\.gif$/i.test(parsed.pathname);
}

function convertMediaToGif(url) {
  const parsed = parseUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (!TENOR_MEDIA_HOSTS.has(host)) return null;
  if (!/\.mp4$/i.test(parsed.pathname)) return null;
  const gifUrl = `${parsed.origin}${parsed.pathname.replace(/\.mp4$/i, '.gif')}`;
  return isGifUrl(gifUrl) ? gifUrl : null;
}

function extractGifFromEmbed(embed) {
  if (!embed || typeof embed !== 'object') return null;
  const candidates = [
    embed.thumbnail && embed.thumbnail.url,
    embed.video && embed.video.url,
    embed.image && embed.image.url,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isGifUrl(candidate)) return candidate;
    const converted = convertMediaToGif(candidate);
    if (converted) return converted;
  }
  return null;
}

const TENOR_GIF_META_RE =
  /content=["'](https:\/\/media\.tenor\.com\/[^"']+?\.gif(?:\?[^"']*)?)["']/i;
const TENOR_GIF_ANY_RE = /(https:\/\/media\.tenor\.com\/[^"'\s<>]+?\.gif(?:\?[^"'\s<>]*)?)/i;
const TENOR_MP4_META_RE =
  /content=["'](https:\/\/media\.tenor\.com\/[^"']+?\.mp4(?:\?[^"']*)?)["']/i;

function cleanHtmlUrl(url) {
  return String(url || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .trim();
}

function extractTenorGifFromHtml(html) {
  const source = String(html || '');
  const direct = source.match(TENOR_GIF_META_RE) || source.match(TENOR_GIF_ANY_RE);
  if (direct) {
    const candidate = cleanHtmlUrl(direct[1]);
    if (isGifUrl(candidate)) return candidate;
  }
  const mp4 = source.match(TENOR_MP4_META_RE);
  if (mp4) {
    const converted = convertMediaToGif(cleanHtmlUrl(mp4[1]));
    if (converted) return converted;
  }
  return null;
}

async function fetchTenorGif(url) {
  if (!isTenorViewUrl(url)) return null;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'DiscordMemeBot/1.0 (+https://discord.com)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    return extractTenorGifFromHtml(await res.text());
  } catch {
    return null;
  }
}

async function resolveGifUrl(url) {
  if (!url) return null;
  if (isGifUrl(url)) return String(url).trim();
  const converted = convertMediaToGif(url);
  if (converted) return converted;
  if (isTenorViewUrl(url)) return fetchTenorGif(url);
  return null;
}

function saveGif(guildId, channelId, url, authorId, createdAt = Date.now()) {
  if (!isGifUrl(url)) return false;
  return (
    stmt.insertGif.run(
      String(guildId),
      String(channelId),
      String(url),
      authorId ? String(authorId) : null,
      Number(createdAt) || Date.now(),
    ).changes > 0
  );
}

function getRandomGif(guildId) {
  const row = stmt.randomGif.get(String(guildId));
  return row ? row.url : null;
}

function purgeGifUrls(guildId = null) {
  const rows = guildId
    ? db.prepare('SELECT id, url FROM gifs WHERE guild_id = ?').all(String(guildId))
    : db.prepare('SELECT id, url FROM gifs').all();
  const remove = db.prepare('DELETE FROM gifs WHERE id = ?');
  let removed = 0;
  const run = db.transaction(() => {
    for (const row of rows) {
      if (!isGifUrl(row.url)) {
        remove.run(row.id);
        removed += 1;
      }
    }
  });
  run();
  return removed;
}

function getRandomEmoji(guildId) {
  const row = stmt.randomEmoji.get(String(guildId));
  if (row && row.emoji) return row.emoji;
  return FALLBACK_EMOJIS[Math.floor(Math.random() * FALLBACK_EMOJIS.length)];
}

function getChance(guildId) {
  const row = stmt.getSetting.get(String(guildId));
  return row ? Number(row.reply_chance) : 3;
}

function setChance(guildId, percent) {
  stmt.upsertSetting.run(String(guildId), Number(percent), Date.now());
}

function getReactChance(guildId) {
  const row = stmt.getReactSetting.get(String(guildId));
  return row ? Number(row.react_chance) : DEFAULT_REACT_CHANCE;
}

function setReactChance(guildId, percent) {
  stmt.upsertReactSetting.run(String(guildId), Number(percent), Date.now());
}

const wipeGuildTx = db.transaction((guildId) => {
  const id = String(guildId);
  const messages = stmt.deleteMessages.run(id).changes;
  const media = stmt.deleteMedia.run(id).changes;
  const gifs = stmt.deleteGifs.run(id).changes;
  const emojis = stmt.deleteEmojis.run(id).changes;
  modelCache.delete(id);
  dirtyGuilds.delete(id);
  recentOutputs.delete(id);
  return { messages, media, gifs, emojis };
});

function wipeGuild(guildId) {
  return wipeGuildTx(String(guildId));
}

function getStats(guildId) {
  const model = getModel(guildId);
  return {
    messages: stmt.countMessages.get(String(guildId)).c,
    vocabulary: model.vocab.size,
    channels: getAllowedChannels(guildId).length,
    media: stmt.countMedia.get(String(guildId)).c,
    gifs: stmt.countGifs.get(String(guildId)).c,
    emojis: stmt.countEmojis.get(String(guildId)).c,
    chance: getChance(guildId),
    reactChance: getReactChance(guildId),
  };
}
async function triggerChaos(message){
  const channelId = message.channel.id;
  const now = Date.now();
  const lastChaos = cooldownCHAOS.get(channelID) || 0;
  if (now - lastChaos < CHAOS_COOLDOWN) return;

  // Random activation chance
  if (Math.random() * 100 >= CHAOS_CHANCE) return;

  // Pick burst size
  const count = Math.floor(
    Math.random() * (CHAOS_MAX_MESSAGES - CHAOS_MIN_MESSAGES + 1)
  ) + CHAOS_MIN_MESSAGES;

  // Start cooldown immediately
  chaosCooldowns.set(channelId, now);

  for (let i = 0; i < count; i++) {
    const reply = brain.generateText(message.guild.id);

    if (!reply) break;

    await message.channel.send({
      content: reply,
      allowedMentions: { parse: [] }
    });

    if (i < count - 1) {
      await new Promise(resolve =>
        setTimeout(resolve, CHAOS_DELAY)
      );
    }
  }
}
module.exports = {
  START,
  END,
  db,
  generateText,
  generateForUser,
  generateEventText,
  generateSong,
  extractTopicKeywords,
  getActiveAuthors,
  getTopAuthors,
  getTopEmojis,
  rhymeKey,
  learnMessage,
  learnMessages,
  isChannelAllowed,
  addAllowedChannel,
  removeAllowedChannel,
  getAllowedChannels,
  saveMedia,
  getRandomMedia,
  saveGif,
  getRandomGif,
  isGifUrl,
  isTenorViewUrl,
  convertMediaToGif,
  extractGifFromEmbed,
  extractTenorGifFromHtml,
  fetchTenorGif,
  resolveGifUrl,
  purgeGifUrls,
  getRandomEmoji,
  getChance,
  setChance,
  getReactChance,
  setReactChance,
  wipeGuild,
  getStats,
  tokenize,
  splitSentences,
  extractEmojis,
  FALLBACK_EMOJIS,
};
