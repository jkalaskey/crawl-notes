// Placeholder data for the cleanup prototype: the entry form's test data,
// plus enough facts to fill a subject's page. All of it is made up
// (CLAUDE.md, hard rule 2).

import { snapshot } from '#lib/entry/fixtures.ts';
import type { Fact, Snapshot } from '#lib/entry/types.ts';
import type { SubjectName, TypeReveal } from './store.svelte';

type Extra = Partial<Fact> & Pick<Fact, 'id' | 'chapterId' | 'sequence' | 'entityId' | 'kindId'>;

const extra: Extra[] = [
	{
		id: 'x1',
		chapterId: 'b1-c1',
		sequence: 1,
		entityId: 'e1',
		kindId: 'k-Description',
		body: 'Test Character is [a placeholder description that runs long enough to wrap onto a second line, so the card can be judged with real-looking text].',
		tagIds: ['g1', 'g2']
	},
	{
		id: 'x2',
		chapterId: 'b1-c1',
		sequence: 2,
		entityId: 'e1',
		kindId: 'k-Backstory',
		body: 'Before the story starts, Test Character [did something] with Test Companion.'
	},
	{
		id: 'x3',
		chapterId: 'b1-c2',
		sequence: 2,
		entityId: 'e1',
		kindId: 'k-Relationship starts',
		relatedEntityId: 'e2',
		relationshipTypeId: 'r4'
	},
	{
		id: 'x4',
		chapterId: 'b1-c2',
		sequence: 3,
		entityId: 'e1',
		kindId: 'k-Item gained',
		relatedEntityId: 'e11',
		quantity: 5
	},
	{
		id: 'x5',
		chapterId: 'b1-c3',
		sequence: 2,
		entityId: 'e2',
		kindId: 'k-Relationship starts',
		relatedEntityId: 'e10',
		relationshipTypeId: 'r1'
	},
	{
		id: 'x6',
		chapterId: 'b1-c6',
		sequence: 1,
		entityId: 'e1',
		kindId: 'k-Stat',
		relatedEntityId: 'e7',
		valueNumber: 10
	},
	{
		id: 'x7',
		chapterId: 'b1-c6',
		sequence: 2,
		entityId: 'e1',
		kindId: 'k-New name',
		body: 'The crowd starts calling Test Character “[Nickname A]”.'
	},
	{
		id: 'x8',
		chapterId: 'b1-c9',
		sequence: 1,
		entityId: 'e2',
		kindId: 'k-Subject type change',
		body: 'Test Companion turns out to be [Subtype B].'
	},
	{
		id: 'x9',
		chapterId: 'b2-c1',
		sequence: 1,
		entityId: 'e1',
		kindId: 'k-Item lost',
		relatedEntityId: 'e5',
		quantity: 1
	},
	{
		id: 'x10',
		chapterId: 'b2-c1',
		sequence: 2,
		entityId: 'e1',
		kindId: 'k-Level',
		valueNumber: 7
	},
	{
		id: 'x11',
		chapterId: 'b2-c2',
		sequence: 1,
		entityId: 'e3',
		kindId: 'k-Appears',
		body: '[Mob A] attack Test Character and Test Companion.',
		quantity: 12
	}
];

/** The placeholder data, and each subject's names and types over time. */
export function cleanupSnapshot(): {
	data: Snapshot;
	names: SubjectName[];
	typeReveals: TypeReveal[];
} {
	const data = snapshot();
	data.facts.push(
		...extra.map((f) => ({
			relatedEntityId: null,
			relationshipTypeId: null,
			body: null,
			valueNumber: null,
			valueText: null,
			quantity: null,
			tagIds: [],
			parentFactId: null,
			...f
		}))
	);

	const names: SubjectName[] = data.entities.map((e) => ({
		id: `name-${e.id}`,
		entityId: e.id,
		name: e.name,
		nameTypeId: 'n1',
		chapterId: e.firstChapterId!,
		isDisplay: true,
		factId: null
	}));
	names.push({
		id: 'name-x7',
		entityId: 'e1',
		name: '[Nickname A]',
		nameTypeId: 'n2',
		chapterId: 'b1-c6',
		isDisplay: false,
		factId: 'x7'
	});

	const typeReveals: TypeReveal[] = data.entities.map((e) => ({
		id: `type-${e.id}`,
		entityId: e.id,
		typeId: e.typeId,
		subtypeId: e.subtypeId ?? null,
		chapterId: e.firstChapterId!,
		factId: null
	}));
	typeReveals.push({
		id: 'type-x8',
		entityId: 'e2',
		typeId: 't-Character',
		subtypeId: 's2',
		chapterId: 'b1-c9',
		factId: 'x8'
	});

	// What the lists show matches the newest of each.
	const companion = data.entities.find((e) => e.id === 'e2')!;
	Object.assign(companion, { subtypeId: 's2', typeChapterId: 'b1-c9' });
	const main = data.entities.find((e) => e.id === 'e1')!;
	Object.assign(main, {
		internalName: '[Private label]',
		notes: '[Private notes: something to check on the next re-read.]'
	});

	return { data, names, typeReveals };
}
