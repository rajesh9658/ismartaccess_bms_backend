import { scanDirectory, LayerViolation } from './check-prisma-layering';
import path from 'path';
import fs from 'fs';

const srcDir = path.resolve(__dirname, '../../src');
const violations = scanDirectory(srcDir);

const byFile = new Map<string, LayerViolation[]>();
for (const v of violations) {
  const rel = path.relative(path.resolve(__dirname, '../..'), v.file).replace(/\\/g, '/');
  if (!byFile.has(rel)) byFile.set(rel, []);
  byFile.get(rel)!.push(v);
}

let out = `TOTAL_VIOLATIONS=${violations.length}\nTOTAL_FILES=${byFile.size}\n\n`;

for (const [file, list] of byFile.entries()) {
  out += `FILE: ${file} (${list.length} violations)\n`;
  for (const v of list) {
    out += `  Line ${v.line} [${v.rule}]: ${v.snippet}\n`;
  }
  out += '\n';
}

fs.writeFileSync(path.resolve(__dirname, 'raw_violations.txt'), out, 'utf-8');
console.log(`Saved report with ${violations.length} violations across ${byFile.size} files.`);
