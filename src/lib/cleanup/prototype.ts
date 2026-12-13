// PROTOTYPE: true on the /prototype copy of the screens, which runs on
// placeholder data. It's what keeps unapproved buttons off the real screens.
// Goes away once they're approved.

import { page } from '$app/state';

export const inPrototype = () => page.url.pathname.startsWith('/prototype');

/** The current path, the same on the prototype as on the real screens. */
export const screenPath = () => page.url.pathname.replace(/^\/prototype/, '');
