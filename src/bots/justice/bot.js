import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Justice extends BotBase {
  defaultConfig() { return { eloTarget: 1800, stockfishDepth: 10, skillLevel: 9, searchDepth: 2, blunderChance: 8, style: 'opening', repertoire: 'justice' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
