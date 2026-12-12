import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const sourceRoot = 'nodes';
const distRoot = 'dist/nodes';

function copyAssets(dir) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			copyAssets(fullPath);
		} else if (
			entry.isFile() &&
			(entry.name.endsWith('.svg') || entry.name.endsWith('.node.json'))
		) {
			const targetPath = join(distRoot, relative(sourceRoot, fullPath));
			mkdirSync(dirname(targetPath), { recursive: true });
			copyFileSync(fullPath, targetPath);
		}
	}
}

copyAssets(sourceRoot);
