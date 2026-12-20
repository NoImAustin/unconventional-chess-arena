// 
// Variant System — base class for special chess variants.
// 
// Standard chess is just one variant ("standard"). Each variant:
// - Lives in src/variants/<variant-id>/
// - Exposes metadata.json, engine.js (the game engine), config.json
// - Is auto-discovered the same way bots are
// 
// Variant engine interface:
// new Engine([fen])
// moves() -> string[]
// move(san) -> Move | null
// undo()
// fen() / pgn()
// isGameOver() / gameOverReason()
// isCheck() / isCheckmate() / isStalemate()
// turn() / inCheck()
// getPiece(square) / board()
// legalTargetSquares(square) -> string[]  (for UI highlighting)
// variant-specific state getters
// 

export class VariantError extends Error {
  constructor(message, code = 'VARIANT_ERROR') {
    super(message);
    this.name = 'VariantError';
    this.code = code;
  }
}

export class VariantBase {
  constructor(id, metadata = {}) {
    this.id = id;
    this._metadata = metadata;
    this._engine = null;
  }

  defaultConfig() { return {}; }
  configure(update) { this._config = { ...this._config, ...update }; return this._config; }
  getConfig() { return { ...this._config }; }
  getMetadata() { return { ...this._metadata }; }
  getUIInfo() {
    const m = this.getMetadata();
    return {
      id: this.id,
      name: m.name || this.id,
      description: m.description || '',
      difficulty: m.difficulty || 'n/a',
      category: m.category || 'variant',
      icon: m.icon || 'variant',
      rulesSummary: m.rulesSummary || '',
      tags: m.tags || [],
    };
  }

  createEngine(fen) {
    throw new VariantError(`${this.id}: createEngine() not implemented`);
  }

  setEngine(engine) { this._engine = engine; }
  getEngine() { return this._engine; }

  // Delegate to engine when present
  moves() { return this._engine ? this._engine.moves() : []; }
  move(san) { return this._engine ? this._engine.move(san) : null; }
  undo() { return this._engine ? this._engine.undo() : null; }
  fen() { return this._engine ? this._engine.fen() : null; }
  pgn() { return this._engine ? this._engine.pgn() : ''; }
  isGameOver() { return this._engine ? this._engine.isGameOver() : false; }
  gameOverReason() { return this._engine ? this._engine.gameOverReason() : null; }
  turn() { return this._engine ? this._engine.turn() : 'w'; }
  inCheck() { return this._engine ? this._engine.inCheck() : false; }
  getPiece(square) { return this._engine ? this._engine.getPiece(square) : null; }
  board() { return this._engine ? this._engine.board() : []; }
  legalTargetSquares(square) { return this._engine ? this._engine.legalTargetSquares(square) : []; }

  dispose() { this._engine = null; }
}

export default VariantBase;
