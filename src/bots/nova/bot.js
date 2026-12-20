import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Nova extends BotBase {
  defaultConfig() { return { eloTarget: 1200, stockfishDepth: 6, skillLevel: 3, searchDepth: 1, blunderChance: 28, style: 'aggressive' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
