/**
 * Demo and default pictures used to load from images.unsplash.com, which is
 * unreachable from Iran without a VPN. They now ship with the app under
 * public/images/stock/ and are served by our own server.
 *
 * Photos that Unsplash has since deleted (404) are mapped to a local picture
 * of the same kind.
 */
export const STOCK_IMAGE_DIR = '/images/stock';

const DELETED_PHOTOS: Record<string, string> = {
  'photo-1501719183311-dfb37f9991d8': 'photo-1560066984-138dadb4c035', // salon cover -> salon interior
  'photo-1594744803329-e58b31de215f': 'photo-1580489944761-15a19d654956', // artist avatar -> portrait
  'photo-1604654894610-df490651e56c': 'photo-1604654894611-6973b376cbde', // nail work -> nails
  'photo-1605497746444-1ae0245a1980': 'photo-1562322140-8baeececf3df', // hair treatment -> hair styling
  'photo-1621574539437-4b7cb63120b8': 'photo-1595476108010-b4d1f102b1b1', // gallery -> salon wash basin
  'photo-1632345031435-8797b2d58045': 'photo-1604654894611-6973b376cbde', // nail design -> nails
};

const UNSPLASH_URL = /https?:\/\/images\.unsplash\.com\/(photo-[0-9a-f]+-[0-9a-f]+)(?:\?[^\s"'`)\\,]*)?/g;

/** Rewrites every images.unsplash.com photo URL inside `text` to its local copy. */
export function localizeStockImages(text: string): string {
  return text.replace(UNSPLASH_URL, (_m, id: string) => `${STOCK_IMAGE_DIR}/${DELETED_PHOTOS[id] ?? id}.jpg`);
}
