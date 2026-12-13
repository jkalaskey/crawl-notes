// Makes the random IDs (UUIDs) that new rows and waiting saves are given.
//
// Browsers have this built in as crypto.randomUUID(), but only on https://
// and localhost. A phone opening the dev server at http://192.168.… doesn't
// get it. crypto.getRandomValues() works everywhere and is just as random, so
// the ID is built from that.

/** A new random ID, like "3f2b8c1e-9d4a-4e6b-8a57-0c1d2e3f4a5b". */
export function newId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	// Two fixed marks every random UUID carries: its version (4) and its layout.
	bytes[6] = (bytes[6] & 0x0f) | 0x40;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	// Each byte as two hex digits, then the dashes.
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
