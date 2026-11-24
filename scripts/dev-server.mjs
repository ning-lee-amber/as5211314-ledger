// Starts the local dev server from the ledger folder (used by the editor's preview launcher).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = process.argv[2] || '8796';
const child = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'pages', 'dev', '--port', port], {
  cwd: root,
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
