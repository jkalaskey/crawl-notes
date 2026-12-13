// Everything the authoring screens ask of Supabase: one function that loads
// the data, and one that sends a save. Nothing else in these screens talks
// to the database.

import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/database.types.ts';
import type { Send } from './queue.svelte';
import type { Entity, Kind, Snapshot } from './types';

type Supabase = SupabaseClient<Database>;

// Supabase hands out at most 1000 rows per request (max_rows in
// supabase/config.jsonc), so longer lists are read a page at a time.
const PAGE_SIZE = 1000;

// How long to wait for an answer before calling the connection down.
const TIMEOUT_MS = 20_000;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Reads every row of a list, however many pages that takes. */
export async function allRows<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
	const rows: T[] = [];
	for (;;) {
		const { data, error } = await page(rows.length, rows.length + PAGE_SIZE - 1);
		if (error) throw new Error(error.message);
		rows.push(...(data ?? []));
		// A page that isn't full is the last one.
		if (!data || data.length < PAGE_SIZE) return rows;
	}
}

/**
 * Loads everything the forms need. That includes every fact: it's a small
 * database, and having it all on hand means changing chapter, "Last logged",
 * and the duplicate checks work instantly, with or without a signal.
 */
export async function loadSnapshot(supabase: Supabase): Promise<Snapshot> {
	// All at once, not one after another. Lists that grow are read oldest
	// first, so a row added while loading can't shift the pages.
	const [
		books,
		chapters,
		entityTypes,
		entitySubtypes,
		nameTypes,
		relationshipTypes,
		kinds,
		tags,
		entities,
		facts,
		settings
	] = await Promise.all([
		allRows((from, to) =>
			supabase
				.from('books')
				.select('id, number, title, is_released')
				.order('reading_order')
				.order('id')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('chapters')
				.select('id, book_id, sort_order, label')
				.order('created_at')
				.order('id')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('entity_types')
				.select('id, name, comes_in_multiples')
				.order('name')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('entity_subtypes')
				.select('id, entity_type_id, name')
				.order('name')
				.order('id')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('name_types')
				.select('id, name, is_main_name')
				// Main names first, so "Name" comes before "Nickname".
				.order('is_main_name', { ascending: false })
				.order('name')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('relationship_types')
				.select('id, name, inverse_name, is_symmetric')
				.order('name')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('kinds')
				// The last two are the Kind's rows in the linking tables.
				.select('*, kind_entity_types(entity_type_id), kind_related_entity_types(entity_type_id)')
				.order('name')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase.from('tags').select('id, name').order('created_at').order('id').range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('entities')
				.select(
					`id, internal_name, notes, created_at,
					 entity_names(id, name, name_type_id, is_display_name, revealed_at_chapter_id, fact_id),
					 entity_type_reveals(entity_type_id, entity_subtype_id, revealed_at_chapter_id, fact_id)`
				)
				.order('created_at', { referencedTable: 'entity_names' })
				.is('merged_into_entity_id', null)
				.order('created_at')
				.order('id')
				.range(from, to)
		),
		allRows((from, to) =>
			supabase
				.from('facts')
				.select(
					`id, entity_id, kind_id, related_entity_id, relationship_type_id, body, value_number,
					 value_text, quantity, revealed_at_chapter_id, sequence, parent_fact_id,
					 supersedes_fact_id, created_at, fact_tags(tag_id)`
				)
				.order('created_at')
				.order('id')
				.range(from, to)
		),
		supabase.from('author_settings').select('current_chapter_id').maybeSingle()
	]);
	if (settings.error) throw new Error(settings.error.message);

	// Each chapter's place in the whole story, to tell which name or type is newest.
	const bookOrder = new Map(books.map((b, i) => [b.id, i]));
	const position = new Map(
		chapters.map((c) => [c.id, (bookOrder.get(c.book_id) ?? 0) * 1000 + c.sort_order])
	);

	const tagUses = new Map<string, number>();
	for (const fact of facts) {
		for (const { tag_id } of fact.fact_tags) tagUses.set(tag_id, (tagUses.get(tag_id) ?? 0) + 1);
	}

	return {
		books: books.map((b) => ({
			id: b.id,
			// A side work without a number goes by its title.
			label: b.number === null ? b.title : `Book ${b.number}`,
			title: b.title,
			isReleased: b.is_released
		})),
		chapters: chapters.map((c) => ({
			id: c.id,
			bookId: c.book_id,
			sortOrder: c.sort_order,
			label: c.label
		})),
		entityTypes: entityTypes.map((t) => ({
			id: t.id,
			name: t.name,
			comesInMultiples: t.comes_in_multiples
		})),
		entitySubtypes: entitySubtypes.map((s) => ({
			id: s.id,
			typeId: s.entity_type_id,
			name: s.name
		})),
		nameTypes: nameTypes.map((n) => ({ id: n.id, name: n.name, isMainName: n.is_main_name })),
		relationshipTypes: relationshipTypes.map((r) => ({
			id: r.id,
			name: r.name,
			inverseName: r.inverse_name,
			isSymmetric: r.is_symmetric
		})),
		kinds: kinds.map((k) => ({
			id: k.id,
			name: k.name,
			description: k.description ?? '',
			valueType: k.value_type as Kind['valueType'],
			valueRequired: k.value_required,
			needsRelatedEntity: k.needs_related_entity,
			needsRelationshipType: k.needs_relationship_type,
			changesEntityType: k.changes_entity_type,
			addsName: k.adds_name,
			hasQuantity: k.has_quantity,
			textTemplate: k.text_template,
			subjectTypeIds: k.kind_entity_types.map((row) => row.entity_type_id),
			aboutTypeIds: k.kind_related_entity_types.map((row) => row.entity_type_id)
		})),
		tags: tags.map((t) => ({ id: t.id, name: t.name, uses: tagUses.get(t.id) ?? 0 })),
		entities: entities.map((e) => toEntity(e, position)),
		names: entities.flatMap((e) =>
			e.entity_names.map((n) => ({
				id: n.id,
				entityId: e.id,
				name: n.name,
				nameTypeId: n.name_type_id,
				chapterId: n.revealed_at_chapter_id,
				isDisplay: n.is_display_name,
				factId: n.fact_id
			}))
		),
		typeReveals: entities.flatMap((e) =>
			e.entity_type_reveals.map((t) => ({
				entityId: e.id,
				typeId: t.entity_type_id,
				subtypeId: t.entity_subtype_id,
				chapterId: t.revealed_at_chapter_id,
				factId: t.fact_id
			}))
		),
		facts: facts.map((f) => ({
			id: f.id,
			chapterId: f.revealed_at_chapter_id,
			sequence: f.sequence,
			entityId: f.entity_id,
			kindId: f.kind_id,
			relatedEntityId: f.related_entity_id,
			relationshipTypeId: f.relationship_type_id,
			body: f.body,
			valueNumber: f.value_number,
			valueText: f.value_text,
			quantity: f.quantity,
			tagIds: f.fact_tags.map((row) => row.tag_id),
			parentFactId: f.parent_fact_id,
			supersedesFactId: f.supersedes_fact_id
		})),
		useOrder: useOrder(entities, facts),
		currentChapterId: settings.data?.current_chapter_id ?? null
	};
}

type EntityRow = {
	id: string;
	internal_name: string | null;
	notes: string | null;
	entity_names: { name: string; is_display_name: boolean; revealed_at_chapter_id: string }[];
	entity_type_reveals: {
		entity_type_id: string;
		entity_subtype_id: string | null;
		revealed_at_chapter_id: string;
	}[];
};

/**
 * Boils an entity's names and types down to what the form shows: its display
 * name (or else its newest), and its newest type.
 */
export function toEntity(row: EntityRow, position: Map<string, number>): Entity {
	const oldestFirst = <T extends { revealed_at_chapter_id: string }>(list: T[]) =>
		[...list].sort(
			(a, b) =>
				(position.get(a.revealed_at_chapter_id) ?? 0) -
				(position.get(b.revealed_at_chapter_id) ?? 0)
		);
	const names = oldestFirst(row.entity_names);
	const type = oldestFirst(row.entity_type_reveals).at(-1);
	return {
		id: row.id,
		name: (names.find((n) => n.is_display_name) ?? names.at(-1))?.name ?? '(unnamed)',
		typeId: type?.entity_type_id ?? '',
		subtypeId: type?.entity_subtype_id ?? null,
		typeChapterId: type?.revealed_at_chapter_id,
		firstChapterId: names[0]?.revealed_at_chapter_id,
		internalName: row.internal_name ?? undefined,
		notes: row.notes ?? undefined
	};
}

/** Subject ids, least recently used first: by when each was added or last in a fact. */
export function useOrder(
	entities: { id: string; created_at: string }[],
	facts: { entity_id: string; related_entity_id: string | null; created_at: string }[]
): string[] {
	const uses = [
		...entities.map((e) => ({ id: e.id, at: Date.parse(e.created_at) })),
		// The subject goes after the About, so it ends up as the more recent.
		...facts.flatMap((f) => {
			const at = Date.parse(f.created_at);
			return [
				...(f.related_entity_id ? [{ id: f.related_entity_id, at }] : []),
				{ id: f.entity_id, at }
			];
		})
	].sort((a, b) => a.at - b.at);
	// Keep each subject's last use: walk from the newest, skipping repeats.
	return [...new Set(uses.reverse().map((use) => use.id))].reverse();
}

// Plain words for the database's most likely objections, by its error code.
const PROBLEMS: Record<string, string> = {
	'23503': 'Something it points at no longer exists.',
	'23505': 'Something with the same name or place already exists.',
	'42501': 'This account isn’t allowed to save.'
};

// Answers that mean "not now" rather than "no": no connection (0), sign-in
// being renewed (401), functions not ready yet (404), too slow or too busy
// (408, 429). Server errors (500 and up) count too.
const TRY_LATER = [0, 401, 404, 408, 429];

/** Sends one save by calling its database function. */
export function createSender(supabase: Supabase): Send {
	return async (job) => {
		// Renews the sign-in first if it has expired.
		const { data, error: authError } = await supabase.auth.getSession();
		if (!data.session) {
			return { status: isAuthRetryableFetchError(authError) ? 'offline' : 'signed-out' };
		}

		const {
			data: id,
			error,
			status
		} = await supabase.rpc(job.fn, job.args as never).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
		if (!error) return { status: 'saved', id: id as string | null };
		if (TRY_LATER.includes(status) || status >= 500) return { status: 'offline' };
		return { status: 'refused', message: PROBLEMS[error.code] ?? error.message };
	};
}
