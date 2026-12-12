import { describe, expect, it } from 'vitest';
import { factText } from './template';

const base = {
	template: null,
	body: null,
	valueNumber: null,
	valueText: null,
	aboutName: null,
	relationshipName: null,
	previousNumber: null,
	quantity: null
};

describe('factText', () => {
	it('uses typed text over the template', () => {
		expect(factText({ ...base, template: 'Status change: {value}', body: 'Typed.' })).toBe(
			'Typed.'
		);
	});

	it('treats blank typed text as empty', () => {
		expect(
			factText({ ...base, template: 'Status change: {value}', body: '  ', valueText: '[A]' })
		).toBe('Status change: [A]');
	});

	it('returns nothing with no text and no template', () => {
		expect(factText(base)).toBeNull();
	});

	it('compares with the previous value', () => {
		const stat = { ...base, template: 'Stat: {about} {change} {value}', aboutName: '[Stat A]' };
		expect(factText({ ...stat, valueNumber: 10, previousNumber: 8 })).toBe(
			'Stat: [Stat A] raises to 10'
		);
		expect(factText({ ...stat, valueNumber: 6, previousNumber: 8 })).toBe(
			'Stat: [Stat A] lowers to 6'
		);
		expect(factText({ ...stat, valueNumber: 8, previousNumber: 8 })).toBe(
			'Stat: [Stat A] stays at 8'
		);
		expect(factText({ ...stat, valueNumber: 8 })).toBe('Stat: [Stat A] is 8');
	});

	it('collapses the gap an empty placeholder leaves', () => {
		expect(
			factText({
				...base,
				template: 'Relationship starts: {relationship} {about}',
				aboutName: '[B]'
			})
		).toBe('Relationship starts: [B]');
	});

	it('shows a quantity only when there is more than one', () => {
		const gained = {
			...base,
			template: 'Item gained: {about} {quantity}',
			aboutName: '[Loot box A]'
		};
		expect(factText({ ...gained, quantity: 5 })).toBe('Item gained: [Loot box A] ×5');
		expect(factText({ ...gained, quantity: 1 })).toBe('Item gained: [Loot box A]');
		expect(factText(gained)).toBe('Item gained: [Loot box A]');
	});

	it('does not expand placeholders inside a typed value', () => {
		expect(
			factText({ ...base, template: '{about}: {value}', aboutName: '[B]', valueText: '{about}' })
		).toBe('[B]: {about}');
	});
});
