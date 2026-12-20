import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Luke extends BotBase {
  defaultConfig() { return { eloTarget: 3200, stockfishDepth: 18, skillLevel: 20, searchDepth: 3, blunderChance: 0, style: 'positional', repertoire: 'luke' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
