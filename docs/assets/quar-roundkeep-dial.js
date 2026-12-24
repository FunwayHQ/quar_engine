/**
 * Roundkeep's two gauges: what they have in common (`Gauge`), and the dial,
 * thirty-six marks in a round that show how far the splat, or its video, has
 * come. The other one, the globe one fills as one walks, is
 * `quar-roundkeep-globe.js`.
 */

const MARKS = 36;
const SVG = 'http://www.w3.org/2000/svg';
export const made = (kind, attributes) => {
  const element = document.createElementNS(SVG, kind);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};

/** A round drawing in `host`, an empty element, with a large word and a small one. */
export class Gauge {
  constructor(host, ...kinds) {
    host.classList.add('dial', ...kinds);
    this.svg = made('svg', { viewBox: '-60 -60 120 120', 'aria-hidden': 'true' });
    this.big = Object.assign(document.createElement('b'), { className: 'dial-big' });
    this.small = Object.assign(document.createElement('span'), { className: 'dial-small' });
    const words = Object.assign(document.createElement('div'), { className: 'dial-words' });
    words.append(this.big, this.small);
    host.append(this.svg, words);
  }

  words(big, small) {
    if (this.big.textContent !== big) this.big.textContent = big;
    if (this.small.textContent !== small) this.small.textContent = small;
  }
}

export class Dial extends Gauge {
  constructor(host) {
    super(host);
    this.marks = Array.from({ length: MARKS }, (_, i) => {
      const mark = made('rect', { x: 45, y: -2.3, width: 11, height: 4.6, rx: 2.3, transform: `rotate(${((i + 0.5) * 360) / MARKS - 90})` });
      this.svg.append(mark);
      return mark;
    });
  }

  /** So far, 0 to 1: from the top on, as a clock goes. */
  share(done) {
    const lit = Math.round(done * MARKS);
    this.marks.forEach((mark, i) => {
      mark.classList.toggle('lit', i < lit);
      mark.classList.toggle('next', i === lit && done < 1);
    });
  }
}
