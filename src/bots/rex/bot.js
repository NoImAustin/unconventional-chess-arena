import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Rex extends BotBase {
  defaultConfig() { return { eloTarget: 2400, stockfishDepth: 14, skillLevel: 16, searchDepth: 3, blunderChance: 2, style: 'tactical', repertoire: 'rex' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
