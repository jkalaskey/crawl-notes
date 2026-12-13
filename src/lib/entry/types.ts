// The shapes the entry form works with. They follow the database tables
// (see docs/database.md) but only keep the fields the form needs.
// remote.ts fills them from Supabase.

export type Book = {
	id: string;
	label: string; // "Book 1", or a side work's title
	title: string;
	isReleased: boolean;
};

export type Chapter = {
	id: string;
	bookId: string;
	sortOrder: number;
	label: string; // "1", "Prologue", "Interlude 2"
};

// comesInMultiples: things of this type can come several at once (items,
// mobs), so a Kind with a quantity shows the Quantity field for them.
export type EntityType = { id: string; name: string; comesInMultiples: boolean };

// What sort of name a name is: Name, Nickname… isMainName decides how
// readers see it: as the subject's name, or under "also known as".
export type NameType = { id: string; name: string; isMainName: boolean };

// A finer kind within one type. Optional: a subject can have none.
export type EntitySubtype = { id: string; typeId: string; name: string };

export type Entity = {
	id: string;
	name: string; // the display name
	typeId: string; // the newest type
	subtypeId?: string | null; // the newest sub-type, if any
	typeChapterId?: string; // where the newest type is revealed
	isNew?: boolean; // created since the page loaded
	firstChapterId?: string; // where its first name is revealed
	internalName?: string; // a label only Justin sees
	notes?: string; // notes only Justin sees
};

// One of a subject's names. `factId` is the "New name" fact that recorded
// it; a subject's first name has none.
export type SubjectName = {
	id: string;
	entityId: string;
	name: string;
	nameTypeId: string;
	chapterId: string;
	isDisplay: boolean; // the name these screens show
	factId: string | null;
};

// What a subject is from some chapter on. `factId` is the "Subject type
// change" fact that recorded it; a subject's first type has none.
export type TypeReveal = {
	entityId: string;
	typeId: string;
	subtypeId: string | null;
	chapterId: string;
	factId: string | null;
};

export type ValueType = 'none' | 'number' | 'text';

export type Kind = {
	id: string;
	name: string;
	description: string;
	valueType: ValueType;
	valueRequired: boolean;
	needsRelatedEntity: boolean;
	needsRelationshipType: boolean;
	changesEntityType: boolean;
	addsName: boolean; // the "New name" Kind: saving also records a name
	hasQuantity: boolean; // can have a quantity, for types that come in multiples
	textTemplate: string | null;
	subjectTypeIds: string[]; // empty = offered for every type
	aboutTypeIds: string[]; // empty = About picker offers every type
};

export type RelationshipType = {
	id: string;
	name: string;
	inverseName: string | null;
	isSymmetric: boolean;
};

export type Tag = { id: string; name: string; uses: number };

// Where a fact is on its way to the database. "unsynced" waits for a signal
// or a sign-in; "refused" means the database said no (see queue.svelte.ts).
export type SyncState = 'saved' | 'saving' | 'unsynced' | 'refused';

export type Fact = {
	id: string;
	chapterId: string;
	sequence: number;
	entityId: string;
	kindId: string;
	relatedEntityId: string | null;
	relationshipTypeId: string | null;
	body: string | null; // null when the Kind's template makes the sentence
	valueNumber: number | null;
	valueText: string | null;
	quantity: number | null; // how many at once; null when the Kind doesn't use it
	tagIds: string[];
	parentFactId: string | null;
	supersedesFactId: string | null; // the older fact this one replaces inside the story
};

// What the form hands over to save. Two Kinds also record something else.
export type NewFact = Omit<Fact, 'id' | 'chapterId' | 'sequence' | 'supersedesFactId'> & {
	newTypeId: string | null; // only for the Subject type change Kind
	newSubtypeId: string | null; // optional, with newTypeId
	newName: string | null; // only for the New name Kind
	newNameTypeId: string | null; // with newName
};

// What the Edit fact dialog hands over: the same, plus what only it can set.
export type FactEdit = NewFact & Pick<Fact, 'chapterId' | 'supersedesFactId'>;

// Everything the authoring screens work with, as it was when it was loaded.
export type Snapshot = {
	books: Book[]; // in reading order
	chapters: Chapter[];
	entityTypes: EntityType[];
	entitySubtypes: EntitySubtype[];
	nameTypes: NameType[];
	relationshipTypes: RelationshipType[];
	kinds: Kind[];
	tags: Tag[];
	entities: Entity[];
	names: SubjectName[];
	typeReveals: TypeReveal[];
	facts: Fact[];
	useOrder: string[]; // subject ids, least recently used first
	currentChapterId: string | null; // the one saved with Justin's account
};
