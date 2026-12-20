// Every bot × every colour: plays short games as White and as Black against
// a depth-1 opponent, asserting every returned move is legal in position,
// plus house-bot repertoire + queen-hang guarantees.
// Run: node scripts/test-all-colors.js
import fs from 'fs';
import path from 'path';
import ChessGame from '../src/core/chess-engine/game.js';
import { BotBase } from '../src/core/bot-system/bot-base.js';
import { rankMoves } from '../src/core/bot-system/engine.js';

const HOUSE_1400 = new Set(['luke', 'antoine', 'justice', 'austin']);
let failures = 0;

async function loadBot(id) {
  const metaPath = path.join('src', 'bots', id, 'metadata.json');
  const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : { id };
  const mod = await import('../src/bots/' + id + '/bot.js');
  return { Bot: mod.default, meta };
}

async function playGames(botId, color) {
  const { Bot, meta } = await loadBot(botId);
  const game = new ChessGame();
  const bot = new Bot(botId, meta);
  await bot.init({ game, color, config: {} });
  let queenHangs = 0;
  let botMoves = 0;
  for (let ply = 0; ply < 24 && !game.isGameOver(); ply++) {
    if (game.turn() === color) {
      const res = await bot.selectMove(game);
      if (!res) return { ok: false, why: 'bot returned null' };
      if (res.undo) {
        // Time Traveler: undo applied externally in real games; here just undo twice if possible
        game.undo(); game.undo();
        continue;
      }
      if (res.pass) { console.log(`  note ${botId} (${color}) passed`); break; }
      if (!game.moves().includes(res.san)) {
        return { ok: false, why: `illegal move ${res.san} at ply ${ply}, fen=${game.fen()}` };
      }
      if (HOUSE_1400.has(botId)) {
        const hang = BotBase.hangingAfter(game, res.san);
        if (hang.hangs && hang.value >= 900 && !res.san.includes('#')) queenHangs++;
      }
      try { game.move(res.san); } catch (e) { return { ok: false, why: `move threw ${res.san}: ${e.message}` }; }
      botMoves++;
    } else {
      const opp = rankMoves(game.fen(), { depth: 1 })[0];
      if (!opp) break;
      game.move(opp.san);
    }
  }
  return { ok: true, botMoves, queenHangs };
}

async function main() {
  const ids = fs.readdirSync('src/bots').filter((d) => !d.startsWith('_') && fs.existsSync(path.join('src', 'bots', d, 'bot.js')));
  console.log(`Testing ${ids.length} bots × 2 colours...\n`);
  for (const id of ids) {
    for (const color of ['w', 'b']) {
      try {
        const r = await playGames(id, color);
        const label = `${id} as ${color === 'w' ? 'White' : 'Black'}`;
        if (r.ok) {
          let ok = true;
          if (HOUSE_1400.has(id) && r.queenHangs > 0) ok = false;
          console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} — ${r.botMoves} moves${HOUSE_1400.has(id) ? `, queen hangs: ${r.queenHangs}` : ''}`);
          if (!ok) failures++;
        } else {
          failures++;
          console.log(`FAIL  ${label} — ${r.why}`);
        }
      } catch (e) {
        failures++;
        console.log(`FAIL  ${id} as ${color} — exception: ${e.message}`);
      }
    }
  }

  // Repertoire spot checks
  async function firstMove(botId, color, oppFirstSan) {
    const { Bot, meta } = await loadBot(botId);
    const game = new ChessGame();
    if (oppFirstSan) game.move(oppFirstSan);
    const bot = new Bot(botId, meta);
    await bot.init({ game, color, config: {} });
    const r = await bot.selectMove(game);
    return r && r.san;
  }
  const austinBlack = [];
  for (let i = 0; i < 6; i++) austinBlack.push(await firstMove('austin', 'b', 'e4'));
  const austinOk = austinBlack.every((s) => s === 'c6');
  console.log(`${austinOk ? 'PASS' : 'FAIL'}  Austin (Black vs e4) plays Caro-Kann c6 — ${austinBlack.join(',')}`);
  if (!austinOk) failures++;

  const justiceBlack = [];
  for (let i = 0; i < 6; i++) justiceBlack.push(await firstMove('justice', 'b', 'd4'));
  const justiceOk = justiceBlack.every((s) => s === 'Nf6');
  console.log(`${justiceOk ? 'PASS' : 'FAIL'}  Justice (Black vs d4) plays King's Indian Nf6 — ${justiceBlack.join(',')}`);
  if (!justiceOk) failures++;

  const antoineBlack = [];
  for (let i = 0; i < 6; i++) antoineBlack.push(await firstMove('antoine', 'b', 'e4'));
  const antoineOk = antoineBlack.every((s) => s === 'c5');
  console.log(`${antoineOk ? 'PASS' : 'FAIL'}  Antoine (Black vs e4) plays Sicilian c5 — ${antoineBlack.join(',')}`);
  if (!antoineOk) failures++;

  const lukeWhite = new Set();
  for (let i = 0; i < 12; i++) lukeWhite.add(await firstMove('luke', 'w', null));
  const lukeOk = [...lukeWhite].every((s) => s === 'd4' || s === 'e4') && lukeWhite.size >= 2;
  console.log(`${lukeOk ? 'PASS' : 'FAIL'}  Luke (White) varies d4/e4 repertoire — ${[...lukeWhite].join(',')}`);
  if (!lukeOk) failures++;

  console.log(failures ? `\n${failures} FAILURES` : '\nALL COLOUR/REPERTOIRE CHECKS PASSED');
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error('FAILED:', e.message); process.exit(2); });
