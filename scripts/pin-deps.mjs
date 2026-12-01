// Replaces each dependency's range ("latest", "^11.2.0", …) in package.json with the exact
// version npm installed, so a judge's or teammate's install matches the one you tested.
// Run after `npm install`:  npm run pin
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath handles Windows drive letters and spaces in the path ("Commitment Graph").
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
const changes = [];

for (const field of ['dependencies', 'devDependencies']) {
  for (const [name, range] of Object.entries(pkg[field] || {})) {
    const installed = path.join(root, 'node_modules', ...name.split('/'), 'package.json');
    if (!fs.existsSync(installed)) {
      console.warn(`${name}: not installed (run npm install first); left as ${range}`);
      continue;
    }
    const { version } = JSON.parse(fs.readFileSync(installed, 'utf8'));
    if (range !== version) {
      pkg[field][name] = version;
      changes.push(`${name}: ${range} -> ${version}`);
    }
  }
}

const react = pkg.dependencies?.['@forge/react'];
if (react && /^\d+\.\d+\.\d+$/.test(react)) {
  const [maj, min] = react.split('.').map(Number);
  if (maj < 11 || (maj === 11 && min < 2)) {
    console.error(`@forge/react ${react} is older than 11.2.0, which LineChart needs. Run: npm install @forge/react@latest`);
    process.exitCode = 1;
  }
}

fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
console.log(changes.length ? `Pinned:\n  ${changes.join('\n  ')}` : 'Already pinned.');
