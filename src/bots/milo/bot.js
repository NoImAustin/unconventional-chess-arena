import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Milo extends BotBase {
  defaultConfig() { return { eloTarget: 1000, stockfishDepth: 5, skillLevel: 2, searchDepth: 1, blunderChance: 38, style: 'beginner' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
