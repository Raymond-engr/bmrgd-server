/* eslint-disable max-len -- the XML of a Word file is long on one line */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
const documents = path.join(process.cwd(), 'src/uploads/documents');
const written: string[] = [];

before(async () => {
  ctx = await startApp();
  fs.mkdirSync(documents, { recursive: true });
});

after(async () => {
  for (const name of written) {
    fs.rmSync(path.join(documents, name), { force: true });
  }
  await ctx?.stop();
});

const store = (name: string, data: Buffer | string) => {
  fs.writeFileSync(path.join(documents, name), data);
  written.push(name);
};

const get = async (name: string) => {
  const res = await fetch(
    `${ctx.base.replace('/api/v1', '')}/uploads/documents/${name}`
  );
  return { res, data: Buffer.from(await res.arrayBuffer()) };
};

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** A Word file that names Ada everywhere Word can, apart from its printed text. */
const namedDocx = () => {
  const zip = new JSZip();
  const xml = (file: string, body: string) =>
    zip.file(file, `<?xml version="1.0" encoding="UTF-8"?>${body}`);
  const override = (part: string, type: string) =>
    `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-${type}+xml"/>`;
  xml(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>${override(
      'word/document.xml',
      'officedocument.wordprocessingml.document.main'
    )}</Types>`
  );
  xml(
    '_rels/.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${REL}/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/></Relationships>`
  );
  zip.file('docProps/thumbnail.jpeg', 'a picture of the page with Ada Writer');
  xml(
    'docProps/core.xml',
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Ada Writer</dc:creator><cp:lastModifiedBy>Ada Writer</cp:lastModifiedBy></cp:coreProperties>'
  );
  xml(
    'docProps/app.xml',
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Company>Ada Lab</Company><Manager>Ada Writer</Manager></Properties>'
  );
  xml(
    'docProps/custom.xml',
    '<Properties><property name="Owner">Ada</property></Properties>'
  );
  xml(
    'word/document.xml',
    `<w:document ${W}><w:body><w:p><w:r><w:t>The body stays. </w:t></w:r><w:ins w:id="1" w:author="Ada Writer"><w:r><w:t>An insertion stays. </w:t></w:r></w:ins><w:del w:id="2" w:author="Bo"><w:r><w:delText>Ada Writer, A University</w:delText></w:r></w:del><w:moveFrom w:id="3" w:author="Bo"><w:r><w:t>Ada moved</w:t></w:r></w:moveFrom><w:r><w:instrText> PAGE </w:instrText></w:r></w:p></w:body></w:document>`
  );
  xml(
    'word/comments.xml',
    `<w:comments ${W}><w:comment w:id="4" w:author="Ada Writer" w:initials="Ada"><w:p><w:r><w:t xml:space="preserve">Ada: check this </w:t></w:r></w:p></w:comment></w:comments>`
  );
  xml(
    'word/people.xml',
    '<w15:people xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"><w15:person w15:author="Ada Writer"><w15:presenceInfo w15:userId="ada@example.org"/></w15:person></w15:people>'
  );
  xml(
    'word/_rels/settings.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/attachedTemplate" Target="file:///C:\\Users\\Ada\\Normal.dotm" TargetMode="External"/></Relationships>`
  );
  xml('customXml/item1.xml', '<sources><author>Ada Writer</author></sources>');
  return zip.generateAsync({ type: 'nodebuffer' });
};

const everything = async (data: Buffer) => {
  const zip = await JSZip.loadAsync(data);
  const parts = await Promise.all(
    Object.values(zip.files)
      .filter((f) => !f.dir)
      .map((f) => f.async('string'))
  );
  return { zip, text: parts.join('\n') };
};

test('a downloaded Word file no longer names anyone', async () => {
  const stored = await namedDocx();
  store('named.docx', stored);
  const { res, data } = await get('named.docx');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type')!, /wordprocessingml/);

  const { zip, text } = await everything(data);
  assert.doesNotMatch(text, /Ada|\bBo\b|ada@/);
  assert.equal(zip.file('docProps/thumbnail.jpeg'), null);
  // tracked changes are accepted, and the rest of the paper is untouched
  const read = await mammoth.extractRawText({ buffer: data });
  assert.equal(read.value.trim(), 'The body stays. An insertion stays.');
  assert.match(text, /instrText> PAGE </);
  // the stored file is as the author sent it
  assert.deepEqual(fs.readFileSync(path.join(documents, 'named.docx')), stored);
});

test('a file that cannot be cleaned is not sent', async () => {
  store('broken.docx', 'Ada Writer');
  assert.equal((await get('broken.docx')).res.status, 400);
  // the same file asked for under another ending
  store('other.rtf', 'Ada Writer');
  assert.equal((await get('other.rtf')).res.status, 404);
  store('renamed.doc', await namedDocx());
  assert.doesNotMatch(
    (await everything((await get('renamed.doc')).data)).text,
    /Ada/
  );
});

test('an old .doc is kept from reviewers', async () => {
  const old = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]);
  store('old.doc', old);
  // the editor still gets it as it is
  assert.deepEqual((await get('old.doc')).data, old);

  const { assertNoNames } = await import(
    '../src/Review_System/services/reviewerMatching'
  );
  const manuscript: any = {
    pdfFile: 'http://localhost/uploads/documents/old.doc',
  };
  const reviewer: any = { role: 'reviewer', roles: ['reviewer'] };
  const admin: any = { role: 'admin', roles: ['admin'] };
  assert.throws(() => assertNoNames(manuscript, reviewer, true), /\.docx/);
  assert.doesNotThrow(() => assertNoNames(manuscript, admin));

  const form = new FormData();
  form.append('file', new Blob(['words']), 'copy.doc');
  const res = await ctx.call(
    'PUT',
    '/admin/manuscripts/000000000000000000000000/edit',
    form
  );
  assert.equal(res.status, 400);
  assert.match(res.body.message, /\.docx/);
});
