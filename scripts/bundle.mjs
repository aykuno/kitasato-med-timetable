import { createCipheriv, createDecipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = join(root, 'protected');
const local = resolve(root, '.private');
const [action] = process.argv.slice(2);
const password = process.env.TIMETABLE_PASSWORD;
const chunkSize = 64 * 1024;
const editionFile = /^timetable-(20\d{2})\.json$/;
const keyFor = salt => pbkdf2Sync(password, salt, 600_000, 32, 'sha256');

async function pack() {
  const html = await readFile(join(local, 'index.html'), 'utf8');
  const data = JSON.parse(await readFile(join(local, 'data/timetable.json'), 'utf8'));
  const yearFiles = (await readdir(join(local, 'data'))).filter(file => editionFile.test(file)).sort();
  const editions = await Promise.all(yearFiles.map(async file => {
    const edition = JSON.parse(await readFile(join(local, 'data', file), 'utf8'));
    if (edition.year !== Number(file.match(editionFile)[1]) || edition.year === data.year) {
      throw new Error('年度ファイルの名前とデータの年度を確認してください: ' + file);
    }
    return edition;
  }));
  const cafeteria = await readFile(join(local, 'data/cafeteria.json'), 'utf8').then(JSON.parse).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (cafeteria) data.cafeteria = cafeteria;
  const mapIds = new Set([data, ...editions].flatMap(edition => Object.keys(edition.maps)));
  const maps = Object.fromEntries(await Promise.all([...mapIds].map(async id =>
    [id, (await readFile(join(local, 'maps', id + '.webp'))).toString('base64')])));
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(salt), iv);
  const payload = gzipSync(JSON.stringify({ html, data, editions, maps }), { level: 9 });
  const ciphertext = Buffer.concat([cipher.update(payload), cipher.final(), cipher.getAuthTag()]);
  const versionId = createHash('sha256').update(ciphertext).digest('hex').slice(0, 16);
  const parts = [];
  await mkdir(target, { recursive: true });
  for (let offset = 0; offset < ciphertext.length; offset += chunkSize) {
    const file = versionId + '-' + parts.length + '.bin';
    await writeFile(join(target, file), ciphertext.subarray(offset, offset + chunkSize));
    parts.push(file);
  }
  await writeFile(join(target, 'manifest.json'), JSON.stringify({
    version: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), parts,
  }, null, 2) + '\n');
  console.log('作成した暗号化ファイル ' + parts.length + '個');
}

async function unpack() {
  const manifest = JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8'));
  if (manifest.version !== 1 || !manifest.parts.every(file => /^[0-9a-f]{16}-[0-9]+\.bin$/.test(file))) {
    throw new Error('暗号化データの形式が不正です');
  }
  const ciphertext = Buffer.concat(await Promise.all(manifest.parts.map(file => readFile(join(target, file)))));
  const cipher = createDecipheriv('aes-256-gcm', keyFor(Buffer.from(manifest.salt, 'base64')), Buffer.from(manifest.iv, 'base64'));
  cipher.setAuthTag(ciphertext.subarray(-16));
  const buffer = Buffer.concat([cipher.update(ciphertext.subarray(0, -16)), cipher.final()]);
  const { html, data: { cafeteria, ...data }, editions = [], maps } = JSON.parse(gunzipSync(buffer));
  if ((await readdir(local).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  })).length) throw new Error('.private を退避してから展開してください');
  await mkdir(join(local, 'maps'), { recursive: true });
  await mkdir(join(local, 'data'), { recursive: true });
  await writeFile(join(local, 'index.html'), html);
  await writeFile(join(local, 'data/timetable.json'), JSON.stringify(data, null, 2) + '\n');
  for (const edition of editions) {
    const file = `timetable-${edition.year}.json`;
    if (!editionFile.test(file)) throw new Error('年度データの形式が不正です');
    await writeFile(join(local, 'data', file), JSON.stringify(edition, null, 2) + '\n');
  }
  if (cafeteria) await writeFile(join(local, 'data/cafeteria.json'), JSON.stringify(cafeteria, null, 2) + '\n');
  for (const [id, body] of Object.entries(maps)) {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error('地図IDの形式が不正です');
    await writeFile(join(local, 'maps', id + '.webp'), Buffer.from(body, 'base64'));
  }
  console.log('.private に展開しました');
}

try {
  if (action !== 'pack' && action !== 'unpack') throw new Error('node scripts/bundle.mjs pack または unpack を指定してください');
  if (!password || password.length < 24) throw new Error('TIMETABLE_PASSWORD に24文字以上のパスワードを設定してください');
  if (action === 'pack') await pack();
  else await unpack();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
