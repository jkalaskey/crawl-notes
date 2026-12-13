import { describe, expect, it } from 'vitest';
import { SaveQueue, type DeviceStorage } from '#lib/entry/queue.svelte.ts';
import type { Entity, Fact } from '#lib/entry/types.ts';
import { cleanupSnapshot } from './fixtures';
import { earlyFacts, planSubjectMerge } from './mergeSubjects';
import { CleanupStore } from './store.svelte';
import { keptBecause, mergeTargets, neededByKind, planTermMerge, termsOf, usesOf } from './terms';

const noStorage: DeviceStorage = {
	length: 0,
	key: () => null,
	getItem: () => null,
	setItem: () => {},
	removeItem: () => {}
};

/** A store with the placeholder data, plus the subjects and facts given. */
async function open(subjects: Entity[] = [], facts: (Partial<Fact> & Pick<Fact, 'id'>)[] = []) {
	const data = cleanupSnapshot();
	for (const e of subjects) {
		const chapterId = e.firstChapterId!;
		data.entities.push(e);
		data.names.push({
			id: e.id,
			entityId: e.id,
			name: e.name,
			nameTypeId: 'n1',
			chapterId,
			isDisplay: true,
			factId: null
		});
		data.typeReveals.push({
			entityId: e.id,
			typeId: e.typeId,
			subtypeId: e.subtypeId ?? null,
			chapterId,
			factId: null
		});
	}
	facts.forEach((f, i) =>
		data.facts.push({ ...data.facts[0], relatedEntityId: null, sequence: 100 + i, ...f })
	);
	const store = new CleanupStore({
		queue: new SaveQueue(
			async (job) => ({ status: 'saved', id: job.args.p_id }),
			noStorage,
			'test'
		),
		load: async () => data,
		storage: noStorage,
		owner: 'test'
	});
	await store.refresh();
	return store;
}

const typo: Entity = {
	id: 'd1',
	name: 'Test Charcter',
	typeId: 't-Character',
	firstChapterId: 'b1-c8',
	notes: '[Their note]'
};
const stranger: Entity = {
	id: 'd2',
	name: '[Stranger]',
	typeId: 't-Character',
	firstChapterId: 'b1-c1'
};
const boss: Entity = { id: 'd3', name: '[Boss A]', typeId: 't-Boss', firstChapterId: 'b1-c7' };

const plan = (store: CleanupStore, from: string, into: string) =>
	planSubjectMerge(store, store.entity(from)!, store.entity(into)!);

describe('merging subjects', () => {
	it('moves facts about it and mentions of it, and drops a misspelled name by default', async () => {
		const store = await open(
			[typo],
			[
				{ id: 'm1', entityId: 'd1', chapterId: 'b1-c8' },
				{ id: 'm2', entityId: 'e2', relatedEntityId: 'd1', chapterId: 'b1-c8' }
			]
		);
		store.factDraft.subjectId = 'd1';
		const { about, mentions, types, defaults } = plan(store, 'd1', 'e1');
		expect([about.length, mentions.length]).toEqual([1, 1]);
		expect(types).toEqual([]); // both are Characters, so there's nothing to decide
		expect(defaults.names).toEqual({ d1: '' });

		const before = store.facts.length;
		store.mergeSubjects('d1', 'e1', defaults);
		expect(store.facts).toHaveLength(before);
		expect(store.fact('m1')!.entityId).toBe('e1');
		expect(store.fact('m2')!.relatedEntityId).toBe('e1');
		expect(store.entity('d1')).toBeNull();
		expect(store.namesOf('e1').map((n) => n.name)).not.toContain('Test Charcter');
		expect(store.entity('e1')!.notes).toContain('[Their note]');
		expect(store.factDraft.subjectId).toBe('e1');
	});

	it('keeps an earlier name and type as part of the story', async () => {
		const store = await open([stranger, boss], [{ id: 'm1', entityId: 'd2', chapterId: 'b1-c1' }]);
		const p = plan(store, 'd2', 'd3');
		expect(p.defaults).toEqual({ names: { d2: 'n1' }, types: { 'b1-c1': true } });

		const [from, into] = [store.entity('d2')!, store.entity('d3')!];
		expect(earlyFacts(store, p, p.defaults, from, into)).toHaveLength(0);
		const dropped = { names: { d2: '' }, types: { 'b1-c1': false } };
		expect(earlyFacts(store, p, dropped, from, into)).toHaveLength(1);

		store.mergeSubjects('d2', 'd3', p.defaults);
		expect(store.namesOf('d3').map((n) => [n.name, n.isDisplay])).toEqual([
			['[Stranger]', false],
			['[Boss A]', true]
		]);
		expect(store.typesOf('d3').map((t) => t.typeId)).toEqual(['t-Character', 't-Boss']);
		expect(store.entity('d3')).toMatchObject({
			name: '[Boss A]',
			typeId: 't-Boss',
			firstChapterId: 'b1-c1'
		});
	});

	it('never shows the later name or type early when they are not kept', async () => {
		const store = await open([stranger, boss]);
		store.mergeSubjects('d2', 'd3', { names: { d2: '' }, types: { 'b1-c1': false } });
		expect(store.namesOf('d3').map((n) => n.chapterId)).toEqual(['b1-c7']);
		expect(store.typesOf('d3').map((t) => t.chapterId)).toEqual(['b1-c7']);
	});

	it('moves the first appearance back when the same name was used earlier', async () => {
		const store = await open([
			{ ...boss, id: 'd4', name: ' [boss a] ', firstChapterId: 'b1-c2' },
			boss
		]);
		const p = plan(store, 'd4', 'd3');
		expect([p.names, p.types]).toEqual([[], []]);
		store.mergeSubjects('d4', 'd3', p.defaults);
		expect(store.namesOf('d3')).toHaveLength(1);
		expect(store.typesOf('d3')).toHaveLength(1);
		expect(store.entity('d3')!.firstChapterId).toBe('b1-c2');
	});

	it('finds facts that link the two, and type changes in the same chapter', async () => {
		const store = await open([typo], [{ id: 'm1', entityId: 'd1', relatedEntityId: 'e1' }]);
		expect(plan(store, 'd1', 'e1').between.map((f) => f.id)).toEqual(['m1']);
		expect(plan(store, 'e1', 'd1').between.map((f) => f.id)).toEqual(['m1']);
		expect(plan(store, 'd1', 'e2').clashes).toEqual([]);
		store.typeReveals.push({
			entityId: 'd1',
			typeId: 't-Boss',
			subtypeId: null,
			chapterId: 'b1-c9',
			factId: 'm1'
		});
		// x8 changes e2's type in that chapter.
		expect(plan(store, 'd1', 'e2').clashes).toEqual(['b1-c9']);
	});
});

describe('terms', () => {
	it('counts what uses each one', async () => {
		const store = await open([typo, boss]);
		expect(usesOf(store, 'types').counts.get('t-Boss')).toBe(1);
		expect(usesOf(store, 'nameTypes').counts.get('n2')).toBe(1);
		expect(usesOf(store, 'tags').counts.get('g3')).toBeUndefined();
		expect(termsOf(store, 'subtypes').map((t) => t.name)).toEqual([
			'[Subtype A]',
			'[Subtype B]',
			'[Subtype C]',
			'[Subtype D]',
			'[Subtype E]',
			'[Tier A]',
			'[Tier B]'
		]);
	});

	it('keeps the ones the app needs', async () => {
		const store = await open();
		expect(keptBecause(store, 'kinds', 'k-New name')).toBeTruthy();
		expect(keptBecause(store, 'kinds', 'k-Subject type change')).toBeTruthy();
		expect(keptBecause(store, 'nameTypes', 'n1')).toBeTruthy();
		expect(keptBecause(store, 'nameTypes', 'n2')).toBeNull();
		expect(neededByKind(store, 'types', 't-Race')).toContain('Race');
		expect(neededByKind(store, 'types', 't-Term')).toBeNull();
		const trait = termsOf(store, 'kinds').find((t) => t.id === 'k-Trait')!;
		const targets = mergeTargets(store, 'kinds', trait).map((t) => t.id);
		expect(targets).not.toContain('k-New name');
		expect(targets).not.toContain('k-Trait');
	});

	it('won’t merge facts without text into a Kind that can’t write their sentence', async () => {
		const store = await open();
		const kind = (id: string) => termsOf(store, 'kinds').find((t) => t.id === id)!;
		const into = planTermMerge(store, 'kinds', kind('k-Level'), kind('k-Trait'));
		expect(into.blocked).toContain('have no text');
		const gained = planTermMerge(store, 'kinds', kind('k-Item gained'), kind('k-Item lost'));
		expect(gained.blocked).toBeNull();
		expect(gained.warnings).toEqual([]);
		expect(gained.examples[0]).toEqual({
			before: 'Item gained: [Item A]',
			after: 'Item lost: [Item A]'
		});
		const trait = planTermMerge(store, 'kinds', kind('k-Trait'), kind('k-Level'));
		expect(trait.warnings[0]).toContain('doesn’t match the fields');
	});

	it('merges a type: subjects, sub-types, and the Kinds that list it', async () => {
		const store = await open();
		store.entitySubtypes.push({ id: 's9', typeId: 't-Item', name: '[Tier A]' });
		store.mergeTerm('types', 't-Loot box', 't-Item');
		expect(store.entity('e11')).toMatchObject({ typeId: 't-Item', subtypeId: 's9' });
		expect(store.subtypesOf('t-Item').map((s) => s.name)).toEqual([
			'[Subtype D]',
			'[Subtype E]',
			'[Tier B]',
			'[Tier A]'
		]);
		expect(store.kind('k-Item gained')!.aboutTypeIds).toEqual(['t-Item']);
		expect(store.entityTypes.map((t) => t.id)).not.toContain('t-Loot box');
	});

	it('merges tags without tagging a fact twice, and Kinds without hiding any', async () => {
		const store = await open();
		store.mergeTerm('tags', 'g1', 'g2');
		expect(store.fact('x1')!.tagIds).toEqual(['g2']);
		expect(store.tags.map((t) => t.id)).toEqual(['g2', 'g3']);

		const into = store.kind('k-Trait')!;
		into.subjectTypeIds = ['t-Mob'];
		store.mergeTerm('kinds', 'k-Description', 'k-Trait');
		expect(store.facts.some((f) => f.kindId === 'k-Description')).toBe(false);
		expect(into.subjectTypeIds.toSorted()).toEqual(['t-Character', 't-Item', 't-Mob']);
	});

	it('renames everywhere, and deletes a type with its sub-types', async () => {
		const store = await open();
		store.renameTerm('relationships', 'r1', ' belongs to ', ' includes ');
		expect(store.relationshipTypes[0]).toMatchObject({
			name: 'belongs to',
			inverseName: 'includes'
		});
		expect(store.factSentence(store.fact('x5')!)).toContain('belongs to');
		store.entitySubtypes.push({ id: 's9', typeId: 't-Term', name: '[Unused]' });
		store.deleteTerm('types', 't-Term');
		expect(store.subtypesOf('t-Term')).toEqual([]);
		expect(store.entityTypes.map((t) => t.id)).not.toContain('t-Term');
	});
});
