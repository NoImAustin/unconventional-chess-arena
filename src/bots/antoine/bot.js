import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Antoine extends BotBase {
  defaultConfig() { return { eloTarget: 2300, stockfishDepth: 12, skillLevel: 13, searchDepth: 3, blunderChance: 2, style: 'aggressive', repertoire: 'antoine' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
