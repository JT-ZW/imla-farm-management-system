import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, resolve, sep } from 'node:path';

if (process.platform === 'win32') {
  // The Vercel adapter aliases function directories. Junctions work without the Windows symlink privilege.
  const symlink = fs.symlinkSync;
  const functions = resolve('.vercel/output/functions') + sep;
  fs.symlinkSync = (target, link, type) => {
    const destination = resolve(link);
    const source = resolve(dirname(destination), target);
    if (destination.startsWith(functions) && source.startsWith(functions) && fs.statSync(source).isDirectory()) {
      symlink(source, destination, 'junction');
    } else {
      symlink(target, link, type);
    }
  };
  syncBuiltinESMExports();
}

const { createBuilder } = await import('vite');
const builder = await createBuilder({ configLoader: 'native' });
await builder.buildApp();
