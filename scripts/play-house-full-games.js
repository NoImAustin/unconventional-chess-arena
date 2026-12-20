// Full games vs every house bot, both colours, multiple games.
// The "engine player" plays the depth-3 best move every turn.
// Every bot move is judged BEFORE it's played: an independent depth-3
// ranking gives expectable loss (cp) for the chosen move, plus queen-hang
// detection, legality, and the bot's own move source (book/engine/...).
// Usage: node scripts/play-house-full-games.js [botIds csv] [gamesPerColor] [playerDepth]
import fs from 'fs';
import path from 'path';
import ChessGame from '../src/core/chess-engine/game.js';
import { BotBase } from '../src/core/bot-system/bot-base.js';

const argvBots = (process.argv[2] || 'luke,antoine,justice,austin,nova,pip').split(',').map((s) => s.trim()).filter(Boolean);
const GAMES_PER_COLOR = Number(process.argv[3] || 3);
const PLAYER_DEPTH = Number(process.argv[4] || 3);
const JUDGE_DEPTH = 3;
const MAX_PLIES = 400;

async function loadBot(id) {
  const meta = JSON.parse(fs.readFileSync(path.join('src', 'bots', id, 'metadata.json'), 'utf8'));
  const mod = await import('../src/bots/' + id + '/bot.js');
  return { Bot: mod.default, meta };
}

function bucket(loss) {
  if (loss < 50) return 'good<50';
  if (loss < 100) return 'inacc50-100';
  if (loss < 300) return 'mistake100-300';
  return 'blunder>300';
}

async function playGame(botId, botColor, gameNo) {
  const { Bot, meta } = await loadBot(botId);
  const game = new ChessGame();
  const bot = new Bot(botId, meta);
  await bot.init({ game, color: botColor, config: {} });
  const playerColor = botColor === 'w' ? 'b' : 'w';
  const botMoves = [];
  let illegal = 0;

  for (let ply = 0; ply < MAX_PLIES && !game.isGameOver(); ply++) {
    if (game.turn() === botColor) {
      const fenBefore = game.fen();
      const judged = BotBase.engineRank(game, { depth: JUDGE_DEPTH });
      const best = judged[0];
      const res = await bot.selectMove(game);
      if (!res || !res.san) { illegal++; botMoves.push({ ply, san: null, why: 'null move' }); break; }
      if (!game.moves().includes(res.san)) {
        illegal++;
        botMoves.push({ ply, san: res.san, why: 'ILLEGAL', fenBefore });
        break;
      }
      const entry = judged.find((m) => m.san === res.san);
      const loss = entry ? best.score - entry.score : null;
      const hang = BotBase.hangingAfter(game, res.san);
      botMoves.push({
        ply,
        moveNo: Math.floor(ply / 2) + 1,
        san: res.san,
        lossCp: loss === null ? null : Math.round(loss),
        bucket: loss === null ? 'unjudged' : bucket(loss),
        source: res.metadata && res.metadata.source ? res.metadata.source : 'unknown',
        line: res.metadata && res.metadata.line ? res.metadata.line : null,
        capture: entry ? !!entry.captured : (res.san || '').includes('x'),
        check: res.san.includes('+') || res.san.includes('#'),
        hangValue: hang && hang.hangs ? hang.value : 0,
        fenBefore,
      });
      game.move(res.san);
    } else {
      const ranked = BotBase.engineRank(game, { depth: PLAYER_DEPTH });
      if (!ranked.length) break;
      game.move(ranked[0].san);
    }
  }
  const result = game.isGameOver()
    ? `${game.turn() === 'w' ? '0-1' : '1-0'} (${game.result ? game.result() : 'over'})`
    : `unfinished@${MAX_PLIES}ply`;
  return { botId, botColor, gameNo, result, plies: game.history().length, pgn: game.pgn(), botMoves, illegal };
}

function summarize(botId, games) {
  const moves = games.flatMap((g) => g.botMoves);
  const judged = moves.filter((m) => m.lossCp !== null && m.lossCp < 90000);
  const counts = { 'good<50': 0, 'inacc50-100': 0, 'mistake100-300': 0, 'blunder>300': 0 };
  for (const m of judged) counts[m.bucket]++;
  const blunders = judged.filter((m) => m.bucket === 'blunder>300');
  const catastrophic = judged.filter((m) => m.lossCp >= 600);
  const queenHangs = moves.filter((m) => m.hangValue >= 900);
  const sources = {};
  for (const m of moves) sources[m.source] = (sources[m.source] || 0) + 1;
  const avgLoss = judged.length ? Math.round(judged.reduce((a, m) => a + m.lossCp, 0) / judged.length) : null;
  const worst = [...judged].sort((a, b) => b.lossCp - a.lossCp).slice(0, 6)
    .map((m) => `  ply${m.ply} ${m.san} loss=${m.lossCp}cp src=${m.source} hang=${m.hangValue} fen=${m.fenBefore}`);
  const checks = moves.filter((m) => m.check).length;
  const captures = moves.filter((m) => m.capture).length;
  console.log(`\n=== ${botId.toUpperCase()} — ${games.length} games, ${moves.length} bot moves judged=${judged.length} avgLoss=${avgLoss}cp ===`);
  console.log(`  good<50: ${counts['good<50']} | inacc50-100: ${counts['inacc50-100']} | mistake100-300: ${counts['mistake100-300']} | blunder>300: ${counts['blunder>300']} (${judged.length ? ((counts['blunder>300'] / judged.length) * 100).toFixed(1) : 0}%) | >=600cp: ${catastrophic.length}`);
  console.log(`  queen hangs: ${queenHangs.length} | illegal/null: ${games.reduce((a, g) => a + g.illegal, 0)} | checks: ${checks} | captures: ${captures}`);
  console.log(`  sources: ${JSON.stringify(sources)}`);
  if (worst.length) console.log('  worst moves:\n' + worst.join('\n'));
  return { botId, games: games.length, moves: moves.length, counts, blunderRate: judged.length ? counts['blunder>300'] / judged.length : 0, catastrophic: catastrophic.length, queenHangs: queenHangs.length, avgLoss, sources, checks, captures, results: games.map((g) => g.result) };
}

async function main() {
  const all = [];
  const perBot = {};
  for (const botId of argvBots) {
    perBot[botId] = [];
    for (const botColor of ['w', 'b']) {
      for (let n = 1; n <= GAMES_PER_COLOR; n++) {
        const t0 = Date.now();
        const g = await playGame(botId, botColor, n);
        perBot[botId].push(g);
        all.push(g);
        const bm = g.botMoves;
        const bl = bm.filter((m) => m.bucket === 'blunder>300').length;
        console.log(`[${botId} as ${botColor === 'w' ? 'White' : 'Black'} #${n}] ${g.result} in ${g.plies} plies, ${bm.length} bot moves, ${bl} blunders(>300), ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      }
    }
  }
  console.log('\n\n########## AGGREGATES ##########');
  const summary = argvBots.map((id) => summarize(id, perBot[id]));
  const outFile = path.join('data', `house-full-games-${argvBots.join('-')}.json`);
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), playerDepth: PLAYER_DEPTH, judgeDepth: JUDGE_DEPTH, summary, games: all }, null, 2));
  console.log(`\nFull detail written to ${outFile}`);
}
main().catch((e) => { console.error('FAILED:', e.stack || e.message); process.exit(2); });
