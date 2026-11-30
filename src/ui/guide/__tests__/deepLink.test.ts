// The guide opens at the topic and heading an information card links to (aboutCard.ts):
// "topic#anchor" is split, and the page opened carries the heading to scroll to and light up.

import { describe, expect, it } from 'vitest';
import { GUIDE_LINKS } from '../../../play/about';
import { splitTarget } from '../inline';
import { CLOSED, currentPage, reduce } from '../state';

describe('opening the guide at a heading', () => {
  it('every card link opens its topic, at its heading', () => {
    for (const l of Object.values(GUIDE_LINKS)) {
      const target = l.anchor ? `${l.topic}#${l.anchor}` : l.topic;
      const { topic, anchor } = splitTarget(target);
      expect({ topic, anchor }).toEqual({ topic: l.topic, anchor: l.anchor });
      const page = currentPage(reduce(CLOSED, { type: 'open', topic, anchor }));
      expect(page).toMatchObject({ topic: l.topic, anchor: l.anchor });
    }
  });

  it('a second link while the guide is open goes there too', () => {
    const open = reduce(CLOSED, { type: 'open', topic: 'belts', anchor: null });
    expect(currentPage(reduce(open, { type: 'open', topic: 'mines', anchor: 'points' }))).toMatchObject({ topic: 'mines', anchor: 'points' });
  });
});
