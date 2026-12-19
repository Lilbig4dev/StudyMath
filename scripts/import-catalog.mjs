import fs from 'fs';
import path from 'path';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'data');
fs.mkdirSync(OUT_DIR, { recursive: true });

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function normalizeKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanTitle(raw) {
  const s = String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
  if (!s) return '';
  if (s === s.toLowerCase() && /[a-z]/.test(s)) {
    return s
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .replace(/\b3d\b/gi, '3D')
      .replace(/\b2d\b/gi, '2D')
      .replace(/\bfnaf\b/gi, 'FNAF')
      .replace(/\bgta\b/gi, 'GTA')
      .replace(/\bcs\b/gi, 'CS')
      .replace(/\btd\b/gi, 'TD')
      .replace(/\bio\b/gi, '.io')
      .replace(/\s+\.io\b/g, '.io');
  }
  return s;
}

function inferCategory(title, defaultCat = 'Arcade') {
  const t = title.toLowerCase();
  if (/(slope|run\s*\d|temple|subway|snow rider|tunnel|geometry|dash|parkour|ovo|vex|celeste|mario|sonic|platform|obby|jump|climb|flappy|coreball|fancy pants|antonblast|cluster rush)/.test(t)) return 'Platformer';
  if (/(drift|drive|car|moto|race|racing|kart|polytrack|hill climb|truck|bike|bus|parking|rally|formula|f1|taxi|stunt|smash karts|escape road|earn to die|earntodie)/.test(t)) return 'Racing';
  if (/(1v1|shoot|sniper|gun|bullet|fps|combat|strike|counter|krunker|shell shock|war|army|battle|zomb|doom|quake|hal[o0]|call of duty|tf2|team fortress|ultrakill|superhot|rooftop|getaway|nzp|nazi)/.test(t)) return 'Shooter';
  if (/(basket|soccer|football|retro bowl|tennis|golf|baseball|hockey|boxing|wrestling|volleyball|fifa|nba|nfl|sport|billiard|pool|bowling|cricket|skate)/.test(t)) return 'Sports';
  if (/(fnaf|five nights|horror|granny|baldi|slender|scary|backrooms|buckshot|poppy|amnesia|bendy|phasmo|outlast|scp|spooky|nightmare|terror|repo|r\.e\.p\.o|bad parenting|60 seconds)/.test(t)) return 'Horror';
  if (/(minecraft|eagler|terraria|roblox|sandbox|craft|build|tycoon|sim|simulator|bitlife|monkey mart|papa'?s|cooking|farm|city|worldbox|people playground|melon|ragdoll|turbo dismount|spore|idle|clicker)/.test(t)) return 'Sandbox & Sim';
  if (/(chess|2048|tetris|sudoku|wordle|puzzle|portal|stanley|cut the rope|watergirl|fireboy|escape|riddle|minesweeper|solitaire|mahjong|bloons|tower defense|btd|clash|kingdom|strategy|age of war|civ|plants vs|factory balls|factoryballs)/.test(t)) return 'Puzzle & Strategy';
  if (/(pokemon|zelda|undertale|deltarune|hollow knight|stardew|rpg|dungeon|knight|dragon|quest|adventure|binding of isaac|cuphead|celeste|omori|earthbound|final fantasy|chrono|kirby|metroid|crash bandicoot|epic battle|coffee talk)/.test(t)) return 'Adventure & RPG';
  return defaultCat;
}

function normalizePath(p) {
  if (!p) return null;
  const trimmed = String(p).trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return trimmed.startsWith('/') ? trimmed : '/' + trimmed;
}

const SOURCE_PRIORITY = {
  playtab: 98,
  truffled: 95,
  basket: 88,
  doszone: 85,
  noah: 70,
};

const SOURCE_LABELS = {
  playtab: 'PlayTab',
  noah: "Noah's Tutoring",
  truffled: 'Truffled',
  basket: 'Basket / Kiwi',
  doszone: 'DOS Zone',
};

const POPULAR_BOOST_RE = /(slope|1v1\.lol|ovo|bitlife|coreball|geometry dash|retro bowl|drift hunters|minecraft|eaglercraft|fnaf|five nights|bloons|subway surfers|snow rider|basket random|run 3|cookie clicker|drive mad|monkey mart|polytrack|smash karts|undertale|hollow knight|ultrakill|buckshot roulette|escape road|ragdoll|crazy cattle|balatro|stardew|cuphead|celeste|stanley parable|r\.e\.p\.o|friday night funkin|fnf|happy wheels|papa'?s|moto x3m|getaway shootout|rooftop snipers|fireboy|stickman|temple run|jetpack joyride|crossy road|cut the rope|plants vs zombies|terraria|block blast|suika|melon|people playground|doom|quake|halflife|half-life|portal|superhot|krunker|shell shockers|paper\.io|hole\.io|slither\.io|agar\.io|world's hardest|vex |flappy|tetris|chess|2048|wordle|uno|among us|fall guys|stumble|granny|baldi|time shooter|funny shooter|soccer random|boxing random|volley random|tiny fishing|idle breakout|learn to fly|duck life|henry stickmin|riddle school|age of war|swords and sandals|bad ice cream|jacksmith|fancy pants|super mario|pokemon|sonic|zelda|crash bandicoot|nazi zombies|earn to die|cluster rush|60 seconds|antonblast|wolfenstein|duke nukem|dune ii|dune 2000|command & conquer|red alert|warcraft|heroes of might and magic|diablo|fallout|simcity|civilization|oregon trail|prince of persia|grand theft auto|need for speed|commander keen|jazz jackrabbit|lemmings|x-com|system shock|hexen|heretic|shadow warrior|elder scrolls|daggerfall|arena|tyrian|raptor)/i;

async function fetchNoah() {
  const res = await fetch('https://noahstutoring.academy/js/games.js?v=230', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Noah HTTP ${res.status}`);
  const js = await res.text();
  const match = js.match(/const\s+games\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) throw new Error('Noah games array not found');
  const arr = new Function(`return ${match[1]}`)();
  return arr
    .filter((g) => g && g.title && g.url)
    .map((g) => ({
      title: cleanTitle(g.title),
      description: (g.desc || '').trim(),
      source: 'noah',
      subSource: 'noah',
      path: normalizePath(g.url),
      thumb: g.image ? { source: 'noah', path: normalizePath(g.image) } : null,
      priority: SOURCE_PRIORITY.noah,
      thumbPriority: 96,
    }));
}

async function fetchTruffled() {
  const [gRes, tRes] = await Promise.all([
    fetch('https://truffled.lol/js/json/g.json', { headers: { 'User-Agent': UA } }),
    fetch('https://truffled.lol/js/json/t.json', { headers: { 'User-Agent': UA } }),
  ]);
  const gJson = gRes.ok ? await gRes.json() : { games: [] };
  const tJson = tRes.ok ? await tRes.json() : { games: [] };

  const games = (gJson.games || [])
    .filter((g) => g && g.name && g.url && !/^https?:\/\//i.test(g.url))
    .map((g) => ({
      title: cleanTitle(g.name),
      description: '',
      source: 'truffled',
      subSource: 'truffled',
      path: normalizePath(g.url),
      thumb: g.thumbnail ? { source: 'truffled', path: normalizePath(g.thumbnail) } : null,
      priority: SOURCE_PRIORITY.truffled,
      thumbPriority: 90,
    }));

  const tools = (tJson.games || [])
    .filter((t) => t && t.name && t.url && !/^https?:\/\//i.test(t.url))
    .map((t) => ({
      title: cleanTitle(t.name),
      description: 'Imported HTML/JS web tool from Truffled',
      source: 'truffled',
      subSource: 'truffled-tools',
      path: normalizePath(t.url),
      thumb: t.thumbnail ? { source: 'truffled', path: normalizePath(t.thumbnail) } : null,
      priority: 100,
      thumbPriority: 100,
    }));

  return { games, tools };
}

async function fetchBasket() {
  const res = await fetch('https://basket.us.com/assets/kiwi-catalog.js', {
    headers: { 'User-Agent': UA, Cookie: 'kiwi_basket_unlocked=1' },
  });
  if (!res.ok) throw new Error(`Basket HTTP ${res.status}`);
  const js = await res.text();
  const items = [];
  const re = /\{title:"([^"]+)",image:"([^"]*)",url:"([^"]+)"/g;
  let m;
  while ((m = re.exec(js)) !== null) {
    const [, title, image, url] = m;
    if (!title || !url || /^https?:\/\//i.test(url)) continue;
    items.push({
      title: cleanTitle(title),
      description: '',
      source: 'basket',
      subSource: 'kiwi',
      path: normalizePath(url),
      thumb: image ? { source: 'basket', path: normalizePath(image) } : null,
      priority: SOURCE_PRIORITY.basket,
      thumbPriority: 88,
    });
  }
  return items;
}

function mapPlayTabCategory(g) {
  const tags = Array.isArray(g.t) ? g.t.map((x) => String(x).toLowerCase()) : [];
  if (tags.includes('horror')) return 'Horror';
  if (tags.includes('fps')) return 'Shooter';
  if (tags.includes('racing')) return 'Racing';
  if (tags.includes('sports')) return 'Sports';
  if (tags.includes('platformer') || tags.includes('runner')) return 'Platformer';
  if (tags.includes('sandbox') || tags.includes('simulation') || tags.includes('physics')) return 'Sandbox & Sim';
  if (tags.includes('puzzle') || tags.includes('strategy') || tags.includes('rhythm')) return 'Puzzle & Strategy';
  if (tags.includes('rpg') || tags.includes('adventure')) return 'Adventure & RPG';
  const inferred = inferCategory(cleanTitle(g.n || ''), '');
  if (inferred) return inferred;
  if (g.o === 'console' || g.pd) return 'Web Ports';
  return 'Arcade';
}

async function fetchPlayTab() {
  const homeRes = await fetch('https://bigpicture.playtab.fun/', { headers: { 'User-Agent': UA } });
  if (!homeRes.ok) throw new Error(`PlayTab HTTP ${homeRes.status}`);
  const homeHtml = await homeRes.text();
  const dataPathMatch = homeHtml.match(/\/assets\/bpdata\/c-[a-f0-9]+\.json/);
  const dataUrl = `https://bigpicture.playtab.fun${dataPathMatch ? dataPathMatch[0] : '/assets/bpdata/c-85fc26446f8a.json'}`;
  const dataRes = await fetch(dataUrl, {
    headers: { 'User-Agent': UA, Referer: 'https://bigpicture.playtab.fun/' },
  });
  if (!dataRes.ok) throw new Error(`PlayTab catalog HTTP ${dataRes.status}`);
  const arr = await dataRes.json();
  if (!Array.isArray(arr)) throw new Error('PlayTab catalog is not an array');

  return arr
    .filter((g) => g && g.s && g.n)
    .map((g) => {
      const title = cleanTitle(g.n);
      const cover = [g.w, g.v, g.b].find((u) => typeof u === 'string' && /^https:\/\//i.test(u.trim()));
      const consoleBadge = g.k ? `${String(g.k).toUpperCase()} port` : null;
      const descParts = [
        consoleBadge,
        g.f && g.f !== g.n ? g.f : null,
        'PlayTab Big Picture',
      ].filter(Boolean);
      const rawPop = Number(g.p || 0) * 1.1 + Number(g.gu || 0) * 3 + (g.ex ? 35 : 0);
      return {
        title,
        description: descParts.join(' · '),
        category: mapPlayTabCategory(g),
        source: 'playtab',
        subSource: g.k ? String(g.k) : String(g.o || 'web'),
        path: `/play/${encodeURIComponent(String(g.s))}?bp=1`,
        thumb: cover ? { source: 'playtab', path: cover.trim() } : null,
        priority: SOURCE_PRIORITY.playtab,
        thumbPriority: cover ? 95 : -1,
        extraPop: Math.min(120, Math.max(0, Math.round(rawPop))),
      };
    });
}

async function fetchSoundboardSeed() {
  const fetchFeed = async (filter) => {
    const res = await fetch('https://online-soundboard.com/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
      body: `action=get-video-data&filter=${filter}&page=1`,
    });
    if (!res.ok) return [];
    const j = await res.json();
    return (j.result || []).map((s) => ({
      id: s.id,
      title: s.filename || `Sound #${s.id}`,
      category: s.category || 'memes',
      preview: s.previewimage || '',
      username: s.username || 'community',
      taps: Number(s.ranked_tap_count || 0),
    }));
  };
  const [allTime, hot] = await Promise.all([fetchFeed('all_time'), fetchFeed('hot')]);
  return { all_time: allTime, hot };
}

const DOSZONE_GENRE_MAP = {
  fps: 'Shooter',
  tps: 'Shooter',
  shmup: 'Shooter',
  racing: 'Racing',
  platformer: 'Platformer',
  sport: 'Sports',
  puzzle: 'Puzzle & Strategy',
  chess: 'Puzzle & Strategy',
  board: 'Puzzle & Strategy',
  card: 'Puzzle & Strategy',
  strategy: 'Puzzle & Strategy',
  rts: 'Puzzle & Strategy',
  tbs: 'Puzzle & Strategy',
  wargame: 'Puzzle & Strategy',
  '4x': 'Puzzle & Strategy',
  economic: 'Puzzle & Strategy',
  management: 'Puzzle & Strategy',
  simulator: 'Sandbox & Sim',
  'other-sim': 'Sandbox & Sim',
  rpg: 'Adventure & RPG',
  'turn-based-rpg': 'Adventure & RPG',
  'dungeon-crawler': 'Adventure & RPG',
  adventure: 'Adventure & RPG',
  quest: 'Adventure & RPG',
  'text-based': 'Adventure & RPG',
  arcade: 'Arcade',
  action: 'Arcade',
  fighting: 'Arcade',
  'beat-em-up': 'Arcade',
  '3d-action': 'Shooter',
  space: 'Shooter',
  educational: 'Puzzle & Strategy',
  fmv: 'Adventure & RPG',
  compilation: 'Arcade',
  'windows-31': 'Web Ports',
  'windows-95': 'Web Ports',
  'windows-98': 'Web Ports',
  'games-for-windows': 'Web Ports',
};

const DOSZONE_NON_GAME_PATHS = new Set([
  '/',
  '/account-deletion',
  '/privacy-policy',
  '/studio-v8',
  '/studio',
  '/offline',
  '/publish',
  '/preferences',
  '/blog',
  '/faq',
  '/download',
  '/top-games',
  '/mobile',
  '/mp',
  '/fr',
  '/ru',
  '/support',
  '/benchmarks',
  '/dos-zone-manifest',
  '/multiplayer',
  '/dmca',
  '/team',
  '/3dfx',
  '/grand-theft-auto-vice-city',
  '/grand-theft-auto2',
  '/gta-london',
  '/grand-theft-auto-london-1969-3dfx',
]);

async function fetchInBatches(items, batchSize, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const res = await Promise.all(chunk.map(fn));
    out.push(...res);
  }
  return out;
}

async function fetchDosZone() {
  const gameMap = new Map();
  const letters = ['number', ...'abcdefghijklmnopqrstuvwxyz'.split('')];

  // 1. Fetch all A-Z + # index pages to capture every cataloged DOS Zone game
  await fetchInBatches(letters, 9, async (letter) => {
    try {
      const res = await fetch(`https://dos.zone/starts-with/${letter}/`, {
        headers: { 'User-Agent': UA },
      });
      if (!res.ok) return;
      const html = await res.text();
      const re = /<a class="badge[^"]*" href="([^"]+)"[^>]*>([^<]+)<\/a>/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        const slug = normalizePath(m[1]);
        const title = cleanTitle(m[2]);
        if (!slug || !title || DOSZONE_NON_GAME_PATHS.has(slug)) continue;
        if (!gameMap.has(slug)) {
          gameMap.set(slug, {
            path: slug,
            title,
            category: inferCategory(title, 'Arcade'),
            thumb: null,
            isTop: false,
          });
        }
      }
    } catch {
      // ignore single letter fetch error
    }
  });

  // 2. Supplement with fuzzy-index.json (captures accented titles, Minesweeper, multiplayer entries)
  try {
    const fuzzyRes = await fetch('https://dos.zone/fuzzy-index.json', {
      headers: { 'User-Agent': UA },
    });
    if (fuzzyRes.ok) {
      const fuzzy = await fuzzyRes.json();
      if (Array.isArray(fuzzy)) {
        for (const entry of fuzzy) {
          const slug = normalizePath(entry?.v);
          const rawTitle = entry?.k?.target;
          if (!slug || !rawTitle) continue;
          if (slug.startsWith('/ru/') || slug.startsWith('/fr/') || slug.startsWith('/blog/') || slug.startsWith('/offline/')) {
            continue;
          }
          if (DOSZONE_NON_GAME_PATHS.has(slug)) continue;
          const title = cleanTitle(rawTitle);
          if (!title) continue;
          if (!gameMap.has(slug)) {
            gameMap.set(slug, {
              path: slug,
              title,
              category: inferCategory(title, 'Arcade'),
              thumb: null,
              isTop: false,
            });
          }
        }
      }
    }
  } catch {
    // non-fatal
  }

  // 3. Scrape top-games, mobile, mp, and genre pages for custom covers, genres, and top ranking
  const metaPages = [
    { url: 'https://dos.zone/top-games/', genre: null, isTop: true },
    { url: 'https://dos.zone/mobile/', genre: null, isTop: true },
    { url: 'https://dos.zone/mp/', genre: null, isTop: true },
    ...Object.keys(DOSZONE_GENRE_MAP).map((g) => ({
      url: `https://dos.zone/genre/${g}`,
      genre: g,
      isTop: false,
    })),
  ];

  await fetchInBatches(metaPages, 8, async ({ url, genre, isTop }) => {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) return;
      const html = await res.text();
      const cardRe =
        /<a href="([^"]+)" class="game-card[^"]*"[^>]*>[\s\S]*?<img[^>]+src="([^"]+)"[^>]*>[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>/g;
      let m;
      while ((m = cardRe.exec(html)) !== null) {
        const slug = normalizePath(m[1]);
        const imgSrc = m[2];
        const title = cleanTitle(m[3]);
        if (!slug || !title || DOSZONE_NON_GAME_PATHS.has(slug)) continue;

        let thumbPath = null;
        if (imgSrc && !imgSrc.includes('seo_image.jpg')) {
          if (imgSrc.startsWith('https://dos.zone/')) {
            thumbPath = imgSrc.slice('https://dos.zone'.length);
          } else if (imgSrc.startsWith('/')) {
            thumbPath = imgSrc;
          }
        }

        const mappedCat = genre ? DOSZONE_GENRE_MAP[genre] : null;
        const existing = gameMap.get(slug);
        if (!existing) {
          gameMap.set(slug, {
            path: slug,
            title,
            category: mappedCat || inferCategory(title, 'Arcade'),
            thumb: thumbPath ? { source: 'doszone', path: thumbPath } : null,
            isTop,
          });
        } else {
          if (thumbPath && !existing.thumb) {
            existing.thumb = { source: 'doszone', path: thumbPath };
          }
          if (mappedCat && (existing.category === 'Arcade' || existing.category === 'Web Ports')) {
            existing.category = mappedCat;
          }
          if (isTop) existing.isTop = true;
        }
      }
    } catch {
      // ignore single genre fetch error
    }
  });

  return Array.from(gameMap.values()).map((g) => ({
    title: g.title,
    description: 'Playable classic DOS / Windows browser game imported from DOS Zone',
    category: g.category,
    source: 'doszone',
    subSource: g.isTop ? 'top' : 'archive',
    path: g.path,
    thumb: g.thumb,
    priority: SOURCE_PRIORITY.doszone,
    thumbPriority: g.thumb ? 84 : -1,
    extraPop: g.isTop ? 55 : 0,
  }));
}

async function main() {
  console.log('Importing real game, tool, and soundboard catalogs from PlayTab, DOS Zone, Noah, Basket, and Truffled...');
  const [playtab, doszone, noah, basket, truffled, sbSeed] =
    await Promise.all([
      fetchPlayTab().catch((e) => { console.error('PlayTab:', e.message); return []; }),
      fetchDosZone().catch((e) => { console.error('DOS Zone:', e.message); return []; }),
      fetchNoah().catch((e) => { console.error('Noah:', e.message); return []; }),
      fetchBasket().catch((e) => { console.error('Basket:', e.message); return []; }),
      fetchTruffled().catch((e) => { console.error('Truffled:', e.message); return { games: [], tools: [] }; }),
      fetchSoundboardSeed().catch((e) => { console.error('Online SB:', e.message); return { all_time: [], hot: [] }; }),
    ]);

  console.log(
    `Raw counts -> PlayTab:${playtab.length} DOSZone:${doszone.length} Noah:${noah.length} Basket:${basket.length} Truffled:${truffled.games.length}+${truffled.tools.length}`
  );

  const allRawGames = [
    ...playtab,
    ...noah,
    ...basket,
    ...truffled.games,
    ...doszone,
  ];
  const byKey = new Map();

  for (const item of allRawGames) {
    const key = normalizeKey(item.title);
    if (!key || key.length < 1) continue;
    if (key === 'suggest a game' || key === 'request a game' || key === 'discord' || key === 'comments') continue;

    const srcEntry = {
      source: item.source,
      subSource: item.subSource,
      label: SOURCE_LABELS[item.source] || item.source,
      path: item.path,
      priority: item.priority,
    };

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        id: key.replace(/\s+/g, '-').slice(0, 64),
        title: item.title,
        description: item.description || '',
        category: item.category || inferCategory(item.title),
        sources: [srcEntry],
        thumb: item.thumb,
        thumbPriority: item.thumb ? (item.thumbPriority ?? item.priority) : -1,
        extraPop: item.extraPop || 0,
      });
    } else {
      if (!existing.sources.some((s) => s.source === srcEntry.source && s.path === srcEntry.path)) {
        existing.sources.push(srcEntry);
      }
      if (!existing.description && item.description) {
        existing.description = item.description;
      }
      if (existing.title === existing.title.toLowerCase() && item.title !== item.title.toLowerCase()) {
        existing.title = item.title;
      }
      if ((item.extraPop || 0) > existing.extraPop) {
        existing.extraPop = item.extraPop;
      }
      const tp = item.thumb ? (item.thumbPriority ?? item.priority) : -1;
      if (item.thumb && tp > existing.thumbPriority) {
        existing.thumb = item.thumb;
        existing.thumbPriority = tp;
      }
    }
  }

  const usedIds = new Set();
  const games = [];
  for (const g of byKey.values()) {
    g.sources.sort((a, b) => b.priority - a.priority);
    const uniqueOriginCount = new Set(g.sources.map((s) => s.source)).size;
    let pop = uniqueOriginCount * 24 + (g.thumb ? 20 : 0) + (g.description ? 15 : 0) + (g.extraPop || 0);
    if (POPULAR_BOOST_RE.test(g.title)) pop += 80;

    let finalId = g.id || 'game';
    let n = 2;
    while (usedIds.has(finalId)) {
      finalId = `${g.id}-${n++}`;
    }
    usedIds.add(finalId);

    games.push({
      id: finalId,
      title: g.title,
      desc: g.description,
      cat: g.category,
      pop,
      thumb: g.thumb,
      sources: g.sources.map(({ source, subSource, label, path: p }) => ({
        s: source,
        sub: subSource,
        l: label,
        p,
      })),
    });
  }

  games.sort((a, b) => b.pop - a.pop || a.title.localeCompare(b.title));

  const tools = truffled.tools.map((t, idx) => ({
    id: `tool-${normalizeKey(t.title).replace(/\s+/g, '-') || idx}`,
    title: t.title,
    desc: t.description,
    cat: 'Tools',
    pop: 100 - idx,
    thumb: t.thumb,
    sources: [{ s: t.source, sub: t.subSource, l: SOURCE_LABELS[t.source], p: t.path }],
  }));

  const stats = {
    totalUniqueGames: games.length,
    totalTools: tools.length,
    totalRawEntries: allRawGames.length,
    bySource: {
      playtab: playtab.length,
      doszone: doszone.length,
      noah: noah.length,
      basket: basket.length,
      truffled: truffled.games.length + truffled.tools.length,
    },
    importedAt: new Date().toISOString(),
  };

  fs.writeFileSync(path.join(OUT_DIR, 'catalog.json'), JSON.stringify({ stats, games, tools }));
  fs.writeFileSync(path.join(OUT_DIR, 'soundboard-seed.json'), JSON.stringify(sbSeed));

  console.log('Saved catalog.json:', JSON.stringify(stats));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
