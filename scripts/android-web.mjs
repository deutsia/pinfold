// Builds the web app and copies it into the Android project.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
execSync('npx vite build && npx cap sync android', { cwd: root, stdio: 'inherit' });

// With a symlinked node_modules (git worktrees) Capacitor writes the link's target into this tracked file.
const file = join(root, 'android/capacitor.settings.gradle');
const text = readFileSync(file, 'utf8');
const fixed = text.replace(/new File\('[^']*?node_modules\//g, "new File('../node_modules/");
if (fixed !== text) writeFileSync(file, fixed);
