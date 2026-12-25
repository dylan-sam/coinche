import { copyFile, mkdir } from 'node:fs/promises';
import { DECK } from '../web/rules.js';

const source = new URL('../', import.meta.url);
const write = new URL('build/pages/', source);
await mkdir(new URL('assets/cards/', write), { recursive: true });

// Publish only the browser entry point and its dependencies. Godot sources,
// local archives, test files, and unused card backs need no public URL.
const paths = ['index.html', 'style.css', 'rules.js', 'app.js', 'link.js', 'invitations.js'];
await Promise.all([
  ...paths.map(path => copyFile(new URL('web/' + path, source), new URL(path, write))),
  ...DECK.map(card => {
    const path = 'assets/cards/' + card + '.png';
    return copyFile(new URL(path, source), new URL(path, write));
  }),
]);
