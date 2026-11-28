const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Write to a private temporary file, flush, then rename so readers never see a partial file.
async function writeFileAtomic(filename, contents) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await fs.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
    const handle = await fs.open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(contents);
      await handle.sync();
    } finally { await handle.close(); }
    await fs.rename(temporary, filename);
  } finally { await fs.unlink(temporary).catch(() => {}); }
}
module.exports = { writeFileAtomic };
