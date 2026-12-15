/**
 * Copies the sample household into the data folder so the app has something to show.
 *
 *   npm run sample             refuses if a record is already there
 *   npm run sample -- --force  replaces it
 */
import {copyFile, mkdir, stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const dataDir = path.resolve(process.env.LIFESILO_DATA ?? path.join(root, 'data'));
const target = path.join(dataDir, 'household.json');

if ((await stat(target).catch(() => null)) && !process.argv.includes('--force')) {
  console.error(`${target} already exists. Run \`npm run sample -- --force\` to replace it.`);
  process.exit(1);
}
await mkdir(dataDir, {recursive: true});
await copyFile(path.join(root, 'fixtures/household.json'), target);
console.log(`Sample household written to ${target}.`);
