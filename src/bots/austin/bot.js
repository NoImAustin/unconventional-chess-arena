import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Austin extends BotBase {
  defaultConfig() { return { eloTarget: 1500, stockfishDepth: 8, skillLevel: 6, searchDepth: 2, blunderChance: 15, style: 'tactical', repertoire: 'austin' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
