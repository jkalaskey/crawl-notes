import { describe, expect, it } from 'vitest';
import { isPublicPath } from './auth';

describe('isPublicPath', () => {
	it('lets the login page through', () => {
		expect(isPublicPath('/login')).toBe(true);
	});

	it('requires sign-in everywhere else', () => {
		expect(isPublicPath('/')).toBe(false);
		expect(isPublicPath('/logout')).toBe(false);
		expect(isPublicPath('/login/extra')).toBe(false);
	});
});
