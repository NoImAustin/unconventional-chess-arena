// House-bot realism QA: personalities + Elo-scaled mistakes must feel human.
// Run: node scripts/test-house-bots.js
import fs from 'fs';
import path from 'path';
import ChessGame from '../src/core/chess-engine/game.js';
import { BotBase } from '../src/core/bot-system/bot-base.js';
import { rankMoves } from '../src/core/bot-system/engine.js';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  cond ? pass++ : fail++;
}

async function loadBot(id) {
  const meta = JSON.parse(fs.readFileSync(path.join('src', 'bots', id, 'metadata.json'), 'utf8'));
  const mod = await import('../src/bots/' + id + '/bot.js');
  return { Bot: mod.default, meta };
}
function gameFrom(fen) { const g = new ChessGame(); if (fen) g.load(fen); return g; }

// Austin (1500, tactical) as Black vs depth-2 White: must never hang his queen
{
  const { Bot, meta } = await loadBot('austin');
  let queenHangs = 0, games = 0, results = [];
  for (let gi = 0; gi < 4; gi++) {
    const game = gameFrom(null);
    const bot = new Bot('austin', meta);
    await bot.init({ game, color: 'b', config: {} });
    let plies = 0;
    while (!game.isGameOver() && plies++ < 160) {
      if (game.turn() === 'w') {
        const mv = rankMoves(game.fen(), { depth: 2 })[0];
        game.move(mv.san);
      } else {
        const r = await bot.selectMove(game);
        const hang = BotBase.hangingAfter(game, r.san);
        if (hang.hangs && hang.value >= 900 && !r.san.includes('#')) {
          queenHangs++;
          console.log(`  queen hang: ${r.san} in game ${gi} at ply ${plies}, fen=${game.fen()}`);
        }
        game.move(r.san);
      }
    }
    games++;
    results.push(game.isCheckmate() ? (game.turn() === 'w' ? 'loss' : 'win') : 'draw/unfinished');
  }
  check('Austin never hangs his queen in 4 full games', queenHangs === 0, `${queenHangs} queen hangs, results: ${results.join(', ')}`);
}

// Antoine (aggressive): takes checks when available
{
  const { Bot, meta } = await loadBot('antoine');
  const g = gameFrom('5k2/8/8/8/8/8/8/3QK3 w - - 0 1');
  const bot = new Bot('antoine', meta);
  await bot.init({ game: g, color: 'w', config: {} });
  let checks = 0;
  for (let i = 0; i < 10; i++) { const r = await bot.selectMove(g); if (r.san.includes('+') || r.san.includes('#')) checks++; }
  check('Antoine (aggressive) gives check when available', checks >= 7, `${checks}/10`);
}

// Justice (opening-based): develops in the opening from startpos
{
  const { Bot, meta } = await loadBot('justice');
  const g = gameFrom(null);
  const bot = new Bot('justice', meta);
  await bot.init({ game: g, color: 'w', config: {} });
  const bookish = new Set(['e4', 'd4', 'c4', 'f4', 'e3', 'd3', 'f3', 'c3', 'Nf3', 'Nc3']);
  let ok = 0;
  for (let i = 0; i < 10; i++) { const r = await bot.selectMove(g); if (bookish.has(r.san)) ok++; }
  check('Justice (opening-based) plays bookish first moves', ok === 10, `${ok}/10`);
}

// Luke (????/positional): always within 30cp of engine best
{
  const { Bot, meta } = await loadBot('luke');
  const g = gameFrom(null);
  const bot = new Bot('luke', meta);
  await bot.init({ game: g, color: 'w', config: {} });
  const ranked = rankMoves(g.fen(), { depth: 3 });
  const bestScore = ranked[0].score;
  let worstLoss = 0;
  for (let i = 0; i < 6; i++) {
    const r = await bot.selectMove(g);
    const found = ranked.find((m) => m.san === r.san);
    const loss = found ? bestScore - found.score : 9999;
    worstLoss = Math.max(worstLoss, loss);
  }
  check('Luke always plays near-best moves (<=30cp loss)', worstLoss <= 30, `worst loss ${Math.round(worstLoss)}cp`);
}

// Austin (tactical): takes a free queen
{
  const { Bot, meta } = await loadBot('austin');
  const g = gameFrom('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
  const bot = new Bot('austin', meta);
  await bot.init({ game: g, color: 'w', config: {} });
  let grabs = 0;
  for (let i = 0; i < 10; i++) { const r = await bot.selectMove(g); if (r.metadata.capture) grabs++; }
  check('Austin (tactical) captures free queen usually', grabs >= 8, `${grabs}/10`);
}

// Pip (800): legal moves, makes beginner mistakes sometimes but not always
{
  const { Bot, meta } = await loadBot('pip');
  const g = gameFrom(null); g.move('e4');
  const bot = new Bot('pip', meta);
  await bot.init({ game: g, color: 'b', config: {} });
  const seen = new Set();
  let legal = 0;
  for (let i = 0; i < 20; i++) {
    const r = await bot.selectMove(g);
    if (g.moves().includes(r.san)) legal++;
    seen.add(r.san);
  }
  check('Pip plays legal, varied beginner moves', legal === 20 && seen.size >= 3, `${legal}/20 legal, ${seen.size} distinct`);
}

console.log(`\n${pass}/${pass + fail} house-bot checks passed`);
process.exit(fail ? 1 : 0);
