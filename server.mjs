// Shows the finished page on this computer. There is no upload address and no access to any other file.
import { createServer } from 'node:http';
import { appHandler } from './scripts/serve.mjs';

const port = Number(process.env.PORT || 3000);
const host = process.argv.includes('--cloud') ? '0.0.0.0' : process.env.HOST || '127.0.0.1';
createServer(await appHandler()).listen(port, host, () => console.log('Nihandar http://' + host + ':' + port));
