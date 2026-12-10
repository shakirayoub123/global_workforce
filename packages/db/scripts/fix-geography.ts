// drizzle-kit quotes column types it doesn't know, so PostGIS `geography(Point, 4326)`
// comes out as "geography(Point, 4326)", which Postgres reads as a type name and rejects.
// This unquotes them in every migration file. Safe to run repeatedly; runs after db:generate.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', 'drizzle');
const quoted = /"(geography\([A-Za-z]+, ?\d+\))"/g;

let changed = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
  const path = join(dir, file);
  const before = readFileSync(path, 'utf8');
  const after = before.replace(quoted, '$1');
  if (after !== before) {
    writeFileSync(path, after);
    changed++;
    console.log(`fix-geography: unquoted geography types in ${file}`);
  }
}
if (changed === 0) console.log('fix-geography: nothing to fix');
