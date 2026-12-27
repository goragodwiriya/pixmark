// The ready-made designs offered for a new page. See gallery.js for the
// pieces; sizes are those of PRESETS in design.js. Only the bundled fonts are
// used, so a design looks the same everywhere and without a connection.
//
// {id, unit, w, h, page: colour | [from, to, angle], draw({say, year})}
// say(th, en) picks the language. The id is <type>-<number>; there are a few
// of every type, and the name of a type is the translation gallery.<type>.

import { CARDS } from './gallery-cards.js';
import { PRINTS } from './gallery-print.js';
import { POSTS } from './gallery-posts.js';

/** What is offered, in this order: kind → types. */
export const KINDS = {
  card: ['birthday', 'thanks', 'newyear', 'wedding', 'funeral', 'ordination'],
  print: ['namecard', 'sale', 'course', 'notice', 'closed', 'certificate', 'menu', 'event'],
  post: ['promo', 'quote', 'hiring', 'story', 'talk'],
};

export const DESIGNS = [...CARDS, ...PRINTS, ...POSTS];

export const typeOf = (design) => design.id.replace(/-\d+$/, '');
