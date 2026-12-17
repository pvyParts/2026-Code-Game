// Bob: portrait SVG + rate-limited, non-blocking speech bubble.

export const BOB_SVG = `
<svg viewBox="0 0 64 64" aria-hidden="true">
  <circle cx="32" cy="30" r="20" fill="#e9c9a8"/>
  <path d="M13 24c2-11 11-16 20-16s17 5 18 15c-4-5-9-6-15-6-8 0-15 1-23 7z" fill="#6b5a4a"/>
  <ellipse cx="24" cy="30" rx="4.2" ry="3" fill="#fff"/>
  <ellipse cx="40" cy="30" rx="4.2" ry="3" fill="#fff"/>
  <circle cx="24.5" cy="31" r="1.7" fill="#333"/>
  <circle cx="40.5" cy="31" r="1.7" fill="#333"/>
  <path d="M19.5 29.2h9M35.5 29.2h9" stroke="#c9a585" stroke-width="3.4" stroke-linecap="round"/>
  <path d="M19.5 27.2h9M35.5 27.2h9" stroke="#e9c9a8" stroke-width="3" stroke-linecap="round"/>
  <path d="M26 41h12" stroke="#8b5e4a" stroke-width="2" stroke-linecap="round"/>
  <rect x="18" y="47" width="28" height="17" rx="4" fill="#dfe7ea"/>
  <path d="M46 51h3a4 4 0 0 1 0 8h-3" fill="none" stroke="#dfe7ea" stroke-width="3"/>
  <path d="M25 43c-1-3 2-4 1-7M31 43c-1-3 2-4 1-7" stroke="#cfd8db" stroke-width="1.3" fill="none" opacity=".7"/>
  <text x="32" y="59" font-size="6.5" text-anchor="middle" fill="#6c7a7e" font-family="monospace">BOB</text>
</svg>`;

export class Bob {
  constructor(root) {
    this.root = root;
    root.innerHTML = `<div class="bob-face">${BOB_SVG}</div><div class="bob-bubble"><span class="bob-text"></span></div>`;
    this.textEl = root.querySelector('.bob-text');
    this.cooldown = 0;      // seconds until Bob may speak again
    this.showFor = 0;       // seconds the current line stays up
    this.typing = null;     // { text, i, acc }
    this.pending = null;    // newest queued line (older ones are dropped)
    root.classList.add('hidden');
  }

  // priority lines (cards, results) skip the rate limit
  say(text, { priority = false } = {}) {
    if (priority || this.cooldown <= 0) this.start(text);
    else this.pending = text;
  }

  start(text) {
    this.typing = { text, i: 0, acc: 0 };
    this.textEl.textContent = '';
    this.root.classList.remove('hidden');
    this.showFor = 4 + text.length * 0.02;
    this.cooldown = 15;
    this.pending = null;
  }

  clear() {
    this.typing = null;
    this.pending = null;
    this.showFor = 0;
    this.root.classList.add('hidden');
  }

  update(dt) {
    this.cooldown -= dt;
    if (this.typing) {
      const t = this.typing;
      t.acc += dt * 55; // characters per second
      const n = Math.min(t.text.length, Math.floor(t.acc));
      if (n !== t.i) { t.i = n; this.textEl.textContent = t.text.slice(0, n); }
      if (n >= t.text.length) this.typing = null;
    } else if (this.showFor > 0) {
      this.showFor -= dt;
      if (this.showFor <= 0) this.root.classList.add('hidden');
    }
    if (this.pending && this.cooldown <= 0) this.start(this.pending);
  }
}
