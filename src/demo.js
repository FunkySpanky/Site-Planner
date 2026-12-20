// The synthetic demo site: an invented logistics yard on rolling hills in rural Tuscany.
// Not a real security site; positions were chosen only to show terrain effects.

import { replaceSite } from './state.js';
import { normalizeSite } from './io/siteFile.js';

export async function loadDemoSite() {
  const res = await fetch(new URL('../data/demo-site.json', import.meta.url));
  const site = normalizeSite(await res.json());
  replaceSite(site);
  return site;
}
