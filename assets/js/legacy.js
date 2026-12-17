// The first site's old query pages (city.html, state.html, ranking.html, new.html, carrier.html): forward to the real page.
import { legacyForward } from './paths.js';

legacyForward(location.pathname.replace(/^.*\//, ''), location.search);
