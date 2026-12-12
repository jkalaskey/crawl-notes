// Builds a fact's sentence from its Kind's template, the same way the
// database does (private.fact_text in the fact_templates_and_groups
// migration). The form uses it for the live preview, so what Justin sees
// before saving matches what the database will show afterwards.

export type TemplateInput = {
	template: string | null;
	body: string | null;
	valueNumber: number | null;
	valueText: string | null;
	aboutName: string | null;
	relationshipName: string | null;
	previousNumber: number | null; // the last value for the same subject, Kind and About
	quantity: number | null;
};

export function changeWord(value: number | null, previous: number | null): string {
	if (value === null || previous === null) return 'is';
	if (value > previous) return 'raises to';
	if (value < previous) return 'lowers to';
	return 'stays at';
}

export function factText(input: TemplateInput): string | null {
	// Typed text always wins over the template.
	if (input.body !== null && input.body.trim() !== '') return input.body;
	if (input.template === null) return null;

	// String(10) is "10" and String(10.5) is "10.5": no trailing zeros, like trim_scale.
	const value = input.valueNumber !== null ? String(input.valueNumber) : (input.valueText ?? '');

	// Only shown for more than one: "[Item A] ×5", but plain "[Item A]" for one.
	const quantity = input.quantity !== null && input.quantity > 1 ? `×${input.quantity}` : '';

	// Same order as the database: {value} goes last, so a typed value
	// containing "{about}" isn't treated as a placeholder.
	return input.template
		.replaceAll('{change}', changeWord(input.valueNumber, input.previousNumber))
		.replaceAll('{quantity}', quantity)
		.replaceAll('{relationship}', input.relationshipName ?? '')
		.replaceAll('{about}', input.aboutName ?? '(unnamed)')
		.replaceAll('{value}', value)
		.replace(/\s+/g, ' ')
		.trim();
}
