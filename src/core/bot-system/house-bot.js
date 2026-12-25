// House-bot strength/personality model (Luke, Antoine, Justice, Austin, Nova, Pip).
//
// Bots play engine-ranked chess adjusted by personality, with human-like
// errors sampled from an Elo-scaled distribution:
//   - most moves are the engine's choice or a near-equal alternative
//     (sampled within an Elo-based eval window — variety game to game)
//   - mistakes are mostly small inaccuracies (30-120cp), sometimes larger,
//     very rarely catastrophic — and for 1400+ above, NEVER hanging the queen
//   - beginners (Pip/Nova) err more often and occasionally hang pieces,
//     which is realistic at their level
// Personalities: positional (Luke), aggressive (Antoine),
// opening-based (Justice), tactical (Austin).

import { BotBase } from './bot-base.js';
import { stockfishBestMove } from './stockfish-client.js';
import { bookMove } from './openings.js';

const CAPTURE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900 };

function styleBonus(game, m, style, histLen) {
  let b = 0;
  const advRank = parseInt(m.to[1], 10);
  const advancing = m.color === 'w' ? advRank >= 6 : advRank <= 3;
  switch (style) {
    case 'positional': {
      if (m.san.includes('O-O')) b += 40;
      if (m.piece === 'p') b += 10;
      const hang = BotBase.hangingAfter(game, m.san);
      if (hang.hangs) b -= hang.value * 0.8;
      break;
    }
    case 'aggressive': {
      if (m.san.includes('#')) b += 250;
      else if (m.san.includes('+')) b += 170;
      if (m.captured) b += (CAPTURE_VALUES[m.captured] || 0) * 0.35;
      if (advancing) b += 20;
      if (m.piece === 'q') b += 15;
      break;
    }
    case 'opening': {
      if (histLen < 14) {
        if (m.san.includes('O-O')) b += 80;
        if ((m.piece === 'n' || m.piece === 'b') && (m.from[1] === '1' || m.from[1] === '8')) b += 120;
        if (['e4', 'd4', 'e5', 'd5', 'c4', 'c5', 'f4', 'f5'].includes(m.to) && m.piece === 'p') b += 80;
      } else {
        const hang = BotBase.hangingAfter(game, m.san);
        if (hang.hangs) b -= hang.value * 0.8;
      }
      break;
    }
    case 'tactical': {
      if (m.captured) b += (CAPTURE_VALUES[m.captured] || 0) * 0.5;
      if (m.san.includes('+') || m.san.includes('#')) b += 70;
      const hang = BotBase.hangingAfter(game, m.san);
      if (hang.hangs && m.captured && (CAPTURE_VALUES[m.captured] || 0) >= hang.value * 0.7) b += 40;
      break;
    }
    default:
      break; // beginner/nova: no style bonus, mistakes carry the personality
  }
  return b;
}

// Sample a realistic human mistake: choose the move whose engine eval loss
// is closest to a sampled target magnitude (mostly small, rarely huge).
function sampleMistake(ranked, { elo }) {
  const bestScore = ranked[0].score;
  const lossOf = (m) => bestScore - m.score;
  const catastrophicShare = elo >= 1400 ? 0.01 : elo >= 1100 ? 0.02 : 0.04;
  const roll = Math.random();
  let lo, hi;
  if (roll < 0.70) { lo = 30; hi = 120; }
  else if (roll < 0.70 + (0.29 - catastrophicShare)) { lo = 120; hi = 300; }
  else if (roll < 1 - catastrophicShare) { lo = 300; hi = 700; }
  else { lo = 700; hi = 5000; }
  const target = lo + Math.random() * (hi - lo);

  let pool = ranked.filter((m) => {
    const loss = lossOf(m);
    // Above 1400 Elo, a human essentially never hangs the queen in an
    // equal opening — exclude queen-hangs from the mistake pool entirely.
    if (elo >= 1400 && loss >= 700) return false;
    return true;
  });
  if (!pool.length) pool = ranked;
  pool.sort((a, b) => Math.abs(lossOf(a) - target) - Math.abs(lossOf(b) - target));
  const near = pool.slice(0, Math.min(3, pool.length));
  return near[Math.floor(Math.random() * near.length)];
}

export async function playAtElo(game, cfg = {}) {
  const elo = Number(cfg.eloTarget) || 1500;
  const searchDepth = cfg.searchDepth || 2;
  let ranked = BotBase.engineRank(game, { depth: searchDepth });
  if (!ranked.length) return null;

  // Hard guard: 1400+ bots NEVER hang their queen (except mating moves).
  // A 1500-2300 human essentially never does this in an equal opening;
  // engine/style bonuses must not be able to override it.
  if (elo >= 1400) {
    const rankPos = new Map();
    ranked.forEach((m, i) => rankPos.set(m.san, i));
    const guarded = ranked.filter((m) => {
      if (m.san.includes('#')) return true;
      const hang = BotBase.hangingAfter(game, m.san);
      return !(hang.hangs && hang.value >= 900);
    });
    if (guarded.length) ranked = guarded;
  }

  const style = cfg.style || 'positional';

  // Opening repertoire: play book moves while the game follows known lines
  if (cfg.repertoire) {
    try {
      const bk = bookMove(game, cfg.repertoire, game.turn());
      if (bk) {
        const found = ranked.find((m) => m.san === bk.san);
        return {
          san: bk.san,
          metadata: { elo, style, source: 'book', line: bk.lineName, engineScore: found ? found.score : null },
        };
      }
    } catch { /* out of book — engine takes over */ }
  }
  let histLen = 0;
  try { histLen = (game.history() || []).length; } catch {}

  // Opening-based bots (Justice): in the opening phase, only consider
  // developing moves (minor pieces out, central pawns, castling).
  if (style === 'opening' && histLen < 14) {
    const central = new Set(['e4', 'd4', 'e5', 'd5', 'c4', 'c5', 'f4', 'f5', 'e3', 'd3', 'e6', 'd6', 'c3', 'f3', 'c6', 'f6']);
    const knightDev = new Set(['c3', 'f3', 'd2', 'e2', 'c6', 'f6', 'd7', 'e7']);
    const bishopDev = new Set(['c4', 'b5', 'g5', 'd3', 'e3', 'f4', 'g2', 'b2', 'b4', 'c5', 'd6', 'e6', 'f6', 'g7', 'b7']);
    const developing = ranked.filter((m) => {
      if (m.san.includes('O-O')) return true;
      if (m.piece === 'n' && knightDev.has(m.to)) return true;
      if (m.piece === 'b' && bishopDev.has(m.to)) return true;
      if (m.piece === 'p' && central.has(m.to)) return true;
      return false;
    });
    if (developing.length) ranked = developing;
  }

  const adjusted = ranked
    .map((m) => ({ ...m, adjusted: m.score + styleBonus(game, m, style, histLen) }))
    .sort((a, b) => b.adjusted - a.adjusted);

  const bestScore = ranked[0].score;
  const blunderChance = Number(cfg.blunderChance) || 0;

  // Human mistake (sampled magnitude, not uniform-from-worst-half)
  if (blunderChance > 0 && Math.random() * 100 < blunderChance) {
    const chosen = sampleMistake(ranked, { elo });
    return {
      san: chosen.san,
      metadata: { elo, style, source: 'human-mistake', engineScore: chosen.engineScore, evalLossCp: Math.round(bestScore - chosen.score), blundered: true },
    };
  }

  // Strong move: elite bots should take the engine/Stockfish choice almost
  // always. Variety is only allowed among moves that lose almost nothing;
  // the built-in depth-3 search is a fallback, not Luke's primary brain.
  const varietyCp = elo >= 3000 ? 5 : elo >= 2000 ? 15 : elo >= 1700 ? 35 : elo >= 1400 ? 60 : elo >= 1100 ? 100 : 180;
  let chosen = BotBase.pickTop(adjusted.map((m) => ({ ...m, score: m.adjusted })), { withinCp: varietyCp });
  let source = 'search';
  if (!chosen) chosen = adjusted[0];

  // Aggressive personality: take the best check when it's playable
  // (within 200cp of the engine best) — the Stockfish mix-in below must
  // not override the personality.
  if (style === 'aggressive') {
    const checking = adjusted.filter((m) => m.san.includes('+') || m.san.includes('#'));
    if (checking.length && bestScore - checking[0].engineScore <= 200) {
      chosen = BotBase.pickTop(checking.map((m) => ({ ...m, score: m.adjusted })), { withinCp: 60 }) || checking[0];
      return {
        san: chosen.san,
        metadata: { elo, style, source: 'aggressive-check', engineScore: chosen.engineScore, evalLossCp: Math.round(bestScore - chosen.score), capture: !!chosen.captured },
      };
    }
  }

  if (cfg.stockfishDepth > 0) {
    try {
      const timeoutMs = elo >= 3000 ? 12000 : 8000;
      const uci = await stockfishBestMove(game.fen(), {
        depth: cfg.stockfishDepth,
        skillLevel: cfg.skillLevel,
        timeoutMs,
      });
      if (uci && game.uciToSan) {
        const san = game.uciToSan(uci);
        const found = san ? ranked.find((m) => m.san === san) : null;
        const eliteTake = elo >= 3000;
        if (found && (eliteTake || Math.random() < 0.5)) { chosen = found; source = 'stockfish'; }
      }
    } catch { /* fall back to search pick */ }
  }

  // Final guard: style bonuses / Stockfish mix-in must never override the
  // no-queen-hang rule for 1400+ bots (except mating moves).
  if (elo >= 1400 && chosen && !chosen.san.includes('#')) {
    const finalHang = BotBase.hangingAfter(game, chosen.san);
    if (finalHang.hangs && finalHang.value >= 900) {
      const safe = adjusted.find((m) => {
        if (m.san.includes('#')) return true;
        const h = BotBase.hangingAfter(game, m.san);
        return !(h.hangs && h.value >= 900);
      });
      if (safe) chosen = safe;
    }
  }

  return {
    san: chosen.san,
    metadata: { elo, style, source, engineScore: chosen.engineScore, evalLossCp: Math.round(bestScore - (chosen.score ?? bestScore)), capture: !!chosen.captured },
  };
}

export default { playAtElo };
