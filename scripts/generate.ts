// Writes the engine's half of nodes/catalog.ts: a number for each kind, and names for where its settings are.
import { writeFileSync } from 'node:fs';
import { CATALOG, GROUPS, isWords, slotOf } from '../nodes/catalog.ts';

const capitals = (name: string) => name.replace(/[A-Z]/g, '_$&').toUpperCase();
const lines = [
  '//! Made by scripts/generate.ts from nodes/catalog.ts. Change that file instead.',
  '#![allow(dead_code)]',
  '',
];
CATALOG.forEach((it, i) => lines.push(`pub const ${capitals(it.kind)}: usize = ${i};`));
lines.push('', '/// The name of each kind, and how many inputs, numbers and words it has.');
lines.push(`pub const KINDS: [(&str, usize, usize, usize); ${CATALOG.length}] = [`);
for (const it of CATALOG) {
  const numbers = it.settings.filter((s) => !isWords(s)).reduce((n, s) => n + (s.kind === 'color' ? 3 : 1), 0);
  lines.push(`    ("${it.kind}", ${it.inputs.length}, ${numbers}, ${it.settings.filter(isWords).length}),`);
}
lines.push('];', '');
/** The groups of the Add menu, which are also how the engine's code is split. */
const FAMILY: Record<string, string> = { 'Points and meshes': 'Points' };
const familyOf = (group: string) => FAMILY[group] ?? group;
lines.push('/// The group of nodes that a kind belongs to. Each has its own file in `nodes/`.');
lines.push('#[derive(Clone, Copy)]', 'pub enum Family {', ...GROUPS.map((it) => `    ${familyOf(it)},`), '}');
lines.push(`pub const FAMILIES: [Family; ${CATALOG.length}] = [`);
lines.push(...CATALOG.map((it) => `    Family::${familyOf(it.group)},`), '];', '');
for (const it of CATALOG) {
  if (!it.settings.length) continue;
  lines.push(`pub mod ${it.kind.replace(/[A-Z]/g, '_$&').toLowerCase()} {`);
  for (const s of it.settings) lines.push(`    pub const ${capitals(s.key)}: usize = ${slotOf(it, s.key)};`);
  lines.push('}');
}
writeFileSync(new URL('../engine/src/kinds.rt', import.meta.url), lines.join('\n') + '\n');
