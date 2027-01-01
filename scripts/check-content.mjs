import fs from 'node:fs';
import path from 'node:path';

const CMS_ROOT = path.resolve(process.cwd(), 'src/data/cms');
const LOCALES = ['en', 'zh-cn', 'ja', 'ar', 'es', 'vi'];

let filesChecked = 0;
const errors = [];

function checkUrls(node, filePath) {
  if (typeof node === 'string') {
    if (node.includes('admin.glorisauto.com/uploads/')) {
      errors.push(`${filePath}: still references admin.glorisauto.com/uploads/`);
    }
    if (node.startsWith('/uploads/')) {
      errors.push(`${filePath}: still contains relative /uploads/ path (${node})`);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) checkUrls(item, filePath);
    return;
  }
  if (node && typeof node === 'object') {
    for (const v of Object.values(node)) checkUrls(v, filePath);
  }
}

if (!fs.existsSync(CMS_ROOT)) {
  console.error(`[check-content] Missing directory: ${CMS_ROOT}`);
  process.exit(1);
}

for (const collection of fs.readdirSync(CMS_ROOT).sort()) {
  const dir = path.join(CMS_ROOT, collection);
  if (!fs.statSync(dir).isDirectory()) continue;

  for (const locale of LOCALES) {
    const filePath = path.join(dir, `${locale}.json`);
    if (!fs.existsSync(filePath)) {
      errors.push(`Missing locale file: ${collection}/${locale}.json`);
      continue;
    }
    try {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      checkUrls(data, `${collection}/${locale}.json`);
      filesChecked++;
    } catch (err) {
      errors.push(`Invalid JSON in ${collection}/${locale}.json: ${err.message}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`[check-content] FAILED (${errors.length} issues):`);
  for (const e of errors.slice(0, 30)) console.error('  -', e);
  process.exit(1);
}

console.log(`[check-content] OK — ${filesChecked} JSON files verified across 6 locales, 0 non-R2 media URLs.`);
