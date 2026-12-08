// One-sheet OOXML writer for exports. Only inline text and finite numeric cells;
// no formulas, styles, external links, or ZIP compression/dependency needed.
function createTagWorkbook(header, rows) {
  const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageNS = 'http://schemas.openxmlformats.org/package/2006';
  const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
  if (header.length > 16384 || rows.length >= 1048576) {
    throw new Error('This export exceeds Excel’s worksheet limits. Use CSV or save the session as JSON.');
  }

  const columnNames = header.map((_, i) => {
    let name = '';
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    }
    return name;
  });

  function cellText(value) {
    const text = String(value);
    if (text.length > 32767) throw new Error('A cell exceeds Excel’s text limit. Use CSV or save the session as JSON.');
    return text
      // Escape a literal OOXML escape sequence before encoding XML-forbidden characters.
      .replace(/_x[0-9a-f]{4}_/gi, token => `_x005F_${token.slice(1)}`)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF￾￿]/gu,
        ch => `_x${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`)
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\r', '&#13;');
  }

  function rowXml(values, number) {
    const cells = values.map((value, col) => {
      const ref = `${columnNames[col]}${number}`;
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error('A segment has an invalid time. Check the session and try again.');
        return `<c r="${ref}" t="n"><v>${value}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
    });
    return `<row r="${number}">${cells.join('')}</row>`;
  }

  return storeWorkbookZip([
    ['[Content_Types].xml', `${declaration}<Types xmlns="${packageNS}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ['_rels/.rels', `${declaration}<Relationships xmlns="${packageNS}/relationships"><Relationship Id="rId1" Type="${officeRel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${declaration}<workbook xmlns="${sheetNS}" xmlns:r="${officeRel}"><sheets><sheet name="Tags" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${declaration}<Relationships xmlns="${packageNS}/relationships"><Relationship Id="rId1" Type="${officeRel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', `${declaration}<worksheet xmlns="${sheetNS}"><sheetData>${rowXml(header, 1)}${rows.map((values, i) => rowXml(values, i + 2)).join('')}</sheetData></worksheet>`],
  ]);
}

// APPNOTE ZIP32: local file records followed by a central directory and end record.
// Every entry is stored, has an ASCII name, and has its length and CRC up front.
function storeWorkbookZip(files) {
  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xEDB88320 : 0);
    return n;
  });
  const record = (length, fields16, fields32) => {
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    for (const [offset, value] of fields16) view.setUint16(offset, value, true);
    for (const [offset, value] of fields32) view.setUint32(offset, value, true);
    return bytes;
  };

  const local = [];
  const directory = [];
  let localSize = 0;
  let directorySize = 0;
  for (const [path, text] of files) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    let crc = 0xFFFFFFFF;
    for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    crc ^= 0xFFFFFFFF;

    // DOS date 0x21 is 1980-01-01; no local timezone or filesystem metadata.
    local.push(record(30, [[4, 20], [12, 0x21], [26, name.length]], [
      [0, 0x04034B50], [14, crc], [18, data.length], [22, data.length],
    ]), name, data);
    directory.push(record(46, [[4, 20], [6, 20], [14, 0x21], [28, name.length]], [
      [0, 0x02014B50], [16, crc], [20, data.length], [24, data.length], [42, localSize],
    ]), name);
    localSize += 30 + name.length + data.length;
    directorySize += 46 + name.length;
  }

  const end = record(22, [[8, files.length], [10, files.length]], [
    [0, 0x06054B50], [12, directorySize], [16, localSize],
  ]);
  const size = localSize + directorySize + end.length;
  if (size > 32 * 1024 * 1024) throw new Error('Excel exports can be at most 32 MiB. Use CSV or save the session as JSON.');
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of [...local, ...directory, end]) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}
