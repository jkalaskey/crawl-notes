// Placeholder data for the tests. The real screens never use it: their data
// comes from Supabase (remote.ts).
//
// Books, chapters, entities and facts are fictional placeholders (CLAUDE.md,
// hard rule 2). Entity types, Kinds and relationship types copy the starting
// taxonomy in PROJECT.md. Sub-types are placeholders, because the real ones
// are terms from the books. Like the real starting list, every Kind starts
// out offered for every type.

import type {
	Book,
	Chapter,
	Entity,
	EntitySubtype,
	EntityType,
	Fact,
	Kind,
	NameType,
	RelationshipType,
	Snapshot,
	Tag
} from './types';

const books: Book[] = [
	{ id: 'b1', label: 'Book 1', title: 'Test Book One', isReleased: true },
	{ id: 'b2', label: 'Book 2', title: 'Test Book Two', isReleased: false }
];

const chapters: Chapter[] = books.flatMap((book) => [
	{ id: `${book.id}-pro`, bookId: book.id, sortOrder: 0, label: 'Prologue' },
	...Array.from({ length: 12 }, (_, i) => ({
		id: `${book.id}-c${i + 1}`,
		bookId: book.id,
		sortOrder: i + 1,
		label: String(i + 1)
	}))
]);

const typeNames = [
	'Character',
	'Mob',
	'Boss',
	'Pet',
	'Location',
	'Floor',
	'Party/Group',
	'Faction',
	'Item',
	'Spell',
	'Skill',
	'Class',
	'Race',
	'Achievement',
	'Title',
	'Loot box',
	'Buff',
	'Debuff',
	'Quest',
	'Stat',
	'Key event',
	'Term',
	'Deity',
	'AI',
	'System'
];
const entityTypes: EntityType[] = typeNames.map((name) => ({
	id: `t-${name}`,
	name,
	comesInMultiples: ['Item', 'Loot box', 'Mob'].includes(name)
}));

const t = (name: string) => `t-${name}`;

// Placeholder sub-types for three of the types.
const entitySubtypes: EntitySubtype[] = [
	['Character', '[Subtype A]'],
	['Character', '[Subtype B]'],
	['Character', '[Subtype C]'],
	['Item', '[Subtype D]'],
	['Item', '[Subtype E]'],
	['Loot box', '[Tier A]'],
	['Loot box', '[Tier B]']
].map(([type, name], i) => ({ id: `s${i + 1}`, typeId: t(type), name }));

function kind(name: string, description: string, opts: Partial<Kind> = {}): Kind {
	return {
		id: `k-${name}`,
		name,
		description,
		valueType: 'none',
		valueRequired: false,
		needsRelatedEntity: false,
		needsRelationshipType: false,
		changesEntityType: false,
		addsName: false,
		hasQuantity: false,
		textTemplate: null,
		subjectTypeIds: [],
		aboutTypeIds: [],
		...opts
	};
}

const kinds: Kind[] = [
	kind('Description', 'What it is or looks like, how it works'),
	kind('Backstory', "History from before the story's present, or revealed past"),
	kind('Trait', 'Personality, habit or behavior'),
	kind(
		'Status change',
		'Dies, transforms, is destroyed, is promoted and so on. Class and race changes use their own Kinds',
		{
			valueType: 'text',
			hasQuantity: true,
			textTemplate: 'Status change: {value} {quantity}'
		}
	),
	kind('Stat', "A stat's value at this point", {
		valueType: 'number',
		valueRequired: true,
		needsRelatedEntity: true,
		aboutTypeIds: [t('Stat')],
		textTemplate: 'Stat: {about} {change} {value}'
	}),
	kind('Level', 'Overall level at this point', {
		valueType: 'number',
		valueRequired: true,
		textTemplate: 'Level {change} {value}'
	}),
	kind('Race', 'The race at this point. A newer Race fact replaces the old one', {
		needsRelatedEntity: true,
		aboutTypeIds: [t('Race')],
		textTemplate: 'Race: {about}'
	}),
	kind('Class gained', 'Gains a class. A character can have more than one', {
		needsRelatedEntity: true,
		aboutTypeIds: [t('Class')],
		textTemplate: 'Class gained: {about}'
	}),
	kind(
		'Class lost',
		'Loses a class. For a class change, log Class lost and Class gained together',
		{
			needsRelatedEntity: true,
			aboutTypeIds: [t('Class')],
			textTemplate: 'Class lost: {about}'
		}
	),
	kind('Ability gained', 'Gains a spell or skill', {
		needsRelatedEntity: true,
		aboutTypeIds: [t('Spell'), t('Skill')],
		textTemplate: 'Ability gained: {about}'
	}),
	kind('Ability level', "A spell's or skill's level at this point", {
		valueType: 'number',
		valueRequired: true,
		needsRelatedEntity: true,
		aboutTypeIds: [t('Spell'), t('Skill')],
		textTemplate: 'Ability level: {about} {change} {value}'
	}),
	kind('Item gained', 'Acquires an item', {
		needsRelatedEntity: true,
		hasQuantity: true,
		aboutTypeIds: [t('Item'), t('Loot box')],
		textTemplate: 'Item gained: {about} {quantity}'
	}),
	kind('Item lost', 'Loses, uses up or gives away an item', {
		needsRelatedEntity: true,
		hasQuantity: true,
		aboutTypeIds: [t('Item'), t('Loot box')],
		textTemplate: 'Item lost: {about} {quantity}'
	}),
	kind('Relationship starts', 'A relationship or membership begins', {
		needsRelatedEntity: true,
		needsRelationshipType: true,
		textTemplate: 'Relationship starts: {relationship} {about}'
	}),
	kind('Relationship ends', 'A relationship or membership ends', {
		needsRelatedEntity: true,
		needsRelationshipType: true,
		textTemplate: 'Relationship ends: {relationship} {about}'
	}),
	kind('Achievement earned', 'Earns an achievement or title', {
		needsRelatedEntity: true,
		aboutTypeIds: [t('Achievement'), t('Title')],
		textTemplate: 'Achievement earned: {about}'
	}),
	kind('Rule', 'How a spell, item, system or mechanic works'),
	kind('Appears', 'Notable appearance, useful for "first seen"', { hasQuantity: true }),
	kind(
		'Subject type change',
		"The subject's type changes or is revealed. Also records the new type",
		{
			changesEntityType: true
		}
	),
	kind('New name', 'A new name, nickname, or other name is revealed. Also records the name', {
		addsName: true
	})
];

const nameTypes: NameType[] = [
	{ id: 'n1', name: 'Name', isMainName: true },
	{ id: 'n2', name: 'Nickname', isMainName: false }
];

const relationshipTypes: RelationshipType[] = [
	{ id: 'r1', name: 'member of', inverseName: 'has member', isSymmetric: false },
	{ id: 'r2', name: 'mentor of', inverseName: 'mentored by', isSymmetric: false },
	{ id: 'r3', name: 'owns', inverseName: 'owned by', isSymmetric: false },
	{ id: 'r4', name: 'allied with', inverseName: null, isSymmetric: true },
	{ id: 'r5', name: 'enemy of', inverseName: null, isSymmetric: true },
	{ id: 'r6', name: 'related to', inverseName: null, isSymmetric: true },
	{ id: 'r7', name: 'see also', inverseName: null, isSymmetric: true },
	{ id: 'r8', name: 'sponsors', inverseName: 'sponsored by', isSymmetric: false }
];

const entities: Entity[] = [
	{
		id: 'e1',
		name: 'Test Character',
		typeId: t('Character'),
		subtypeId: 's1',
		firstChapterId: 'b1-c1'
	},
	{ id: 'e2', name: 'Test Companion', typeId: t('Character'), firstChapterId: 'b1-c2' },
	{ id: 'e3', name: '[Mob A]', typeId: t('Mob'), firstChapterId: 'b1-c1' },
	{ id: 'e4', name: '[Location A]', typeId: t('Location'), firstChapterId: 'b1-c1' },
	{ id: 'e5', name: '[Item A]', typeId: t('Item'), subtypeId: 's4', firstChapterId: 'b1-c4' },
	{ id: 'e6', name: '[Item B]', typeId: t('Item'), firstChapterId: 'b1-c1' },
	{ id: 'e7', name: '[Stat A]', typeId: t('Stat'), firstChapterId: 'b1-c1' },
	{ id: 'e8', name: '[Stat B]', typeId: t('Stat'), firstChapterId: 'b1-c1' },
	{ id: 'e9', name: '[Spell A]', typeId: t('Spell'), firstChapterId: 'b1-c4' },
	{ id: 'e10', name: '[Group A]', typeId: t('Party/Group'), firstChapterId: 'b1-c1' },
	{
		id: 'e11',
		name: '[Loot box A]',
		typeId: t('Loot box'),
		subtypeId: 's6',
		firstChapterId: 'b1-c2'
	}
];

const tags: Tag[] = [
	{ id: 'g1', name: 'Test Tag', uses: 14 },
	{ id: 'g2', name: '[Tag B]', uses: 6 },
	{ id: 'g3', name: '[Tag C]', uses: 2 }
];

function fact(f: Partial<Fact> & Pick<Fact, 'id' | 'entityId' | 'kindId' | 'sequence'>): Fact {
	return {
		chapterId: 'b1-c4',
		relatedEntityId: null,
		relationshipTypeId: null,
		body: null,
		valueNumber: null,
		valueText: null,
		quantity: null,
		tagIds: [],
		parentFactId: null,
		supersedesFactId: null,
		...f
	};
}

const facts: Fact[] = [
	// Earlier values, for "Last logged" and the template's {change} word.
	fact({
		id: 'f-stat',
		chapterId: 'b1-c2',
		sequence: 1,
		entityId: 'e1',
		kindId: 'k-Stat',
		relatedEntityId: 'e7',
		valueNumber: 8
	}),
	fact({
		id: 'f-level',
		chapterId: 'b1-c3',
		sequence: 1,
		entityId: 'e1',
		kindId: 'k-Level',
		valueNumber: 2
	}),
	fact({
		id: 'f1',
		sequence: 1,
		entityId: 'e1',
		kindId: 'k-Item gained',
		relatedEntityId: 'e5',
		quantity: 1,
		tagIds: ['g1']
	}),
	fact({
		id: 'f2',
		sequence: 2,
		entityId: 'e5',
		kindId: 'k-Description',
		body: '[Item A] does [something, in your words].'
	}),
	fact({
		id: 'f3',
		sequence: 3,
		entityId: 'e2',
		kindId: 'k-Trait',
		body: 'Test Companion [trait you noticed].'
	}),
	fact({
		id: 'f4',
		sequence: 4,
		entityId: 'e1',
		kindId: 'k-Description',
		body: 'Test Character is hit by [Spell A].'
	}),
	fact({
		id: 'f5',
		sequence: 5,
		entityId: 'e1',
		kindId: 'k-Status change',
		valueText: '[Status A]',
		parentFactId: 'f4'
	})
];

/** A fresh copy of the placeholder data, as if it had just been loaded. */
export function snapshot(): Snapshot {
	return structuredClone({
		books,
		chapters,
		entityTypes,
		entitySubtypes,
		nameTypes,
		relationshipTypes,
		kinds,
		tags,
		entities: entities.map((e) => ({ ...e, typeChapterId: e.firstChapterId })),
		// Each subject's first name and type. None has any others yet.
		names: entities.map((e) => ({
			id: e.id,
			entityId: e.id,
			name: e.name,
			nameTypeId: 'n1',
			chapterId: e.firstChapterId!,
			isDisplay: true,
			factId: null
		})),
		typeReveals: entities.map((e) => ({
			entityId: e.id,
			typeId: e.typeId,
			subtypeId: e.subtypeId ?? null,
			chapterId: e.firstChapterId!,
			factId: null
		})),
		facts,
		useOrder: entities.map((e) => e.id),
		currentChapterId: 'b1-c4'
	});
}
