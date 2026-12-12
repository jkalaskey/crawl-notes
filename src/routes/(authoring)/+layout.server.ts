// Tells the authoring screens who is signed in. What's kept on the device is
// filed under this account. (hooks.server.ts has already sent anyone who isn't
// signed in to /login, so there's always a user here.)
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({ userId: locals.user!.id });
