/**
 * public/js/app.js の CSV ダウンロード処理（handleExportIncentiveCsv / saveCsvFile）のテスト。
 * app.js はブラウザ用スクリプトのため require できない。ソースから関数本体を取り出し、
 * スタブ化した window / document / URL の中で実行して検証する。
 */
const fs = require('fs');
const path = require('path');

const APP_JS = path.resolve(__dirname, '../../public/js/app.js');
const source = fs.readFileSync(APP_JS, 'utf8');

/**
 * 指定名の関数宣言の本体（先頭から対応する閉じ波括弧まで）を取り出す
 */
function extractFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name} が app.js に見つかりません`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`${name} の閉じ括弧が見つかりません`);
}

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/**
 * Buffer の有効範囲だけを ArrayBuffer にする（Buffer は共有プールを指すことがあるため .buffer 直接は使わない）
 */
function toArrayBuffer(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/**
 * saveCsvFile を、渡した window / document / URL のスタブで実行できる形で取り出す
 */
function loadSaveCsvFile({ window, document, URL }) {
  // extractFunction は "function" から切り出すため、async を付け直して式として返す
  const body = `async ${extractFunction('saveCsvFile')}`;
  return new Function('window', 'document', 'URL', `return (${body});`)(window, document, URL);
}

function createDomStubs() {
  const created = { clicked: false };
  const document = {
    body: { appendChild() {}, removeChild() {} },
    createElement() {
      return { click() { created.clicked = true; } };
    },
  };
  const urlStub = {
    blob: null,
    createObjectURL(blob) { this.blob = blob; return 'blob:test'; },
    revokeObjectURL() {},
  };
  return { document, urlStub, created };
}

describe('app.js CSV ダウンロード処理', () => {
  test('UT-01: handleExportIncentiveCsv はレスポンスをバイト列（arrayBuffer）で受け取ること', () => {
    const handler = extractFunction('handleExportIncentiveCsv');
    expect(handler).toMatch(/res\.arrayBuffer\(\)/);
  });

  test('UT-02: handleExportIncentiveCsv は res.text() を使わないこと（BOM が消える経路の禁止）', () => {
    const handler = extractFunction('handleExportIncentiveCsv');
    expect(handler).not.toMatch(/res\.text\(\)/);
  });

  test('UT-03: 従来のダウンロード経路で、保存される Blob の先頭が BOM（EF BB BF）であること', async () => {
    const { document, urlStub } = createDomStubs();
    const saveCsvFile = loadSaveCsvFile({ window: {}, document, URL: urlStub });

    const csvBytes = Buffer.concat([BOM, Buffer.from('"A","B"\n"1","2"\n', 'utf8')]);
    await saveCsvFile(toArrayBuffer(csvBytes), 'test.csv');

    const saved = Buffer.from(await urlStub.blob.arrayBuffer());
    expect(saved.subarray(0, 3)).toEqual(BOM);
  });

  test('UT-04: showSaveFilePicker 経路でも、書き込まれる Blob の先頭が BOM であること', async () => {
    const { document, urlStub } = createDomStubs();
    let written = null;
    const win = {
      showSaveFilePicker: async () => ({
        createWritable: async () => ({
          write: async (blob) => { written = blob; },
          close: async () => {},
        }),
      }),
    };
    const saveCsvFile = loadSaveCsvFile({ window: win, document, URL: urlStub });

    const csvBytes = Buffer.concat([BOM, Buffer.from('"日本語"\n', 'utf8')]);
    await saveCsvFile(toArrayBuffer(csvBytes), 'test.csv');

    const saved = Buffer.from(await written.arrayBuffer());
    expect(saved.subarray(0, 3)).toEqual(BOM);
    expect(urlStub.blob).toBeNull(); // ファイルピッカー経路では従来のダウンロードは使わない
  });

  test('UT-05: サーバーから受け取ったバイト列を変換せず、BOM を二重に付けないこと', async () => {
    const { document, urlStub } = createDomStubs();
    const saveCsvFile = loadSaveCsvFile({ window: {}, document, URL: urlStub });

    const csvBytes = Buffer.concat([BOM, Buffer.from('"社員名"\n"山田太郎"\n', 'utf8')]);
    await saveCsvFile(toArrayBuffer(csvBytes), 'test.csv');

    const saved = Buffer.from(await urlStub.blob.arrayBuffer());
    expect(saved.equals(csvBytes)).toBe(true);
  });

  test('UT-06: エラー応答は サーバーが返す error キーを表示すること（message キーは参照しない）', () => {
    const handler = extractFunction('handleExportIncentiveCsv');
    expect(handler).toMatch(/data\.error/);
    expect(handler).not.toMatch(/data\.message/);
  });
});
