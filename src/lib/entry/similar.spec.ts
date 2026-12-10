import { describe, expect, it } from 'vitest';
import { nearMatches, normalizeName } from './similar';

describe('normalizeName', () => {
	it('ignores case and extra spaces', () => {
		expect(normalizeName('  Test   Tag ')).toBe('test tag');
	});
});

describe('nearMatches', () => {
	const tags = [{ name: 'Test Tag' }, { name: 'Other' }];

	it('finds a near spelling', () => {
		expect(nearMatches('test tags', tags)).toEqual([{ name: 'Test Tag' }]);
	});

	it('skips an exact match, which is the same name, not a near one', () => {
		expect(nearMatches('TEST  tag', tags)).toEqual([]);
	});

	it('skips unrelated names', () => {
		expect(nearMatches('zzz', tags)).toEqual([]);
	});
});
