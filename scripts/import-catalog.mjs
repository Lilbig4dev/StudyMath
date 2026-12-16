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
  voya: 100,
  'tt-custom': 99,
  'sumi-ports': 98,
  'tt-tglsc': 97,
  truffled: 95,
  flvr: 94,
  'tt-gnmath': 93,
  'sumi-seraph': 92,
  'tt-seraph': 91,
  auro: 90,
  strobeeri: 89,
  basket: 88,
  utopia: 86,
  boba: 84,
  'sumi-ugs': 82,
  noah: 70,
  gnmath: 68,
};

const SOURCE_LABELS = {
  gilla: 'LILBIG4DEVS',
  noah: "Noah's Tutoring",
  voya: 'Voya',
  truffled: 'Truffled',
  basket: 'Basket / Kiwi',
  sumi: 'Sumi',
  flvr: 'Flare',
  utopia: 'Utopia',
  boba: 'Boba',
  tt: 'TT',
  auro: 'Aurora',
  strobeeri: 'Strobeeri',
  gnmath: 'GN-Math',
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

async function fetchVoya() {
  const res = await fetch('https://voya.mydreamworld.co.za/games.json', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Voya HTTP ${res.status}`);
  const arr = await res.json();
  return arr
    .filter((g) => g && g.name && g.url && !/^https?:\/\//i.test(g.url))
    .map((g) => ({
      title: cleanTitle(g.name),
      description: '',
      source: 'voya',
      subSource: 'gn-math',
      path: normalizePath(g.url),
      thumb: g.image ? { source: 'voya', path: normalizePath(g.image) } : null,
      priority: SOURCE_PRIORITY.voya,
      thumbPriority: 94,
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

async function fetchSumi() {
  const res = await fetch('https://sumi.mydreamworld.co.za/s5d8/data/games.json', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Sumi HTTP ${res.status}`);
  const data = await res.json();
  const items = [];
  for (const src of data.sources || []) {
    const id = src.id;
    if (id === 'gn-math') continue;
    for (const entry of src.games || []) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const [slug, urlPath, thumbPath, displayName] = entry;
      const rawTitle = displayName || slug;
      if (!rawTitle || !urlPath) continue;
      const sub = id === 'ports' ? 'ports' : id === 'seraph' ? 'seraph' : 'ugs';
      items.push({
        title: cleanTitle(rawTitle),
        description: id === 'ports' ? 'Full WebGL/Godot web port from Sumi' : '',
        source: 'sumi',
        subSource: sub,
        path: normalizePath(urlPath),
        thumb: thumbPath ? { source: 'sumi', path: normalizePath(thumbPath) } : null,
        priority: id === 'ports' ? SOURCE_PRIORITY['sumi-ports'] : id === 'seraph' ? SOURCE_PRIORITY['sumi-seraph'] : SOURCE_PRIORITY['sumi-ugs'],
        thumbPriority: id === 'ports' ? 92 : 80,
      });
    }
  }
  return items;
}

async function fetchFlvr() {
  const res = await fetch('https://flvr.mydreamworld.co.za/api/games', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Flvr HTTP ${res.status}`);
  const data = await res.json();
  return (data.games || [])
    .filter((g) => g && g.id && g.name)
    .map((g) => ({
      title: cleanTitle(g.name),
      description: '',
      source: 'flvr',
      subSource: 'flare',
      path: `/__flvr_game/${encodeURIComponent(g.id)}`,
      thumb: g.thumb ? { source: 'flvr', path: normalizePath(g.thumb) } : null,
      priority: SOURCE_PRIORITY.flvr,
      thumbPriority: 91,
    }));
}

async function fetchUtopia() {
  const res = await fetch('https://utopia.mydreamworld.co.za/gams/', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Utopia HTTP ${res.status}`);
  const html = await res.text();
  const items = [];
  const re = /<a\b[^>]*href=["'](\/gams\/gfiles\/[^"']+)["'][^>]*>([^<]+)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const [, href, text] = m;
    const title = cleanTitle(text);
    if (!title || title.length < 2) continue;
    items.push({
      title,
      description: href.includes('/flash/') ? 'Classic Flash (Ruffle) game imported from Utopia' : 'Imported HTML5 game from Utopia',
      source: 'utopia',
      subSource: href.includes('/flash/') ? 'flash' : 'utopia',
      path: normalizePath(href),
      thumb: null,
      priority: SOURCE_PRIORITY.utopia,
      thumbPriority: 0,
    });
  }
  return items;
}

async function fetchBobaGames() {
  const res = await fetch('https://boba.mydreamworld.co.za/api/play/games', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Boba HTTP ${res.status}`);
  const arr = await res.json();
  const items = [];
  for (const g of arr) {
    if (!g || !g.name || !g.url) continue;
    let gamePath = null;
    try {
      const u = new URL(g.url);
      if (u.hostname === 'truffled.lol') {
        gamePath = u.pathname + u.search;
      }
    } catch {
      // ignore
    }
    if (!gamePath) continue;
    items.push({
      title: cleanTitle(g.name),
      description: '',
      source: 'boba',
      subSource: 'boba',
      path: `/__boba_truffled${gamePath}`,
      thumb: g.cover ? { source: 'boba', path: normalizePath(g.cover) } : null,
      priority: SOURCE_PRIORITY.boba,
      thumbPriority: 85,
    });
  }
  return items;
}

async function fetchTT() {
  const files = [
    ['custom.json', 'custom', SOURCE_PRIORITY['tt-custom'], 95],
    ['tglsc.json', 'tglsc', SOURCE_PRIORITY['tt-tglsc'], 93],
    ['seraph.json', 'seraph', SOURCE_PRIORITY['tt-seraph'], 86],
    ['gn-math.json', 'gn-math', SOURCE_PRIORITY['tt-gnmath'], 87],
  ];
  const all = [];
  await Promise.all(
    files.map(async ([file, sub, prio, thumbPrio]) => {
      try {
        const res = await fetch(`https://tt.mydreamworld.co.za/${file}`, { headers: { 'User-Agent': UA } });
        if (!res.ok) return;
        const arr = await res.json();
        for (const g of Array.isArray(arr) ? arr : []) {
          if (!g || !g.name || !g.url || /^https?:\/\//i.test(g.url)) continue;
          all.push({
            title: cleanTitle(g.name),
            description: sub === 'custom' ? 'Web port imported from TT' : '',
            source: 'tt',
            subSource: sub,
            path: normalizePath(g.url),
            thumb: g.image && !/^https?:\/\//i.test(g.image) ? { source: 'tt', path: normalizePath(g.image) } : null,
            priority: prio,
            thumbPriority: thumbPrio,
          });
        }
      } catch {
        // skip
      }
    })
  );
  return all;
}

async function fetchAuro() {
  const res = await fetch('https://auro.mydreamworld.co.za/gn-math.json', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Auro HTTP ${res.status}`);
  const arr = await res.json();
  return (Array.isArray(arr) ? arr : [])
    .filter((g) => g && g.name && g.url && !/^https?:\/\//i.test(g.url))
    .map((g) => ({
      title: cleanTitle(g.name),
      description: '',
      source: 'auro',
      subSource: 'gn-math',
      path: normalizePath(g.url),
      thumb: g.image && !/^https?:\/\//i.test(g.image) ? { source: 'auro', path: normalizePath(g.image) } : null,
      priority: SOURCE_PRIORITY.auro,
      thumbPriority: 84,
    }));
}

async function fetchStrobeeri() {
  const res = await fetch('https://strobeeri.mydreamworld.co.za/gn-math.json', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Strobeeri HTTP ${res.status}`);
  const arr = await res.json();
  return (Array.isArray(arr) ? arr : [])
    .filter((g) => g && g.name && g.url && !/^https?:\/\//i.test(g.url))
    .map((g) => ({
      title: cleanTitle(g.name),
      description: '',
      source: 'strobeeri',
      subSource: 'gn-math',
      path: normalizePath(g.url),
      thumb: g.image && !/^https?:\/\//i.test(g.image) ? { source: 'strobeeri', path: normalizePath(g.image) } : null,
      priority: SOURCE_PRIORITY.strobeeri,
      thumbPriority: 83,
    }));
}

async function fetchGnMathDev() {
  const res = await fetch('https://gn-math.dev/games.html', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`GNMath HTTP ${res.status}`);
  const html = await res.text();
  const items = [];
  const re = /<a\b[^>]*href=["']\/games\.html\?id=(\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const [, id, inner] = m;
    const spanMatch = inner.match(/<span[^>]*>([\s\S]*?)<\/span>/i);
    const title = cleanTitle(spanMatch ? spanMatch[1] : inner);
    if (!title || title.startsWith('[!]')) continue;
    items.push({
      title,
      description: '',
      source: 'gnmath',
      subSource: 'gn-math.dev',
      path: `/games.html?id=${id}`,
      thumb: null,
      priority: SOURCE_PRIORITY.gnmath,
      thumbPriority: 0,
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

async function fetchSolaraSoundboard() {
  const res = await fetch('https://solara.mydreamworld.co.za/soundboard.json', { headers: { 'User-Agent': UA } });
  if (!res.ok) return [];
  const arr = await res.json();
  return (Array.isArray(arr) ? arr : [])
    .filter((s) => s && s.n && s.m && typeof s.m === 'string' && s.m.startsWith('/media/sounds/'))
    .map((s, idx) => ({
      id: idx + 1,
      title: String(s.n).trim(),
      color: String(s.c || 'rgb(99, 102, 241)'),
      path: s.m,
    }));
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
  console.log('Importing real game, tool, and soundboard catalogs from all libraries...');
  const [gilla, noah, voya, truffled, basket, sumi, flvr, utopia, boba, tt, auro, strobeeri, gnmath, solaraSb, sbSeed] =
    await Promise.all([
      fetchGilla().catch((e) => { console.error('Gilla:', e.message); return []; }),
      fetchNoah().catch((e) => { console.error('Noah:', e.message); return []; }),
      fetchVoya().catch((e) => { console.error('Voya:', e.message); return []; }),
      fetchTruffled().catch((e) => { console.error('Truffled:', e.message); return { games: [], tools: [] }; }),
      fetchBasket().catch((e) => { console.error('Basket:', e.message); return []; }),
      fetchSumi().catch((e) => { console.error('Sumi:', e.message); return []; }),
      fetchFlvr().catch((e) => { console.error('Flvr:', e.message); return []; }),
      fetchUtopia().catch((e) => { console.error('Utopia:', e.message); return []; }),
      fetchBobaGames().catch((e) => { console.error('Boba:', e.message); return []; }),
      fetchTT().catch((e) => { console.error('TT:', e.message); return []; }),
      fetchAuro().catch((e) => { console.error('Auro:', e.message); return []; }),
      fetchStrobeeri().catch((e) => { console.error('Strobeeri:', e.message); return []; }),
      fetchGnMathDev().catch((e) => { console.error('GNMath:', e.message); return []; }),
      fetchSolaraSoundboard().catch((e) => { console.error('Solara SB:', e.message); return []; }),
      fetchSoundboardSeed().catch((e) => { console.error('Online SB:', e.message); return { all_time: [], hot: [] }; }),
    ]);

  console.log(
    `Raw counts -> Gilla:${gilla.length} Noah:${noah.length} Voya:${voya.length} Truffled:${truffled.games.length}+${truffled.tools.length} Basket:${basket.length} Sumi:${sumi.length} Flare:${flvr.length} Utopia:${utopia.length} Boba:${boba.length} TT:${tt.length} Auro:${auro.length} Strobeeri:${strobeeri.length} GNMath:${gnmath.length} SolaraSB:${solaraSb.length}`
  );

  const allRawGames = [
    ...gilla,
    ...noah,
    ...voya,
    ...truffled.games,
    ...basket,
    ...sumi,
    ...flvr,
    ...utopia,
    ...boba,
    ...tt,
    ...auro,
    ...strobeeri,
    ...gnmath,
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
        category: item.category || (item.subSource === 'ports' || item.subSource === 'custom' ? 'Web Ports' : inferCategory(item.title)),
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
    if (g.sources[0].subSource === 'ports' || g.sources[0].subSource === 'custom') pop += 30;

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
    totalSolaraSounds: solaraSb.length,
    totalRawEntries: allRawGames.length,
    bySource: {
      gilla: gilla.length,
      noah: noah.length,
      voya: voya.length,
      truffled: truffled.games.length + truffled.tools.length,
      basket: basket.length,
      sumi: sumi.length,
      flvr: flvr.length,
      utopia: utopia.length,
      boba: boba.length,
      tt: tt.length,
      auro: auro.length,
      strobeeri: strobeeri.length,
      gnmath: gnmath.length,
    },
    importedAt: new Date().toISOString(),
  };

  fs.writeFileSync(path.join(OUT_DIR, 'catalog.json'), JSON.stringify({ stats, games, tools }));
  fs.writeFileSync(path.join(OUT_DIR, 'soundboard-seed.json'), JSON.stringify(sbSeed));
  fs.writeFileSync(path.join(OUT_DIR, 'solara-soundboard.json'), JSON.stringify(solaraSb));

  console.log('Saved catalog.json:', JSON.stringify(stats));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
