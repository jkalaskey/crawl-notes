import { describe, expect, it } from 'vitest';
import { allRows, toEntity, useOrder } from './remote';

describe('reading long lists', () => {
	it('keeps asking until a page comes back short', async () => {
		const all = Array.from({ length: 2300 }, (_, i) => i);
		const rows = await allRows(async (from, to) => ({
			data: all.slice(from, to + 1),
			error: null
		}));
		expect(rows).toEqual(all);
	});

	it('fails rather than returning half a list', async () => {
		await expect(
			allRows(async (from) =>
				from === 0
					? { data: Array.from({ length: 1000 }, () => 0), error: null }
					: { data: null, error: { message: 'No signal' } }
			)
		).rejects.toThrow('No signal');
	});
});

describe('subjects', () => {
	const position = new Map([
		['c1', 1001],
		['c2', 1002],
		['c3', 2001]
	]);
	const name = (text: string, chapter: string, display = false) => ({
		name: text,
		is_display_name: display,
		revealed_at_chapter_id: chapter
	});
	const type = (id: string, chapter: string) => ({
		entity_type_id: id,
		entity_subtype_id: null,
		revealed_at_chapter_id: chapter
	});

	it('uses the display name, the newest type, and the first chapter', () => {
		const entity = toEntity(
			{
				id: 'e1',
				internal_name: null,
				notes: null,
				entity_names: [name('[Nickname]', 'c3'), name('[Name]', 'c1', true)],
				entity_type_reveals: [type('t-new', 'c3'), type('t-old', 'c1'), type('t-mid', 'c2')]
			},
			position
		);
		expect(entity).toMatchObject({
			name: '[Name]',
			typeId: 't-new',
			typeChapterId: 'c3',
			firstChapterId: 'c1'
		});
	});

	it('orders by last use, with a fact’s subject ahead of its About', () => {
		const at = (minute: number) => `2026-01-01T00:0${minute}:00+00:00`;
		expect(
			useOrder(
				[
					{ id: 'a', created_at: at(1) },
					{ id: 'b', created_at: at(2) },
					{ id: 'c', created_at: at(3) }
				],
				[{ entity_id: 'a', related_entity_id: 'b', created_at: at(4) }]
			)
		).toEqual(['c', 'b', 'a']);
	});
});
