import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Pip extends BotBase {
  defaultConfig() { return { eloTarget: 800, stockfishDepth: 0, skillLevel: 1, searchDepth: 1, blunderChance: 45, style: 'beginner' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
