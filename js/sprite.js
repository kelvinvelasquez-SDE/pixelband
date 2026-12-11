import { ART, FRAME_W, FRAME_H } from './config.js';

// Avatar pixel art animado con background-position (escala entera, nearest)
export class Sprite {
  constructor(el, avatar, scale = 2) {
    this.el = el; this.scale = scale; this.hitT = -1; this.set(avatar);
    el.classList.add('sprite');
  }
  set(avatar) {
    if (avatar === this.avatar) return;
    this.avatar = avatar;
    this.el.style.backgroundImage = `url(${ART}toca_${avatar}.png)`;
    this.resize(this.scale);
  }
  resize(s) {
    this.scale = s;
    Object.assign(this.el.style, {
      width: FRAME_W * s + 'px', height: FRAME_H * s + 'px',
      backgroundSize: `${FRAME_W * 12 * s}px ${FRAME_H * s}px`,
    });
  }
  hit(now) { this.hitT = now; }
  tick(now) {
    let f;
    const dt = now - this.hitT;
    if (this.hitT >= 0 && dt < 320) f = 4 + Math.min(7, Math.floor(dt / 40));
    else f = Math.floor(now / 170) % 4;
    if (f !== this.f) { this.f = f; this.el.style.backgroundPosition = `${-f * FRAME_W * this.scale}px 0`; }
  }
}
