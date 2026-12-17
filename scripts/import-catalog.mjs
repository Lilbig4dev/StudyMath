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
  gilla: 105,
  truffled: 95,
  basket: 88,
  noah: 70,
};

const SOURCE_LABELS = {
  gilla: 'LILBIG4DEVS',
  noah: "Noah's Tutoring",
  truffled: 'Truffled',
  basket: 'Basket / Kiwi',
};

const POPULAR_BOOST_RE = /(slope|1v1\.lol|ovo|bitlife|coreball|geometry dash|retro bowl|drift hunters|minecraft|eaglercraft|fnaf|five nights|bloons|subway surfers|snow rider|basket random|run 3|cookie clicker|drive mad|monkey mart|polytrack|smash karts|undertale|hollow knight|ultrakill|buckshot roulette|escape road|ragdoll|crazy cattle|balatro|stardew|cuphead|celeste|stanley parable|r\.e\.p\.o|friday night funkin|fnf|happy wheels|papa'?s|moto x3m|getaway shootout|rooftop snipers|fireboy|stickman|temple run|jetpack joyride|crossy road|cut the rope|plants vs zombies|terraria|block blast|suika|melon|people playground|doom|quake|halflife|half-life|portal|superhot|krunker|shell shockers|paper\.io|hole\.io|slither\.io|agar\.io|world's hardest|vex |flappy|tetris|chess|2048|wordle|uno|among us|fall guys|stumble|granny|baldi|time shooter|funny shooter|soccer random|boxing random|volley random|tiny fishing|idle breakout|learn to fly|duck life|henry stickmin|riddle school|age of war|swords and sandals|bad ice cream|jacksmith|fancy pants|super mario|pokemon|sonic|zelda|crash bandicoot|nazi zombies|earn to die|cluster rush|60 seconds|antonblast)/i;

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

async function fetchGilla() {
  const res = await fetch('https://gillawebxr.pages.dev/', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Gilla HTTP ${res.status}`);
  return [
    {
      title: 'Gilla',
      description: 'Gilla WebXR multiplayer ape game imported from gillawebxr.pages.dev',
      category: 'LILBIG4DEVS games',
      source: 'gilla',
      subSource: 'webxr',
      path: '/',
      thumb: { source: 'gilla', path: '/assets/tex/Gilla_LoadingSanta.jpg' },
      priority: SOURCE_PRIORITY.gilla,
      thumbPriority: 105,
    },
  ];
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

async function main() {
  console.log('Importing real game, tool, and soundboard catalogs from LILBIG4DEVS, Noah, Basket, and Truffled...');
  const [gilla, noah, basket, truffled, sbSeed] =
    await Promise.all([
      fetchGilla().catch((e) => { console.error('Gilla:', e.message); return []; }),
      fetchNoah().catch((e) => { console.error('Noah:', e.message); return []; }),
      fetchBasket().catch((e) => { console.error('Basket:', e.message); return []; }),
      fetchTruffled().catch((e) => { console.error('Truffled:', e.message); return { games: [], tools: [] }; }),
      fetchSoundboardSeed().catch((e) => { console.error('Online SB:', e.message); return { all_time: [], hot: [] }; }),
    ]);

  console.log(
    `Raw counts -> Gilla:${gilla.length} Noah:${noah.length} Basket:${basket.length} Truffled:${truffled.games.length}+${truffled.tools.length}`
  );

  const allRawGames = [
    ...gilla,
    ...noah,
    ...basket,
    ...truffled.games,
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
    let pop = uniqueOriginCount * 24 + (g.thumb ? 20 : 0) + (g.description ? 15 : 0);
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
      gilla: gilla.length,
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
