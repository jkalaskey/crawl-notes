// Pages anyone can open without signing in. Everything else needs a sign-in.
const PUBLIC_PATHS = ['/login'];

export function isPublicPath(pathname: string): boolean {
	return PUBLIC_PATHS.includes(pathname);
}
