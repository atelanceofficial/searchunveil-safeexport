// Static assets only. No upload endpoint or repository access.
import { createServer } from 'node:http';
import { studioHandler } from './scripts/serve.mjs';

const port = Number(process.env.PORT || 3000);
const host = process.argv.includes('--cloud') ? '0.0.0.0' : process.env.HOST || '127.0.0.1';
createServer(await studioHandler()).listen(port, host, () =>
  console.log('SafeExport http://' + host + ':' + port),
);
