import { writeFile } from 'node:fs/promises';
import { openApiDocument } from './openapi.js';

const output = new URL('../openapi.json', import.meta.url);
await writeFile(output, `${JSON.stringify(openApiDocument, null, 2)}\n`, 'utf8');
console.log(`OpenAPI document written to ${output.pathname}`);
