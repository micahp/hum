// Resolve a next-line request without changing the user's draft.
// Empty selected row: fill it. Written row: continue immediately after it,
// using a virtual empty row if the next row already contains text or is absent.
export function continuationTarget(lines, active) {
    if (!Array.isArray(lines) || !Number.isInteger(active) || active < 0 || active >= lines.length) throw new Error('Select a lyric line first.');
    if (lines.length > 64) throw new Error('This draft exceeds 64 lines. Your text is preserved; remove lines before continuing.');
    const slot = String(lines[active]).trim() ? active + 1 : active;
    const insert = slot === lines.length || Boolean(String(lines[slot]).trim());
    if (insert && lines.length >= 64) throw new Error('This draft has 64 lines. Remove a line before continuing.');
    const draft = [...lines];
    if (insert) draft.splice(slot, 0, '');
    const context = draft.slice(0, slot).filter((line) => String(line).trim());
    const source = context.at(-1) || '';
    const anchor = (source.toLowerCase().match(/[a-z']+/g) || []).at(-1) || '';
    return { slot, insert, draft, source, anchor };
}
