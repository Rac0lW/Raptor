// Finds what syncing left behind in a library. Only reports; repairing is up to the user.

const fs = require('fs');
const path = require('path');
const { Library, CONFLICT_COPY, itemFiles, readJSON, forEachAtOnce } = require('./library.js');

// What a user edits. The other fields are bookkeeping that Eagle rewrites by itself.
const EDITED_FIELDS = ['name', 'tags', 'folders', 'star', 'annotation', 'url', 'isDeleted'];

async function examine(root) {
    const library = await Library.open(root);
    const report = { items: library.items.length, copies: [], edits: [], empty: [], noMetadata: [], noOriginal: [] };
    report.copies.push(...(await fs.promises.readdir(root)).filter((file) => CONFLICT_COPY.test(file)));

    const folders = (await fs.promises.readdir(path.join(root, 'images'))).filter((name) => name.endsWith('.info')).sort();
    await forEachAtOnce(folders, async (name) => {
        const id = name.slice(0, -5);
        const folder = library.itemFolder(id);
        const files = await fs.promises.readdir(folder).catch(() => []);
        if (files.length === 0) return report.empty.push(id);

        const copies = files.filter((file) => CONFLICT_COPY.test(file));
        report.copies.push(...copies.map((file) => path.join('images', name, file)));
        const entry = library.entries.get(id);
        if (!entry) return report.noMetadata.push(id);
        if (!itemFiles(entry.item, files).original) report.noOriginal.push({ id, name: entry.item.name });

        for (const file of copies.filter((copy) => /^metadata\b.*\.json$/.test(copy))) {
            const copy = await readJSON(path.join(folder, file)).catch(() => null);
            const fields = copy ? EDITED_FIELDS.filter((field) => comparable(copy[field]) !== comparable(entry.item[field])) : [];
            if (fields.length === 0) continue;
            report.edits.push({
                id, name: entry.item.name, file, copyIsNewer: copy.lastModified > entry.item.lastModified,
                changes: fields.map((field) => ({ field, current: entry.item[field], copy: copy[field] })),
            });
        }
    });
    return report;
}

/** The same text for values that mean the same: tags in another order, or a rating of 0 and none. */
function comparable(value) {
    return JSON.stringify(Array.isArray(value) ? [...value].sort() : value || '');
}

function describe(report) {
    const lines = [`${report.items} items outside the trash`, `${report.copies.length} conflict copies left by syncing`];
    const list = (title, entries) => lines.push(`${entries.length} ${title}`, ...entries.map((entry) => `  ${entry}`));
    list('conflict copies differ from the current item in something you edit', report.edits.map((edit) => [
        `${edit.id}  ${edit.name}${edit.copyIsNewer ? '  (the copy is newer)' : ''}`,
        `    ${edit.file}`,
        ...edit.changes.map(({ field, current, copy }) => `    ${field}: now ${show(current)}, copy ${show(copy)}`),
    ].join('\n')));
    list('items without readable metadata', report.noMetadata);
    list('items without their original file', report.noOriginal.map(({ id, name }) => `${id}  ${name}`));
    lines.push(`${report.empty.length} empty item folders`);
    return lines.join('\n');
}

function show(value) {
    return value === undefined ? 'none' : JSON.stringify(value);
}

module.exports = { examine, describe };
