// Verify that Agent Skill downloads are valid ZIP archives using the same
// store-only ZIP writer embedded in the browser UI.
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync('index.html', 'utf8');
const catalogMatch = html.match(/const makeAgentSkill = [\s\S]*?const AGENT_SKILLS = \[[\s\S]*?\n  \];/);
if (!catalogMatch) throw new Error('AI Skills catalog not found.');
const skills = vm.runInNewContext(`${catalogMatch[0]}; AGENT_SKILLS`);

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const anchor = '    const zipStore=entries=>{';
const start = html.indexOf(anchor);
if (start < 0) throw new Error('Browser ZIP writer not found.');
const bodyStart = html.indexOf('{', start + anchor.indexOf('=>'));
let depth = 0, end = -1;
for (let i = bodyStart; i < html.length; i++) {
  if (html[i] === '{') depth++;
  else if (html[i] === '}' && --depth === 0) { end = i + 1; break; }
}
if (end < 0) throw new Error('Could not isolate browser ZIP writer.');
const zipStore = vm.runInNewContext(`(${html.slice(start + '    const '.length, end).replace(/;$/, '')})`, {
  TextEncoder, Uint8Array, Uint32Array, DataView, Date, Math, crc32
});
function validateStoredZip(bytes, expectedEntries) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0, localCount = 0;
  const names = new Set();
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const crc = view.getUint32(offset + 14, true);
    const compressed = view.getUint32(offset + 18, true);
    const uncompressed = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
    const payload = bytes.subarray(dataStart, dataStart + compressed);
    assert.strictEqual(compressed, uncompressed, `Unexpected compression for ${name}`);
    assert.strictEqual(crc32(payload), crc, `CRC mismatch for ${name}`);
    assert(!names.has(name), `Duplicate ZIP entry: ${name}`);
    names.add(name);
    offset = dataStart + compressed;
    localCount++;
  }
  assert.strictEqual(localCount, expectedEntries.length, 'ZIP local-file count mismatch.');
  assert.strictEqual(view.getUint32(offset, true), 0x02014b50, 'ZIP central directory is missing.');
  const expected = new Set(expectedEntries);
  assert.deepStrictEqual(names, expected, 'ZIP contents do not match expected skill files.');
  let centralCount = 0;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x02014b50) {
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    offset += 46 + nameLength + extraLength + commentLength;
    centralCount++;
  }
  assert.strictEqual(centralCount, expectedEntries.length, 'ZIP central directory count mismatch.');
  assert.strictEqual(view.getUint32(offset, true), 0x06054b50, 'ZIP end-of-central-directory record is missing.');
}

const toEntries = skill => Object.entries(skill.files).map(([path, content]) => ({ name: `${skill.name}/${path}`, content }));
for (const name of ['anti-template-web-design', 'motion-graphics-art-direction']) {
  const skill = skills.find(item => item.name === name);
  assert(skill, `Missing skill ${name}`);
  const entries = toEntries(skill);
  const archive = zipStore(entries);
  validateStoredZip(archive, entries.map(entry => entry.name));
}
const allEntries = skills.flatMap(toEntries);
allEntries.push({ name: 'README-INSTALL.md', content: '# RFHT Agent Skills Collection\n' });
validateStoredZip(zipStore(allEntries), allEntries.map(entry => entry.name));
console.log(`Agent Skill ZIP tests passed: ${skills.length} skills; both new individual ZIPs and the all-skills collection have valid local records, central directories, and CRC values.`);
