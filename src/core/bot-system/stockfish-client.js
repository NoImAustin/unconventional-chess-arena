// Stockfish client (stockfish.js 10, worker-style API: postMessage + onmessage).
// One shared engine instance, requests serialised through a queue.
// Usage:
//   const uci = await stockfishBestMove(fen, { depth: 10, skillLevel: 12 });
// Returns a UCI string ("e2e4") or null if unavailable / timed out.

let _engine = null;
let _loadPromise = null;
let _pending = null; // resolve fn for the in-flight search
let _queue = Promise.resolve();

async function _loadFactory() {
  if (!_loadPromise) {
    _loadPromise = (async () => {
      try {
        const mod = await import('stockfish');
        return mod.default || mod;
      } catch {
        return null;
      }
    })();
  }
  return _loadPromise;
}

async function _ensureEngine() {
  if (_engine) return _engine;
  const Stockfish = await _loadFactory();
  if (!Stockfish) return null;
  const engine = typeof Stockfish === 'function' ? Stockfish() : Stockfish;
  engine.onmessage = (event) => {
    const msg = typeof event === 'string' ? event : event && event.data;
    if (typeof msg !== 'string') return;
    if (msg.startsWith('bestmove') && _pending) {
      const parts = msg.split(' ');
      const uci = parts[1];
      const resolve = _pending;
      _pending = null;
      resolve(uci && uci !== '(none)' ? uci : null);
    }
  };
  _engine = engine;
  return _engine;
}

export async function stockfishBestMove(fen, options = {}) {
  const run = async () => {
    const engine = await _ensureEngine();
    if (!engine) return null;
    const depth = options.depth || 10;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (_pending === finish) _pending = null;
        resolve(val);
      };
      const timer = setTimeout(() => {
        try { engine.postMessage('stop'); } catch {}
        finish(null);
      }, options.timeoutMs || 8000);
      _pending = finish;
      try {
        engine.postMessage('uci');
        if (options.skillLevel !== undefined) {
          engine.postMessage(`setoption name Skill Level value ${Math.max(0, Math.min(20, options.skillLevel))}`);
        }
        engine.postMessage('setoption name Hash 16');
        engine.postMessage(`position fen ${fen}`);
        engine.postMessage(`go depth ${depth}`);
      } catch {
        finish(null);
      }
    });
  };
  // Serialise: one search at a time on the shared engine
  const result = _queue.then(run, run);
  _queue = result.then(() => {}, () => {});
  return result;
}

export async function stockfishAvailable() {
  const SF = await _loadFactory();
  return !!SF;
}

export default { stockfishBestMove, stockfishAvailable };
