// Writes the OpenAPI document to a file without starting the server.
// Usage: node src/scripts/export-openapi.ts <output.json>
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { app, openApiConfig } from '../app.ts';

const out = process.argv[2];
if (!out) {
  console.error('Usage: node src/scripts/export-openapi.ts <output.json>');
  process.exit(1);
}

const doc = app.getOpenAPI31Document(openApiConfig);
writeFileSync(resolve(out), JSON.stringify(doc, null, 2) + '\n');
console.log(`OpenAPI document written to ${resolve(out)}`);
