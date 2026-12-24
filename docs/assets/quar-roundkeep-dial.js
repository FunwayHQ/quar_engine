/**
 * Roundkeep's dial: thirty-six marks in a round, the ring on the floor seen from
 * above. While one walks, a mark is lit for every side the thing was seen from,
 * and the dial turns with one: whoever holds the phone stands at its foot, so an
 * unlit mark on the right is a side to be found on the right. While the splat
 * grows, the marks are how far it has come.
 */

const MARKS = 36;
const SVG = 'http://www.w3.org/2000/svg';
const made = (kind, attributes) => {
  const element = document.createElementNS(SVG, kind);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};

export class Dial {
  /** In `host`, an empty element; `big` and `small` are the words in its middle. */
  constructor(host) {
    host.classList.add('dial');
    const svg = made('svg', { viewBox: '-60 -60 120 120', 'aria-hidden': 'true' });
    this.round = made('g', {});
    this.marks = Array.from({ length: MARKS }, (_, i) => {
      // From the foot, on to the right: as the sides are counted round the ring.
      const angle = 90 - ((i + 0.5) * 360) / MARKS;
      const mark = made('rect', { x: 45, y: -2.3, width: 11, height: 4.6, rx: 2.3, transform: `rotate(${angle})` });
      this.round.append(mark);
      return mark;
    });
    this.here = made('path', { d: 'M0 41l-5 -8h10z', class: 'dial-here' });
    svg.append(this.round, this.here);
    this.big = Object.assign(document.createElement('b'), { className: 'dial-big' });
    this.small = Object.assign(document.createElement('span'), { className: 'dial-small' });
    const words = Object.assign(document.createElement('div'), { className: 'dial-words' });
    words.append(this.big, this.small);
    host.append(svg, words);
  }

  words(big, small) {
    if (this.big.textContent !== big) this.big.textContent = big;
    if (this.small.textContent !== small) this.small.textContent = small;
  }

  /** The sides that were seen. */
  sides(lit) {
    this.marks.forEach((mark, i) => mark.classList.toggle('lit', Boolean(lit[i])));
  }

  /** One stands at `angle`, in radians round the ring; null where there is no standing anywhere. */
  turn(angle) {
    this.here.style.display = angle === null ? 'none' : '';
    this.round.setAttribute('transform', angle === null ? '' : `rotate(${((angle * 180) / Math.PI).toFixed(1)})`);
  }

  /** So far, 0 to 1: from the top on, as a clock goes. */
  share(done) {
    this.turn(null);
    const lit = Math.round(done * MARKS);
    this.marks.forEach((mark, i) => {
      const place = (MARKS / 2 - 1 - i + MARKS) % MARKS;
      mark.classList.toggle('lit', place < lit);
      mark.classList.toggle('next', place === lit && done < 1);
    });
  }
}
