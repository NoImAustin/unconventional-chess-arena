// Quirks QA: verifies each bot's defining behaviour actually happens.
// Run: node scripts/test-quirks.js   (no server needed)
import fs from 'fs';
import path from 'path';
import ChessGame from '../src/core/chess-engine/game.js';
import { BotBase } from '../src/core/bot-system/bot-base.js';
import { rankMoves } from '../src/core/bot-system/engine.js';

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

async function loadBot(id) {
  const meta = JSON.parse(fs.readFileSync(path.join('src', 'bots', id, 'metadata.json'), 'utf8'));
  const mod = await import('../src/bots/' + id + '/bot.js');
  return { Bot: mod.default, meta };
}

function gameFrom(fen) { const g = new ChessGame(); if (fen) g.load(fen); return g; }
async function play(botId, setup, config = {}, fenAfter = 'e4') {
  const { Bot, meta } = await loadBot(botId);
  const game = gameFrom(setup);
  if (fenAfter) game.move(fenAfter);
  const bot = new Bot(botId, meta);
  await bot.init({ game, color: 'b', config });
  return { bot, game, result: await bot.selectMove(game) };
}

// ---------- Generic legality for ALL bots ----------
{
  const ids = fs.readdirSync('src/bots').filter((d) => !d.startsWith('_') && fs.existsSync(path.join('src', 'bots', d, 'bot.js')));
  let allLegal = true;
  for (const id of ids) {
    try {
      const { bot, game, result } = await play(id, null, { engineEnabled: false });
      const legal = result && (result.undo === true || result.pass === true || game.moves().includes(result.san));
      if (!legal) { allLegal = false; console.log(`  illegal/no move: ${id} -> ${JSON.stringify(result)?.slice(0, 120)}`); }
    } catch (e) {
      allLegal = false;
      console.log(`  exception: ${id} -> ${e.message}`);
    }
  }
  check('ALL bots return legal moves from start position', allLegal, `${ids.length} bots`);
}

// ---------- Blunderfish ----------
{
  const fen = null;
  const afterE4 = gameFrom(fen); afterE4.move('e4');
  const best = rankMoves(afterE4.fen(), { depth: 3 })[0].san;
  let alwaysBest = true, alwaysBlunder = true, sawLoss = false;
  for (let i = 0; i < 6; i++) {
    const a = await play('blunderfish', fen, { blunderProbability: 0, engineEnabled: false });
    if (a.result.san !== best) alwaysBest = false;
    const b = await play('blunderfish', fen, { blunderProbability: 100, engineEnabled: false });
    if (b.result.san === best) alwaysBlunder = false;
    if (b.result.metadata && b.result.metadata.evalLossCp >= 80) sawLoss = true;
  }
  check('Blunderfish 0% = always engine best', alwaysBest, `best=${best}`);
  check('Blunderfish 100% = always blunders (never best)', alwaysBlunder);
  check('Blunderfish blunders are measurably worse (>=80cp)', sawLoss);
}

// ---------- Defensive Fortress: never hangs the bishop ----------
{
  const FEN = 'rnbqk2r/pppp1ppp/5p2/6B1/8/8/PPPP1PPP/RNBQK2R w - - 0 1';
  const { bot, game, result } = await play('defensive-fortress', FEN, {}, null);
  const hang = BotBase.hangingAfter(game, result.san);
  check('Fortress saves attacked bishop (no hang)', !hang.hangs, `chose ${result.san}`);
}

// Fortress self-play: vs greedy white, fortress moves never hang minor+ when avoidable
{
  const { Bot, meta } = await loadBot('defensive-fortress');
  const game = gameFrom(null);
  const bot = new Bot('defensive-fortress', meta);
  await bot.init({ game, color: 'b', config: {} });
  let hangs = 0, checked = 0;
  for (let ply = 0; ply < 24 && !game.isGameOver(); ply++) {
    if (game.turn() === 'w') {
      const mv = rankMoves(game.fen(), { depth: 1 })[0];
      game.move(mv.san);
    } else {
      const legal = game.moves({ verbose: true });
      const safeExists = legal.some((m) => !BotBase.hangingAfter(game, m.san).hangs);
      const res = await bot.selectMove(game);
      const h = BotBase.hangingAfter(game, res.san);
      if (safeExists && h.hangs && h.value >= 300) hangs++;
      checked++;
      game.move(res.san);
    }
  }
  check('Fortress never hangs minor+ when avoidable (self-play)', hangs === 0, `${checked} fortress moves, ${hangs} hangs`);
}

// ---------- Restrictions ----------
{
  let okN = true, okP = true;
  for (let i = 0; i < 8; i++) {
    const n = await play('knightmare', null, {});
    if (n.game.getPiece(n.result.san ? (n.game.moves({ verbose: true }).find((m) => m.san === n.result.san) || {}).from : '')?.type !== 'n') okN = false;
    const p = await play('pawn-army', null, {});
    const pm = p.game.moves({ verbose: true }).find((m) => m.san === p.result.san);
    if (!pm || p.game.getPiece(pm.from)?.type !== 'p') okP = false;
  }
  check('Knightmare only moves knights', okN);
  check('Pawn Army only moves pawns', okP);
}

// ---------- Captures / checks / mate avoidance ----------
{
  const FREE_QUEEN = '4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1';
  // Tyrant as WHITE capturing queen: play() sets bot as black after e4 — instead test as white directly
  const { Bot, meta } = await loadBot('royal-tyrant');
  const g1 = gameFrom(FREE_QUEEN);
  const tyrant = new Bot('royal-tyrant', meta);
  await tyrant.init({ game: g1, color: 'w', config: {} });
  const r1 = await tyrant.selectMove(g1);
  check('Royal Tyrant takes a free queen', r1.metadata.queenCapture === true, r1.san);

  const hoard = await play('material-hoarder', '4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1', {}, null).catch(() => null);
  // play() inits bot as black; redo as white for hoarder
  const { Bot: HB } = await loadBot('material-hoarder');
  const g2 = gameFrom('4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1');
  const hb = new HB('material-hoarder', (await loadBot('material-hoarder')).meta);
  await hb.init({ game: g2, color: 'w', config: {} });
  const r2 = await hb.selectMove(g2);
  check('Material Hoarder takes free pawn', r2.metadata.capture === true, r2.san);

  const og = new (await loadBot('one-move-genius')).Bot('one-move-genius', (await loadBot('one-move-genius')).meta);
  const g3 = gameFrom(FREE_QUEEN);
  await og.init({ game: g3, color: 'w', config: {} });
  let queenGrabs = 0;
  for (let i = 0; i < 10; i++) { const rr = await og.selectMove(g3); if (rr.metadata.capture) queenGrabs++; }
  check('One-Move Genius grabs free queen (depth-1, usually)', queenGrabs >= 6, `${queenGrabs}/10`);

  const { Bot: PB, meta: pmeta } = await loadBot('pacifist');
  const g4 = gameFrom('r1bqk2r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1');
  const pb = new PB('pacifist', pmeta);
  await pb.init({ game: g4, color: 'w', config: {} });
  const r4 = await pb.selectMove(g4);
  check('Pacifist refuses mate while enemy pieces remain', r4.san !== 'Qxf7#', r4.san);

  const { Bot: BB, meta: bmeta } = await loadBot('the-bully');
  const g5 = gameFrom('5k2/8/8/8/8/8/8/3QK3 w - - 0 1');
  const bb = new BB('the-bully', bmeta);
  await bb.init({ game: g5, color: 'w', config: {} });
  let checks = 0;
  for (let i = 0; i < 10; i++) { const rr = await bb.selectMove(g5); if (rr.metadata.check) checks++; }
  check('Bully gives check when available (most trials)', checks >= 5, `${checks}/10`);
}

// ---------- Chaos variety ----------
{
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    const { result } = await play('chaos-engine', null, { chaosLevel: 60 });
    if (result?.san) seen.add(result.san);
  }
  check('Chaos Engine is genuinely unpredictable', seen.size >= 5, `${seen.size} distinct moves`);
}

// ---------- Sacrificer ----------
{
  const { Bot, meta } = await loadBot('the-sacrificer');
  const g = gameFrom('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1');
  const bot = new Bot('the-sacrificer', meta);
  await bot.init({ game: g, color: 'w', config: { sacrificeWillingness: 100 } });
  let sacs = 0;
  for (let i = 0; i < 40; i++) {
    const r = await bot.selectMove(g);
    const h = BotBase.hangingAfter(g, r.san);
    if (h.hangs && h.value >= 300) sacs++;
  }
  check('Sacrificer offers minor pieces (sacrifices occur)', sacs >= 1, `${sacs}/40 trials`);
}

// ---------- Copycat / Doppelganger observation fix ----------
{
  const { Bot: CB, meta: cmeta } = await loadBot('copycat');
  const g = gameFrom(null); g.move('e4');
  const bot = new CB('copycat', cmeta);
  await bot.init({ game: g, color: 'b', config: { copyProbability: 100 } });
  bot.recordOpponentMove('e4', 'e2', 'e4', 'p');
  let pawnMoves = 0;
  for (let i = 0; i < 10; i++) {
    const r = await bot.selectMove(g);
    const mv = g.moves({ verbose: true }).find((m) => m.san === r.san);
    if (mv && g.getPiece(mv.from)?.type === 'p') pawnMoves++;
  }
  check('Copycat mirrors pawn move with a pawn', pawnMoves === 10, `${pawnMoves}/10`);

  const { Bot: DB, meta: dmeta } = await loadBot('doppelganger');
  const g2 = gameFrom(null); g2.move('Nf3');
  const db = new DB('doppelganger', dmeta);
  await db.init({ game: g2, color: 'b', config: { mirrorProbability: 100 } });
  db.recordOpponentMove('Nf3', 'g1', 'f3', 'n');
  let knights = 0;
  for (let i = 0; i < 10; i++) {
    const r = await db.selectMove(g2);
    const mv = g2.moves({ verbose: true }).find((m) => m.san === r.san);
    if (mv && g2.getPiece(mv.from)?.type === 'n') knights++;
  }
  check('Doppelganger mirrors knight move with a knight', knights === 10, `${knights}/10`);
}

// ---------- Amnesiac memory bound ----------
{
  const { Bot, meta } = await loadBot('amnesiac');
  const g = gameFrom(null);
  const bot = new Bot('amnesiac', meta);
  await bot.init({ game: g, color: 'b', config: { memoryDepth: 3 } });
  for (let i = 0; i < 12; i++) bot.recordOpponentMove('e4');
  check('Amnesiac memory is bounded', bot.getStats().recentMemory.length <= 3, `len=${bot.getStats().recentMemory.length}`);
}

// ---------- Opening Addict book ----------
{
  const bookMoves = new Set(['e5', 'c5', 'e6', 'c6']);
  let inBook = 0;
  for (let i = 0; i < 8; i++) {
    const { result } = await play('opening-addict', null, {});
    if (bookMoves.has(result.san)) inBook++;
  }
  check('Opening Addict plays book moves after 1.e4', inBook === 8, `${inBook}/8`);
}

// ---------- Endgame Specialist ----------
{
  const FEN = '8/8/4k3/8/8/3KP3/8/8 w - - 0 1';
  const { Bot, meta } = await loadBot('endgame-specialist');
  const g = gameFrom(FEN);
  const bot = new Bot('endgame-specialist', meta);
  await bot.init({ game: g, color: 'w', config: {} });
  const top = rankMoves(g.fen(), { depth: 3 }).slice(0, 2).map((m) => m.san);
  const r = await bot.selectMove(g);
  check('Endgame Specialist plays top engine move in endgame', top.includes(r.san), `${r.san} top=${top.join(',')}`);
}

// ---------- Reverse / Anti avoid best ----------
{
  const rev = await play('reverse-stockfish', null, { unconventionality: 100 });
  check('Reverse Stockfish avoids engine best', rev.result.san !== rev.result.metadata.stockfishBest, `${rev.result.san} vs best ${rev.result.metadata.stockfishBest}`);
  const anti = await play('anti-stockfish', null, { avoidBestMoveChance: 100 });
  check('Anti-Stockfish avoids engine best', anti.result.san !== anti.result.metadata.stockfishBest, `${anti.result.san} vs best ${anti.result.metadata.stockfishBest}`);
}

// ---------- Final Boss modes ----------
{
  const { Bot, meta } = await loadBot('final-boss');
  const g = gameFrom(null); g.move('e4');
  const bot = new Bot('final-boss', meta);
  await bot.init({ game: g, color: 'b', config: { blunderChance: 40, sacrificeChance: 40 } });
  const modes = new Set();
  for (let i = 0; i < 30; i++) { const r = await bot.selectMove(g); if (r.metadata) modes.add(r.metadata.mode); }
  check('Final Boss shows multiple modes', modes.has('strong') && modes.size >= 2, [...modes].join(','));
}

// ---------- Impossible hidden rules ----------
{
  let foundKnightRule = false;
  for (let i = 0; i < 40 && !foundKnightRule; i++) {
    const { Bot, meta } = await loadBot('impossible-bot');
    const g = gameFrom(null); g.move('e4');
    const bot = new Bot('impossible-bot', meta);
    await bot.init({ game: g, color: 'b', config: {} });
    if (bot.getStats().hiddenRule === 'knights-only') {
      const r = await bot.selectMove(g);
      const mv = g.moves({ verbose: true }).find((m) => m.san === r.san);
      foundKnightRule = !!mv && g.getPiece(mv.from)?.type === 'n';
    }
  }
  check('Impossible Bot knights-only hidden rule obeyed', foundKnightRule);
}

// ---------- Conspiracy queen objective ----------
{
  let ok = false;
  for (let i = 0; i < 40 && !ok; i++) {
    const { Bot, meta } = await loadBot('the-conspiracy');
    const g = gameFrom('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
    const bot = new Bot('the-conspiracy', meta);
    await bot.init({ game: g, color: 'w', config: {} });
    if (bot.getStats().objective === 'capture-queen') {
      const r = await bot.selectMove(g);
      ok = r.metadata.queenCapture === true || r.metadata.capturedPiece === 'q';
    }
  }
  check('Conspiracy captures queen when objective is capture-queen', ok);
}

// ---------- Evolution learning ----------
{
  const { Bot, meta } = await loadBot('evolution-engine');
  const g = gameFrom(null);
  const bot = new Bot('evolution-engine', meta);
  await bot.init({ game: g, color: 'b', config: {} });
  const r = await bot.selectMove(g);
  await bot.onGameEnd({ result: 'win', reason: 'checkmate' });
  check('Evolution Engine learns from a win', bot.getStats().learnedPositions > 0 && !!r.san, `learned=${bot.getStats().learnedPositions}`);
}

// ---------- Time Traveler undo ----------
{
  const { Bot, meta } = await loadBot('the-time-traveler');
  const g = gameFrom(null); g.move('e4'); g.move('e5');
  const bot = new Bot('the-time-traveler', meta);
  await bot.init({ game: g, color: 'w', config: {} });
  bot.recordMyMove('Nf3');
  let undos = 0;
  for (let i = 0; i < 60; i++) { const r = await bot.selectMove(g); if (r && r.undo) undos++; }
  check('Time Traveler sometimes undoes its move', undos >= 1, `${undos}/60`);
}

// ---------- Psychopath mode shifts ----------
{
  const { Bot, meta } = await loadBot('psychopath');
  const g = gameFrom(null); g.move('e4');
  const bot = new Bot('psychopath', meta);
  await bot.init({ game: g, color: 'b', config: { shiftFrequency: 3 } });
  const modes = new Set();
  for (let i = 0; i < 36; i++) { const r = await bot.selectMove(g); modes.add(r.metadata.mode); }
  check('Psychopath shifts strategies mid-game', modes.size >= 2, [...modes].join(','));
}

console.log(`\n${results.filter((r) => r.pass).length}/${results.length} quirk checks passed`);
process.exit(results.every((r) => r.pass) ? 0 : 1);
