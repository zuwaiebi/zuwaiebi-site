// ナイト呪文探索ツール(knights.html)が使う画像の一覧 data/knights/knights_list.js を作り直す。
// 静的配信ではページからフォルダの中身を見られないため、一覧をファイルにしておく。
// data/knights/ に画像を足したり消したりしたら実行する(website/ で):
//   node contents/cube/tools/build_knights_list.mjs
import { readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'knights');
const IMAGE = /\.(png|jpe?g|webp|gif|avif)$/i;

const files = readdirSync(dir)
    .filter((name) => IMAGE.test(name))
    .sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));

const body = '// 自動生成(contents/cube/tools/build_knights_list.mjs)。手で編集しない。\n'
    + 'window.KNIGHTS_LIST = ' + JSON.stringify(files, null, 4) + ';\n';
writeFileSync(join(dir, 'knights_list.js'), body);
console.log(`${files.length}枚の画像を data/knights/knights_list.js に書き出しました`);
