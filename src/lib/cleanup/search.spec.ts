import { describe, expect, it } from 'vitest';
import { closeNames, highlight, matches, searchWords } from './search';

describe('matches', () => {
	it('needs every word, in any order, ignoring case and extra spaces', () => {
		const text = 'Test Character  gains [Item A]';
		expect(matches(searchWords(' item  TEST '), text)).toBe(true);
		expect(matches(searchWords('test missing'), text)).toBe(false);
	});
});

describe('closeNames', () => {
	it('finds a misspelled name', () => {
		const items = [{ name: 'Test Character' }, { name: '[Item A]' }];
		expect(closeNames('Test Charcter', items)).toEqual([{ name: 'Test Character' }]);
	});
});

describe('highlight', () => {
	it('marks the matching pieces and keeps the original text', () => {
		const pieces = highlight('Test Character tests', ['test']);
		expect(pieces.map((p) => p.text).join('')).toBe('Test Character tests');
		expect(pieces.filter((p) => p.hit).map((p) => p.text)).toEqual(['Test', 'test']);
	});

	it('treats symbols as plain text', () => {
		expect(highlight('[Item A] (new)?', ['[item', '(new)?']).filter((p) => p.hit)).toHaveLength(2);
	});
});
