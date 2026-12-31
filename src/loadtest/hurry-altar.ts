import { Altar } from '../server/altar.ts';

/** Lets the altar begin with a later wave than the first, or with the champion as number 5, because all of them take longer than a test. The altar rests only so long. With less health, if given, he calls no knights. */
export function hurryAltar(wave: number, restMs: number, health = Infinity): void {
  const { tick } = Altar.prototype;
  Altar.prototype.tick = function (now) {
    if (this.wave === 1) this['begin'](wave, now);
    if (this.wave === 0 || (this.wave === 5 && !this['champion'])) this['since'] = Math.min(this['since'], now + restMs);
    const result = tick.call(this, now);
    const champion = this['champion'];
    if (result === 'risen' && champion && health < champion.health) [champion.health, this['called']] = [health, 2];
    return result;
  };
}
