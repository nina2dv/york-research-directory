/* York Research Directory — the compact search box in the header. */

import { $ } from './util.js';
import { input2 } from './results.js';

// Compact header search appears once the hero search scrolls out of view. It also stays while
// in use: a search that shrinks the page can scroll the hero back into view mid-typing.
export function watchHeaderSearch() {
  const hsearch = $('#hsearch');
  let heroSearchOut = false;
  function syncHeaderSearch() {
    const show = heroSearchOut || hsearch.contains(document.activeElement);
    document.body.classList.toggle('show-hsearch', show);
    input2.tabIndex = show ? 0 : -1;
    hsearch.inert = !show; // invisible while hidden, so keep it away from screen readers too
  }
  // The observer only fires when the form crosses the header line, so decide "scrolled out" from
  // that one callback: the form is above the visible area (its top is above the root's top edge).
  // Comparing to 0 failed when the form's bottom crossed the line while its top was still below 0.
  const headerH = () => $('.site-header').offsetHeight || 60;
  let heroIO;
  const watchHeroSearch = () => {
    if (heroIO) heroIO.disconnect();
    heroIO = new IntersectionObserver(([en]) => {
      const top = en.rootBounds ? en.rootBounds.top : headerH();
      heroSearchOut = !en.isIntersecting && en.boundingClientRect.top < top;
      syncHeaderSearch();
    }, { rootMargin: `-${headerH()}px 0px 0px 0px` });
    heroIO.observe($('#searchForm'));
  };
  watchHeroSearch();
  // Header height changes at the mobile breakpoint; re-arm so the line stays under the header.
  matchMedia('(max-width: 640px)').addEventListener('change', watchHeroSearch);
  hsearch.addEventListener('focusout', () => setTimeout(syncHeaderSearch));
}
