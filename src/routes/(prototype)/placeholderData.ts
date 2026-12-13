// PROTOTYPE: the tests' placeholder data, plus duplicates worth merging. All
// of it is made up (CLAUDE.md, hard rule 2).

import { cleanupSnapshot } from '#lib/cleanup/fixtures.ts';
import type { Entity, Fact, Snapshot } from '#lib/entry/types.ts';

export function placeholderData(): Snapshot {
	const data = cleanupSnapshot();

	const subject = (entity: Entity & { firstChapterId: string }) => {
		const { id, name, typeId, firstChapterId: chapterId } = entity;
		const subtypeId = entity.subtypeId ?? null;
		data.entities.push({ ...entity, typeChapterId: chapterId });
		data.useOrder.push(id);
		data.names.push({
			id,
			entityId: id,
			name,
			nameTypeId: 'n1',
			chapterId,
			isDisplay: true,
			factId: null
		});
		data.typeReveals.push({ entityId: id, typeId, subtypeId, chapterId, factId: null });
	};

	let added = 0;
	const fact = (entityId: string, kind: string, chapterId: string, more: Partial<Fact> = {}) =>
		data.facts.push({
			id: `p${++added}`,
			entityId,
			kindId: `k-${kind}`,
			chapterId,
			sequence: 100 + added,
			relatedEntityId: null,
			relationshipTypeId: null,
			body: null,
			valueNumber: null,
			valueText: null,
			quantity: null,
			tagIds: [],
			parentFactId: null,
			supersedesFactId: null,
			...more
		});

	// Terms added twice, or that could be folded into another.
	data.tags.push({ id: 'g4', name: 'Test Tags', uses: 2 });
	data.relationshipTypes.push({
		id: 'r9',
		name: 'friends with',
		inverseName: null,
		isSymmetric: true
	});
	data.entityTypes.push({ id: 't-[Creature]', name: '[Creature]', comesInMultiples: true });
	data.entitySubtypes.push({ id: 's8', typeId: 't-[Creature]', name: '[Subtype F]' });
	const gained = data.kinds.find((k) => k.id === 'k-Item gained')!;
	const trait = data.kinds.find((k) => k.id === 'k-Trait')!;
	data.kinds.push(
		{ ...gained, id: 'k-Got item', name: 'Got item', textTemplate: 'Got {about} {quantity}' },
		{ ...trait, id: 'k-Habit', name: 'Habit' }
	);

	// A misspelled duplicate of Test Character.
	subject({
		id: 'e12',
		name: 'Test Charcter',
		typeId: 't-Character',
		firstChapterId: 'b1-c8',
		notes: '[Private note on the duplicate]'
	});
	fact('e12', 'Trait', 'b1-c8', { body: 'Test Charcter [trait logged on the duplicate].' });
	fact('e12', 'Level', 'b1-c8', { valueNumber: 4 });

	// Someone met early who turns out to be a boss met later. A fact links the
	// stranger to Test Companion, so those two can't be merged.
	subject({
		id: 'e13',
		name: '[Stranger]',
		typeId: 't-Character',
		subtypeId: 's2',
		firstChapterId: 'b1-c2'
	});
	subject({ id: 'e14', name: '[Boss A]', typeId: 't-Boss', firstChapterId: 'b1-c7' });
	fact('e13', 'Description', 'b1-c2', { body: '[What the stranger looks like].' });
	fact('e13', 'Relationship starts', 'b1-c3', { relatedEntityId: 'e2', relationshipTypeId: 'r9' });
	fact('e14', 'Level', 'b1-c7', { valueNumber: 30 });
	fact('e14', 'Trait', 'b1-c7', { body: '[How the boss acts].', tagIds: ['g4'] });
	fact('e14', 'Description', 'b1-c7', { body: '[What the boss looks like].', tagIds: ['g4'] });

	subject({
		id: 'e15',
		name: '[Creature A]',
		typeId: 't-[Creature]',
		subtypeId: 's8',
		firstChapterId: 'b1-c5'
	});
	fact('e2', 'Got item', 'b1-c6', { relatedEntityId: 'e6', quantity: 3 });
	fact('e2', 'Got item', 'b1-c8', { relatedEntityId: 'e11', quantity: 1 });
	fact('e2', 'Habit', 'b1-c8', { body: 'Test Companion [has a habit].' });

	return data;
}
