// Takes out of a Word file what names people but is not part of its printed
// text. Reviewers must not learn who wrote a paper.
import JSZip from 'jszip';

/** Refuses a file that unpacks to far more than a paper could. */
const MAX_UNPACKED_BYTES = 150 * 1024 * 1024;

const EMPTY_PARTS: Record<string, string> = {
  'docProps/core.xml':
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>',
  'docProps/app.xml':
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>',
  'docProps/custom.xml':
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"/>',
  'word/people.xml':
    '<w15:people xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"/>',
};

const xml = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`;

/** Accepts tracked changes: what was deleted goes, what was added stays. */
const acceptChanges = (text: string) =>
  text
    .replace(/<w:(del|moveFrom)\b[^>]*(?<!\/)>[\s\S]*?<\/w:\1>/g, '')
    .replace(/<\/?w:(ins|moveTo)\b[^>]*(?<!\/)>/g, '');

const cleanPart = (name: string, text: string) => {
  let clean = text;
  if (name.startsWith('word/') && name.endsWith('.xml')) {
    clean = acceptChanges(clean)
      // who made a comment or a change
      .replace(/(\s\w+:author=)("[^"]*"|'[^']*')/g, '$1"Author"')
      .replace(/(\s\w+:initials=)("[^"]*"|'[^']*')/g, '$1"A"');
  }
  // what a comment says
  if (/^word\/comments[^/]*\.xml$/.test(name)) {
    clean = clean.replace(/(<w:t\b[^>]*(?<!\/)>)[^<]*(<\/w:t>)/g, '$1$2');
  }
  // paths on the author's computer, which carry their user name
  if (name.endsWith('.rels')) {
    clean = clean.replace(
      /Target="(?:file:|[A-Za-z]:\\|\\\\)[^"]*"/g,
      'Target="file:///removed"'
    );
  }
  return clean.replace(/(\s(?:descr|title)=)"[^"]*[A-Za-z]:\\[^"]*"/g, '$1""');
};

const unpackedSize = (zip: JSZip) =>
  Object.values(zip.files).reduce(
    (total, file: any) => total + (file._data?.uncompressedSize || 0),
    0
  );

/** Throws if this is not a Word document that can be read through. */
const cleanDocx = async (data: Buffer): Promise<Buffer> => {
  const zip = await JSZip.loadAsync(data);
  if (!zip.file('word/document.xml')) throw new Error('Not a Word document');
  if (unpackedSize(zip) > MAX_UNPACKED_BYTES) throw new Error('Too large');

  // A thumbnail is a picture of the first page, names and all
  for (const name of Object.keys(zip.files)) {
    if (name.startsWith('docProps/thumbnail')) zip.remove(name);
  }

  for (const [name, file] of Object.entries(zip.files)) {
    if (file.dir) continue;
    if (EMPTY_PARTS[name]) {
      zip.file(name, xml(EMPTY_PARTS[name]));
    } else if (/^customXml\/item\d*\.xml$/.test(name)) {
      zip.file(name, xml('<removed/>'));
    } else if (/\.(xml|rels)$/.test(name)) {
      let text = await file.async('string');
      if (name === '_rels/.rels') {
        text = text.replace(/<Relationship\b[^>]*thumbnail[^>]*\/>/g, '');
      }
      zip.file(name, cleanPart(name, text));
    }
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
};

export default cleanDocx;
