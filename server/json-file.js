// Atomic JSON state writes with a previous-version backup.
import fs from 'node:fs';
import path from 'node:path';

function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* ignore */
  }
}

export function readJsonFile(file, { fallback = undefined, throwOnError = false } = {}) {
  if (!file || !fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    const backup = `${file}.bak`;
    if (fs.existsSync(backup)) {
      try {
        const recovered = JSON.parse(fs.readFileSync(backup, 'utf8'));
        // Self-heal the primary file from the good backup without touching the
        // backup itself (writeJsonFile with backup:false never reads the
        // corrupt primary into .bak).
        try {
          writeJsonFile(file, recovered, { backup: false });
        } catch (repairErr) {
          console.warn(
            `[dsh-arcgis-services-viewer] JSON 备份恢复后写回主文件失败：${file}（${repairErr?.message || repairErr}）`
          );
        }
        console.warn(`[dsh-arcgis-services-viewer] JSON 损坏，已从备份读取：${file}`);
        return recovered;
      } catch {
        /* fall through */
      }
    }
    if (throwOnError) throw err;
    console.warn(`[dsh-arcgis-services-viewer] JSON 损坏，使用默认值：${file}`);
    return fallback;
  }
}

export function writeJsonFile(file, data, { backup = true } = {}) {
  if (!file) throw new Error('缺少 JSON 文件路径');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  fs.writeFileSync(tmp, text, 'utf8');
  if (backup && fs.existsSync(file)) {
    try {
      // Only back up a valid primary file; otherwise keep the existing good
      // .bak instead of overwriting it with corrupt content.
      JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.copyFileSync(file, `${file}.bak`);
    } catch {
      /* backup failure must not block saving */
    }
  }
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch (err) {
        if (attempt === 4) {
          try {
            fs.copyFileSync(tmp, file);
            fs.rmSync(tmp, { force: true });
            return;
          } catch {
            /* fall through to throw */
          }
          throw err;
        }
        sleepSync(40 * (attempt + 1));
      }
    }
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* ignore */
    }
    throw err;
  }
}
