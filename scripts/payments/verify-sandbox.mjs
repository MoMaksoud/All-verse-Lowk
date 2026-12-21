import { spawn } from 'node:child_process';
import { root, sandboxEnvironment } from './sandbox-env.mjs';

const child = spawn('pnpm', [
  '--filter', '@marketplace/web', 'exec', 'vitest', 'run',
  'src/lib/server/commerce.emulator.test.ts',
  'src/lib/server/orders.rules.emulator.test.ts',
  'src/lib/server/profiles.rules.emulator.test.ts',
], {
  cwd: root,
  env: sandboxEnvironment(),
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
child.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', code => process.exit(code ?? 1));
