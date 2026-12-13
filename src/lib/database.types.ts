export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
	// Allows to automatically instantiate createClient with right options
	// instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
	__InternalSupabase: {
		PostgrestVersion: '17.1';
	};
	public: {
		Tables: {
			admins: {
				Row: {
					created_at: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					user_id: string;
				};
				Update: {
					created_at?: string;
					user_id?: string;
				};
				Relationships: [];
			};
			audit_log: {
				Row: {
					change_group_id: string;
					changed_by: string | null;
					created_at: string;
					id: number;
					old_row: Json | null;
					operation: string;
					row_id: string | null;
					table_name: string;
				};
				ComputedFields: never;
				Insert: {
					change_group_id: string;
					changed_by?: string | null;
					created_at?: string;
					id?: never;
					old_row?: Json | null;
					operation: string;
					row_id?: string | null;
					table_name: string;
				};
				Update: {
					change_group_id?: string;
					changed_by?: string | null;
					created_at?: string;
					id?: never;
					old_row?: Json | null;
					operation?: string;
					row_id?: string | null;
					table_name?: string;
				};
				Relationships: [];
			};
			author_settings: {
				Row: {
					created_at: string;
					current_chapter_id: string | null;
					updated_at: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					current_chapter_id?: string | null;
					updated_at?: string;
					user_id: string;
				};
				Update: {
					created_at?: string;
					current_chapter_id?: string | null;
					updated_at?: string;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'author_settings_current_chapter_id_fkey';
						columns: ['current_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapter_positions';
						referencedColumns: ['chapter_id'];
					},
					{
						foreignKeyName: 'author_settings_current_chapter_id_fkey';
						columns: ['current_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapters';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'author_settings_user_id_fkey';
						columns: ['user_id'];
						isOneToOne: true;
						referencedRelation: 'admins';
						referencedColumns: ['user_id'];
					}
				];
			};
			books: {
				Row: {
					created_at: string;
					id: string;
					is_released: boolean;
					is_side_story: boolean;
					number: number | null;
					reading_order: number;
					series_id: string;
					title: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					is_released?: boolean;
					is_side_story?: boolean;
					number?: number | null;
					reading_order: number;
					series_id: string;
					title: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					is_released?: boolean;
					is_side_story?: boolean;
					number?: number | null;
					reading_order?: number;
					series_id?: string;
					title?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'books_series_id_fkey';
						columns: ['series_id'];
						isOneToOne: false;
						referencedRelation: 'series';
						referencedColumns: ['id'];
					}
				];
			};
			chapters: {
				Row: {
					book_id: string;
					created_at: string;
					id: string;
					label: string;
					sort_order: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					book_id: string;
					created_at?: string;
					id?: string;
					label: string;
					sort_order: number;
					updated_at?: string;
				};
				Update: {
					book_id?: string;
					created_at?: string;
					id?: string;
					label?: string;
					sort_order?: number;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'chapters_book_id_fkey';
						columns: ['book_id'];
						isOneToOne: false;
						referencedRelation: 'books';
						referencedColumns: ['id'];
					}
				];
			};
			entities: {
				Row: {
					created_at: string;
					id: string;
					internal_name: string | null;
					merged_into_entity_id: string | null;
					notes: string | null;
					series_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					internal_name?: string | null;
					merged_into_entity_id?: string | null;
					notes?: string | null;
					series_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					internal_name?: string | null;
					merged_into_entity_id?: string | null;
					notes?: string | null;
					series_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'entities_merged_into_entity_id_fkey';
						columns: ['merged_into_entity_id'];
						isOneToOne: false;
						referencedRelation: 'entities';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entities_series_id_fkey';
						columns: ['series_id'];
						isOneToOne: false;
						referencedRelation: 'series';
						referencedColumns: ['id'];
					}
				];
			};
			entity_names: {
				Row: {
					created_at: string;
					entity_id: string;
					fact_id: string | null;
					id: string;
					is_display_name: boolean;
					name: string;
					name_type_id: string;
					revealed_at_chapter_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					entity_id: string;
					fact_id?: string | null;
					id?: string;
					is_display_name?: boolean;
					name: string;
					name_type_id: string;
					revealed_at_chapter_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					entity_id?: string;
					fact_id?: string | null;
					id?: string;
					is_display_name?: boolean;
					name?: string;
					name_type_id?: string;
					revealed_at_chapter_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'entity_names_entity_id_fkey';
						columns: ['entity_id'];
						isOneToOne: false;
						referencedRelation: 'entities';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entity_names_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: true;
						referencedRelation: 'fact_issues';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'entity_names_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: true;
						referencedRelation: 'fact_texts';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'entity_names_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: true;
						referencedRelation: 'facts';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entity_names_name_type_id_fkey';
						columns: ['name_type_id'];
						isOneToOne: false;
						referencedRelation: 'name_types';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entity_names_revealed_at_chapter_id_fkey';
						columns: ['revealed_at_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapter_positions';
						referencedColumns: ['chapter_id'];
					},
					{
						foreignKeyName: 'entity_names_revealed_at_chapter_id_fkey';
						columns: ['revealed_at_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapters';
						referencedColumns: ['id'];
					}
				];
			};
			entity_subtypes: {
				Row: {
					created_at: string;
					description: string | null;
					entity_type_id: string;
					id: string;
					name: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					description?: string | null;
					entity_type_id: string;
					id?: string;
					name: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					description?: string | null;
					entity_type_id?: string;
					id?: string;
					name?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'entity_subtypes_entity_type_id_fkey';
						columns: ['entity_type_id'];
						isOneToOne: false;
						referencedRelation: 'entity_types';
						referencedColumns: ['id'];
					}
				];
			};
			entity_type_reveals: {
				Row: {
					created_at: string;
					entity_id: string;
					entity_subtype_id: string | null;
					entity_type_id: string;
					fact_id: string | null;
					id: string;
					revealed_at_chapter_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					entity_id: string;
					entity_subtype_id?: string | null;
					entity_type_id: string;
					fact_id?: string | null;
					id?: string;
					revealed_at_chapter_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					entity_id?: string;
					entity_subtype_id?: string | null;
					entity_type_id?: string;
					fact_id?: string | null;
					id?: string;
					revealed_at_chapter_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'entity_type_reveals_entity_id_fkey';
						columns: ['entity_id'];
						isOneToOne: false;
						referencedRelation: 'entities';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entity_type_reveals_entity_type_id_fkey';
						columns: ['entity_type_id'];
						isOneToOne: false;
						referencedRelation: 'entity_types';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entity_type_reveals_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: true;
						referencedRelation: 'fact_issues';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'entity_type_reveals_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: true;
						referencedRelation: 'fact_texts';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'entity_type_reveals_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: true;
						referencedRelation: 'facts';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entity_type_reveals_revealed_at_chapter_id_fkey';
						columns: ['revealed_at_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapter_positions';
						referencedColumns: ['chapter_id'];
					},
					{
						foreignKeyName: 'entity_type_reveals_revealed_at_chapter_id_fkey';
						columns: ['revealed_at_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapters';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entity_type_reveals_subtype_fkey';
						columns: ['entity_subtype_id', 'entity_type_id'];
						isOneToOne: false;
						referencedRelation: 'entity_subtypes';
						referencedColumns: ['id', 'entity_type_id'];
					}
				];
			};
			entity_types: {
				Row: {
					comes_in_multiples: boolean;
					created_at: string;
					description: string | null;
					id: string;
					name: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					comes_in_multiples?: boolean;
					created_at?: string;
					description?: string | null;
					id?: string;
					name: string;
					updated_at?: string;
				};
				Update: {
					comes_in_multiples?: boolean;
					created_at?: string;
					description?: string | null;
					id?: string;
					name?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			fact_tags: {
				Row: {
					created_at: string;
					fact_id: string;
					id: string;
					tag_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					fact_id: string;
					id?: string;
					tag_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					fact_id?: string;
					id?: string;
					tag_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'fact_tags_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: false;
						referencedRelation: 'fact_issues';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'fact_tags_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: false;
						referencedRelation: 'fact_texts';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'fact_tags_fact_id_fkey';
						columns: ['fact_id'];
						isOneToOne: false;
						referencedRelation: 'facts';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'fact_tags_tag_id_fkey';
						columns: ['tag_id'];
						isOneToOne: false;
						referencedRelation: 'tags';
						referencedColumns: ['id'];
					}
				];
			};
			facts: {
				Row: {
					body: string | null;
					created_at: string;
					entity_id: string;
					id: string;
					kind_id: string;
					parent_fact_id: string | null;
					quantity: number | null;
					related_entity_id: string | null;
					relationship_type_id: string | null;
					revealed_at_chapter_id: string;
					sequence: number;
					supersedes_fact_id: string | null;
					updated_at: string;
					value_number: number | null;
					value_text: string | null;
				};
				ComputedFields: never;
				Insert: {
					body?: string | null;
					created_at?: string;
					entity_id: string;
					id?: string;
					kind_id: string;
					parent_fact_id?: string | null;
					quantity?: number | null;
					related_entity_id?: string | null;
					relationship_type_id?: string | null;
					revealed_at_chapter_id: string;
					sequence: number;
					supersedes_fact_id?: string | null;
					updated_at?: string;
					value_number?: number | null;
					value_text?: string | null;
				};
				Update: {
					body?: string | null;
					created_at?: string;
					entity_id?: string;
					id?: string;
					kind_id?: string;
					parent_fact_id?: string | null;
					quantity?: number | null;
					related_entity_id?: string | null;
					relationship_type_id?: string | null;
					revealed_at_chapter_id?: string;
					sequence?: number;
					supersedes_fact_id?: string | null;
					updated_at?: string;
					value_number?: number | null;
					value_text?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: 'facts_entity_id_fkey';
						columns: ['entity_id'];
						isOneToOne: false;
						referencedRelation: 'entities';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'facts_kind_id_fkey';
						columns: ['kind_id'];
						isOneToOne: false;
						referencedRelation: 'kinds';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'facts_parent_fact_id_fkey';
						columns: ['parent_fact_id'];
						isOneToOne: false;
						referencedRelation: 'fact_issues';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'facts_parent_fact_id_fkey';
						columns: ['parent_fact_id'];
						isOneToOne: false;
						referencedRelation: 'fact_texts';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'facts_parent_fact_id_fkey';
						columns: ['parent_fact_id'];
						isOneToOne: false;
						referencedRelation: 'facts';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'facts_related_entity_id_fkey';
						columns: ['related_entity_id'];
						isOneToOne: false;
						referencedRelation: 'entities';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'facts_relationship_type_id_fkey';
						columns: ['relationship_type_id'];
						isOneToOne: false;
						referencedRelation: 'relationship_types';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'facts_revealed_at_chapter_id_fkey';
						columns: ['revealed_at_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapter_positions';
						referencedColumns: ['chapter_id'];
					},
					{
						foreignKeyName: 'facts_revealed_at_chapter_id_fkey';
						columns: ['revealed_at_chapter_id'];
						isOneToOne: false;
						referencedRelation: 'chapters';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'facts_supersedes_fact_id_fkey';
						columns: ['supersedes_fact_id'];
						isOneToOne: false;
						referencedRelation: 'fact_issues';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'facts_supersedes_fact_id_fkey';
						columns: ['supersedes_fact_id'];
						isOneToOne: false;
						referencedRelation: 'fact_texts';
						referencedColumns: ['fact_id'];
					},
					{
						foreignKeyName: 'facts_supersedes_fact_id_fkey';
						columns: ['supersedes_fact_id'];
						isOneToOne: false;
						referencedRelation: 'facts';
						referencedColumns: ['id'];
					}
				];
			};
			kind_entity_types: {
				Row: {
					created_at: string;
					entity_type_id: string;
					id: string;
					kind_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					entity_type_id: string;
					id?: string;
					kind_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					entity_type_id?: string;
					id?: string;
					kind_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'kind_entity_types_entity_type_id_fkey';
						columns: ['entity_type_id'];
						isOneToOne: false;
						referencedRelation: 'entity_types';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'kind_entity_types_kind_id_fkey';
						columns: ['kind_id'];
						isOneToOne: false;
						referencedRelation: 'kinds';
						referencedColumns: ['id'];
					}
				];
			};
			kind_related_entity_types: {
				Row: {
					created_at: string;
					entity_type_id: string;
					id: string;
					kind_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					entity_type_id: string;
					id?: string;
					kind_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					entity_type_id?: string;
					id?: string;
					kind_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'kind_related_entity_types_entity_type_id_fkey';
						columns: ['entity_type_id'];
						isOneToOne: false;
						referencedRelation: 'entity_types';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'kind_related_entity_types_kind_id_fkey';
						columns: ['kind_id'];
						isOneToOne: false;
						referencedRelation: 'kinds';
						referencedColumns: ['id'];
					}
				];
			};
			kinds: {
				Row: {
					adds_name: boolean;
					changes_entity_type: boolean;
					created_at: string;
					description: string | null;
					has_quantity: boolean;
					id: string;
					name: string;
					needs_related_entity: boolean;
					needs_relationship_type: boolean;
					text_template: string | null;
					updated_at: string;
					value_required: boolean;
					value_type: string;
				};
				ComputedFields: never;
				Insert: {
					adds_name?: boolean;
					changes_entity_type?: boolean;
					created_at?: string;
					description?: string | null;
					has_quantity?: boolean;
					id?: string;
					name: string;
					needs_related_entity?: boolean;
					needs_relationship_type?: boolean;
					text_template?: string | null;
					updated_at?: string;
					value_required?: boolean;
					value_type?: string;
				};
				Update: {
					adds_name?: boolean;
					changes_entity_type?: boolean;
					created_at?: string;
					description?: string | null;
					has_quantity?: boolean;
					id?: string;
					name?: string;
					needs_related_entity?: boolean;
					needs_relationship_type?: boolean;
					text_template?: string | null;
					updated_at?: string;
					value_required?: boolean;
					value_type?: string;
				};
				Relationships: [];
			};
			name_types: {
				Row: {
					created_at: string;
					description: string | null;
					id: string;
					is_main_name: boolean;
					name: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					description?: string | null;
					id?: string;
					is_main_name?: boolean;
					name: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					description?: string | null;
					id?: string;
					is_main_name?: boolean;
					name?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			relationship_types: {
				Row: {
					created_at: string;
					description: string | null;
					id: string;
					inverse_name: string | null;
					is_symmetric: boolean;
					name: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					description?: string | null;
					id?: string;
					inverse_name?: string | null;
					is_symmetric?: boolean;
					name: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					description?: string | null;
					id?: string;
					inverse_name?: string | null;
					is_symmetric?: boolean;
					name?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			series: {
				Row: {
					created_at: string;
					id: string;
					slug: string;
					title: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					slug: string;
					title: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					slug?: string;
					title?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			tags: {
				Row: {
					created_at: string;
					description: string | null;
					id: string;
					name: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					description?: string | null;
					id?: string;
					name: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					description?: string | null;
					id?: string;
					name?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
		};
		Views: {
			chapter_positions: {
				Row: {
					book_id: string | null;
					book_number: number | null;
					chapter_id: string | null;
					is_released: boolean | null;
					is_side_story: boolean | null;
					label: string | null;
					position: number | null;
					reading_order: number | null;
					series_id: string | null;
					sort_order: number | null;
				};
				ComputedFields: never;
				Relationships: [
					{
						foreignKeyName: 'books_series_id_fkey';
						columns: ['series_id'];
						isOneToOne: false;
						referencedRelation: 'series';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'chapters_book_id_fkey';
						columns: ['book_id'];
						isOneToOne: false;
						referencedRelation: 'books';
						referencedColumns: ['id'];
					}
				];
			};
			fact_issues: {
				Row: {
					fact_id: string | null;
					issue: string | null;
				};
				ComputedFields: never;
				Relationships: [];
			};
			fact_texts: {
				Row: {
					fact_id: string | null;
					text: string | null;
				};
				ComputedFields: never;
				Relationships: [];
			};
		};
		Functions: {
			add_chapter: {
				Args: { p_book_id: string; p_id: string; p_label: string };
				Returns: string;
			};
			add_entity_subtype: {
				Args: { p_entity_type_id: string; p_id: string; p_name: string };
				Returns: string;
			};
			add_entity_type: {
				Args: { p_id: string; p_name: string };
				Returns: string;
			};
			add_kind: {
				Args: {
					p_entity_type_id: string;
					p_id: string;
					p_name: string;
					p_needs_related_entity: boolean;
					p_value_type: string;
				};
				Returns: string;
			};
			add_name_type: { Args: { p_id: string; p_name: string }; Returns: string };
			add_tag: { Args: { p_id: string; p_name: string }; Returns: string };
			delete_entity: { Args: { p_id: string }; Returns: string };
			delete_fact: { Args: { p_id: string }; Returns: string };
			insert_chapter: {
				Args: {
					p_after_id?: string;
					p_book_id: string;
					p_id: string;
					p_label: string;
					p_renumber?: boolean;
				};
				Returns: string;
			};
			reader_entities: {
				Args: { at_chapter: string; side_books_read?: string[] };
				Returns: {
					entity_id: string;
					entity_subtype_id: string;
					entity_subtype_name: string;
					entity_type_id: string;
					entity_type_name: string;
					name: string;
				}[];
			};
			reader_facts: {
				Args: { at_chapter: string; side_books_read?: string[] };
				Returns: {
					chapter_id: string;
					chapter_position: number;
					entity_id: string;
					fact_id: string;
					kind_id: string;
					kind_name: string;
					parent_fact_id: string;
					quantity: number;
					related_entity_id: string;
					relationship_inverse_name: string;
					relationship_name: string;
					relationship_type_id: string;
					sequence: number;
					superseded_by_fact_id: string;
					supersedes_fact_id: string;
					text: string;
					value_number: number;
					value_text: string;
				}[];
			};
			reader_names: {
				Args: { at_chapter: string; side_books_read?: string[] };
				Returns: {
					chapter_id: string;
					chapter_position: number;
					entity_id: string;
					is_main_name: boolean;
					name: string;
					name_type_name: string;
				}[];
			};
			reader_search: {
				Args: { at_chapter: string; query: string; side_books_read?: string[] };
				Returns: {
					entity_id: string;
					matched_name: string;
					name: string;
				}[];
			};
			remove_chapter: { Args: { p_id: string }; Returns: string };
			save_entity: {
				Args: {
					p_chapter_id: string;
					p_entity_subtype_id?: string;
					p_entity_type_id: string;
					p_id: string;
					p_internal_name?: string;
					p_name: string;
					p_notes?: string;
				};
				Returns: string;
			};
			save_fact: {
				Args: {
					p_body?: string;
					p_chapter_id: string;
					p_entity_id: string;
					p_id: string;
					p_kind_id: string;
					p_new_name?: string;
					p_new_name_type_id?: string;
					p_new_subtype_id?: string;
					p_new_type_id?: string;
					p_parent_fact_id?: string;
					p_quantity?: number;
					p_related_entity_id?: string;
					p_relationship_type_id?: string;
					p_tag_ids?: string[];
					p_value_number?: number;
					p_value_text?: string;
				};
				Returns: string;
			};
			set_book_released: {
				Args: { p_id: string; p_is_released: boolean };
				Returns: string;
			};
			set_current_chapter: { Args: { p_id: string }; Returns: string };
			set_kind_for_type: {
				Args: { p_entity_type_id: string; p_id: string; p_on: boolean };
				Returns: string;
			};
			update_chapter: {
				Args: {
					p_after_id?: string;
					p_id: string;
					p_label: string;
					p_renumber?: boolean;
				};
				Returns: string;
			};
			update_entity: {
				Args: {
					p_chapter_id: string;
					p_display_name_id: string;
					p_entity_subtype_id?: string;
					p_entity_type_id?: string;
					p_id: string;
					p_internal_name?: string;
					p_name: string;
					p_name_id: string;
					p_notes?: string;
				};
				Returns: string;
			};
			update_fact: {
				Args: {
					p_body?: string;
					p_chapter_id: string;
					p_entity_id: string;
					p_id: string;
					p_kind_id: string;
					p_new_name?: string;
					p_new_name_type_id?: string;
					p_new_subtype_id?: string;
					p_new_type_id?: string;
					p_parent_fact_id?: string;
					p_quantity?: number;
					p_related_entity_id?: string;
					p_relationship_type_id?: string;
					p_supersedes_fact_id?: string;
					p_tag_ids?: string[];
					p_value_number?: number;
					p_value_text?: string;
				};
				Returns: string;
			};
		};
		Enums: {
			[_ in never]: never;
		};
		CompositeTypes: {
			[_ in never]: never;
		};
	};
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
	DefaultSchemaTableNameOrOptions extends
		| keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
				DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
		: never) = never
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
			DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
			Row: infer R;
		}
		? R
		: never
	: DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
		? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
				Row: infer R;
			}
			? R
			: never
		: never;

export type TablesInsert<
	DefaultSchemaTableNameOrOptions extends
		keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
		: never) = never
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
			Insert: infer I;
		}
		? I
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
		? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
				Insert: infer I;
			}
			? I
			: never
		: never;

export type TablesUpdate<
	DefaultSchemaTableNameOrOptions extends
		keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
		: never) = never
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
			Update: infer U;
		}
		? U
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
		? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
				Update: infer U;
			}
			? U
			: never
		: never;

export type Enums<
	DefaultSchemaEnumNameOrOptions extends
		keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
	EnumName extends (DefaultSchemaEnumNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
		: never) = never
> = DefaultSchemaEnumNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
	: DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
		? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
		: never;

export type CompositeTypes<
	PublicCompositeTypeNameOrOptions extends
		keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
	CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
		: never) = never
> = PublicCompositeTypeNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
	: PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
		? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
		: never;

export const Constants = {
	public: {
		Enums: {}
	}
} as const;
