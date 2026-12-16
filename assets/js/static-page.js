// Pre-rendered article pages (scripts/build-pages.mjs) already carry their header, footer and content.
// This wires up what the shared layout adds on other pages: theme switch, search suggestions, the
// quick lookup button, the consent banner and analytics.
import { layout } from './core.js';

layout(document.body.dataset.nav || 'state');
