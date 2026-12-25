import { BotBase } from '../../core/bot-system/bot-base.js';
import { playAtElo } from '../../core/bot-system/house-bot.js';

export default class Vera extends BotBase {
  defaultConfig() { return { eloTarget: 1600, stockfishDepth: 10, skillLevel: 8, searchDepth: 2, blunderChance: 12, style: 'positional', repertoire: 'vera' }; }
  async selectMove(game) { return playAtElo(game, this._config); }
}
