/** Imprime o OpenAPI atual em stdout: `pnpm --filter @bordo/api openapi > docs/openapi.json`. */
import { openapiDocument } from './app';

process.stdout.write(`${JSON.stringify(await openapiDocument(), null, 2)}\n`);
