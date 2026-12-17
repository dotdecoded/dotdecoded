// One rule for city slugs, shared by datapaths.js (city paths) and carriercodec.js (citySlug of a decoded carrier).
/** "SOUTH  FULTON" -> "south-fulton"; same rule the build uses for citySlug. */
export const slugify = (s) => (s || '').toString().replace(/\s+/g, ' ').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
