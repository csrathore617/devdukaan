// The Android app must not load the website's ad script.
import { readFileSync, writeFileSync } from 'node:fs';

const file = 'dist/index.html';
const html = readFileSync(file, 'utf8').replace(/<script[^>]*adsbygoogle[^>]*><\/script>\s*/g, '');
if (html.includes('adsbygoogle')) throw new Error('The ad script is still in dist/index.html.');
writeFileSync(file, html);
