import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import JSZip from 'jszip';
import type { BookExportConfig, Chapter, Story } from '../../../shared/types.js';

export interface CleanBookChapter {
  number: number;
  title: string;
  povSubtitle?: string;
  paragraphs: string[];
}

/**
 * Garante que apenas a versão ativa limpa da narrativa vá para o livro final,
 * removendo quaisquer rastros de interações com a IA, perguntas de escolha ou notas de bastidores.
 */
export function sanitizeNarrativeForBook(rawContent: string): string[] {
  const lines = rawContent
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((line) => {
      if (!line) return false;
      // Remove eventuais blocos residuais de bastidores ou escolhas que possam ter sido colados manualmente
      if (/^\[(NOTA|PROMPT|IA|BASTIDORES|ESCOLHA|OPÇÃO|DIREÇÃO)/i.test(line)) return false;
      if (/^(Como você gostaria que|O que você escolhe|Escolha uma opção)\b/i.test(line)) return false;
      if (/^[A-D]\.\s+(Ela |Ele |Quero escolher outra)/i.test(line)) return false;
      return true;
    });

  return lines;
}

export function buildCleanBookChapters(
  allChapters: Chapter[],
  selectedChapterIds?: string[]
): CleanBookChapter[] {
  const ordered =
    selectedChapterIds && selectedChapterIds.length > 0
      ? selectedChapterIds
          .map((id) => allChapters.find((c) => c.id === id))
          .filter((c): c is Chapter => Boolean(c))
      : [...allChapters].sort((a, b) => a.chapterNumber - b.chapterNumber);

  // Deduplicar por ID de capítulo para garantir que nenhum capítulo seja duplicado no livro final
  const seen = new Set<string>();
  const unique = ordered.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });

  return unique.map((ch, idx) => {
    const v = ch.activeVersion;
    const povName = v.povCharacterName?.trim();
    const povSubtitle = povName
      ? v.isExtraPov || v.povRole === 'extra'
        ? `Capítulo Extra · ${povName}`
        : povName
      : undefined;
    return {
      number: idx + 1,
      title: v.title.trim() || `Capítulo ${idx + 1}`,
      povSubtitle,
      paragraphs: sanitizeNarrativeForBook(v.content),
    };
  });
}

function resolveLocalImageBuffer(urlOrPath?: string): { buffer: Buffer; ext: string } | null {
  if (!urlOrPath) return null;
  try {
    if (urlOrPath.startsWith('/uploads/')) {
      const uploadsDir = process.env.UPLOADS_DIR || path.resolve(process.cwd(), 'data/uploads');
      const fullPath = path.join(uploadsDir, path.basename(urlOrPath));
      if (fs.existsSync(fullPath)) {
        const ext = path.extname(fullPath).toLowerCase().replace('.', '') || 'png';
        return { buffer: fs.readFileSync(fullPath), ext };
      }
    } else if (fs.existsSync(urlOrPath)) {
      const ext = path.extname(urlOrPath).toLowerCase().replace('.', '') || 'png';
      return { buffer: fs.readFileSync(urlOrPath), ext };
    }
  } catch {
    return null;
  }
  return null;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// =============================================================================
// EXPORTAÇÃO REAL EM PDF (PDFKit — Capa, Folha de Rosto, Dedicatória, Sumário, Capítulos, Paginação)
// =============================================================================

export async function generateBookPdf(
  story: Story,
  chapters: Chapter[],
  config: BookExportConfig
): Promise<Buffer> {
  const cleanChapters = buildCleanBookChapters(chapters, config.chapterIds);
  if (cleanChapters.length === 0) {
    throw new Error('Não há capítulos selecionados para exportar o livro.');
  }

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A5', // Formato editorial clássico de romance impresso (148 x 210 mm)
      margins: { top: 56, bottom: 56, left: 48, right: 48 },
      bufferPages: true,
      info: {
        Title: config.title || story.title,
        Author: config.authorName || story.authorName || 'Autora',
        Subject: story.genre,
        Creator: 'Fiction Studio',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const contentWidth = pageWidth - 96;

    // 1. CAPA
    doc.rect(0, 0, pageWidth, pageHeight).fill('#FAF7F3');
    doc.rect(20, 20, pageWidth - 40, pageHeight - 40).lineWidth(1).stroke('#E8C7C4');
    doc.rect(26, 26, pageWidth - 52, pageHeight - 52).lineWidth(0.5).stroke('#C98283');

    const coverImage = resolveLocalImageBuffer(config.coverUrl || story.coverUrl);
    if (coverImage) {
      try {
        doc.image(coverImage.buffer, 56, 48, {
          fit: [pageWidth - 112, pageHeight * 0.48],
          align: 'center',
          valign: 'center',
        });
      } catch {
        // se imagem inválida, mantém capa tipográfica limpa
      }
    }

    const titleY = coverImage ? pageHeight * 0.62 : pageHeight * 0.34;
    doc
      .fillColor('#75494D')
      .font('Times-Bold')
      .fontSize(24)
      .text(config.title || story.title, 48, titleY, { width: contentWidth, align: 'center' });

    if (config.subtitle) {
      doc
        .moveDown(0.5)
        .fillColor('#B96569')
        .font('Times-Italic')
        .fontSize(12)
        .text(config.subtitle, { width: contentWidth, align: 'center' });
    }

    doc
      .fillColor('#75494D')
      .font('Times-Roman')
      .fontSize(11)
      .text(config.authorName || story.authorName || 'Edição Fiction Studio', 48, pageHeight - 86, {
        width: contentWidth,
        align: 'center',
      });

    // 2. FOLHA DE ROSTO
    doc.addPage();
    doc.rect(0, 0, pageWidth, pageHeight).fill('#FFFFFF');
    doc
      .fillColor('#75494D')
      .font('Times-Bold')
      .fontSize(20)
      .text(config.title || story.title, 48, pageHeight * 0.32, {
        width: contentWidth,
        align: 'center',
      });

    if (config.subtitle) {
      doc
        .moveDown(0.6)
        .fillColor('#7A5C5E')
        .font('Times-Italic')
        .fontSize(11)
        .text(config.subtitle, { width: contentWidth, align: 'center' });
    }

    doc
      .moveDown(2.5)
      .fillColor('#332829')
      .font('Times-Roman')
      .fontSize(12)
      .text(config.authorName || story.authorName || '', {
        width: contentWidth,
        align: 'center',
      });

    if (story.isFictionDisclaimer) {
      doc
        .fillColor('#7A6A6C')
        .font('Times-Italic')
        .fontSize(8.5)
        .text(
          'Esta é uma obra de ficção. Acontecimentos, diálogos e situações narradas são construções ficcionais.',
          48,
          pageHeight - 90,
          { width: contentWidth, align: 'center' }
        );
    }

    // 3. DEDICATÓRIA (opcional)
    if (config.dedication?.trim()) {
      doc.addPage();
      doc
        .fillColor('#5A4346')
        .font('Times-Italic')
        .fontSize(11.5)
        .text(config.dedication.trim(), 72, pageHeight * 0.38, {
          width: pageWidth - 144,
          align: 'center',
          lineGap: 5,
        });
    }

    // 4. SUMÁRIO
    doc.addPage();
    doc
      .fillColor('#75494D')
      .font('Times-Bold')
      .fontSize(16)
      .text('Sumário', 48, 64, { width: contentWidth, align: 'center' });
    doc.moveDown(1.5);

    for (const ch of cleanChapters) {
      doc
        .fillColor('#332829')
        .font('Times-Roman')
        .fontSize(10.5)
        .text(`Capítulo ${ch.number} — ${ch.title}`, {
          width: contentWidth,
          lineGap: 6,
        });
    }

    // 5. CAPÍTULOS (cada capítulo inicia em nova página)
    for (const ch of cleanChapters) {
      doc.addPage();

      doc
        .fillColor('#B96569')
        .font('Times-Roman')
        .fontSize(9.5)
        .text(`CAPÍTULO ${ch.number}`, 48, 64, {
          width: contentWidth,
          align: 'center',
          characterSpacing: 1.5,
        });

      doc
        .moveDown(0.5)
        .fillColor('#75494D')
        .font('Times-Bold')
        .fontSize(16)
        .text(ch.title, {
          width: contentWidth,
          align: 'center',
        });

      if (ch.povSubtitle) {
        doc
          .moveDown(0.35)
          .fillColor('#8B7477')
          .font('Times-Italic')
          .fontSize(10)
          .text(ch.povSubtitle, {
            width: contentWidth,
            align: 'center',
          });
      }

      doc.moveDown(1.4);
      doc.fillColor('#2B2223').font('Times-Roman').fontSize(10.5);

      ch.paragraphs.forEach((paragraph, pIdx) => {
        doc.text(paragraph, {
          width: contentWidth,
          align: 'justify',
          indent: pIdx === 0 ? 0 : 16,
          lineGap: 4,
          paragraphGap: 6,
        });
      });
    }

    // 6. NUMERAÇÃO DE PÁGINAS (pula capa e folha de rosto)
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      if (i < 2) continue;
      doc.switchToPage(i);
      doc
        .fillColor('#8B7477')
        .font('Times-Roman')
        .fontSize(8.5)
        .text(String(i - 1), 48, pageHeight - 36, {
          width: contentWidth,
          align: 'center',
        });
    }

    doc.end();
  });
}

// =============================================================================
// EXPORTAÇÃO REAL EM EPUB 3.0 + NCX (Compatível com Kindle, Apple Books, Kobo, Google Play Livros)
// =============================================================================

export async function generateBookEpub(
  story: Story,
  chapters: Chapter[],
  config: BookExportConfig
): Promise<Buffer> {
  const cleanChapters = buildCleanBookChapters(chapters, config.chapterIds);
  if (cleanChapters.length === 0) {
    throw new Error('Não há capítulos selecionados para exportar o livro.');
  }

  const zip = new JSZip();
  const bookTitle = config.title || story.title;
  const bookSubtitle = config.subtitle || '';
  const authorName = config.authorName || story.authorName || 'Autora';
  const bookUuid = `urn:uuid:${story.id}`;
  const modifiedIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  // 1. mimetype (OBRIGATÓRIO ser o primeiro arquivo e SEM compressão — STORE)
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  // 2. META-INF/container.xml
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );

  // 3. Folha de estilos editorial responsiva
  zip.file(
    'OEBPS/styles/book.css',
    `body {
  font-family: Georgia, "Times New Roman", serif;
  line-height: 1.7;
  margin: 1.2em;
  color: #2b2223;
}
h1, h2 {
  color: #75494d;
  font-weight: 600;
  text-align: center;
}
.cover-page, .title-page, .dedication-page {
  text-align: center;
  margin-top: 15%;
}
.cover-img {
  max-width: 100%;
  max-height: 75vh;
  display: block;
  margin: 0 auto 1em auto;
}
.subtitle {
  font-style: italic;
  color: #b96569;
  margin-top: 0.4em;
}
.author {
  margin-top: 2em;
  letter-spacing: 0.06em;
}
.disclaimer {
  margin-top: 3em;
  font-size: 0.85em;
  font-style: italic;
  color: #7a6a6c;
}
.chapter-label {
  text-align: center;
  font-size: 0.82em;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #b96569;
  margin-bottom: 0.3em;
}
.chapter-title {
  margin-top: 0;
  margin-bottom: 1.8em;
}
p {
  text-align: justify;
  text-indent: 1.4em;
  margin: 0 0 0.65em 0;
}
p.first {
  text-indent: 0;
}
nav ol {
  list-style: none;
  padding: 0;
}
nav li {
  margin: 0.6em 0;
}
nav a {
  color: #75494d;
  text-decoration: none;
}`
  );

  const manifestItems: string[] = [
    `<item id="css" href="styles/book.css" media-type="text/css"/>`,
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
  ];
  const spineItems: string[] = [];
  const navEntries: Array<{ id: string; href: string; label: string }> = [];

  // 4. Capa (imagem se houver + cover.xhtml)
  const coverImage = resolveLocalImageBuffer(config.coverUrl || story.coverUrl);
  let coverMeta = '';
  if (coverImage) {
    const coverExt = coverImage.ext === 'jpg' ? 'jpg' : 'png';
    const mediaType = coverExt === 'jpg' ? 'image/jpeg' : 'image/png';
    zip.file(`OEBPS/images/cover.${coverExt}`, coverImage.buffer);
    manifestItems.push(
      `<item id="cover-image" href="images/cover.${coverExt}" media-type="${mediaType}" properties="cover-image"/>`
    );
    coverMeta = `<meta name="cover" content="cover-image"/>`;
  }

  zip.file(
    'OEBPS/cover.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR">
<head>
  <title>${escapeXml(bookTitle)}</title>
  <link rel="stylesheet" type="text/css" href="styles/book.css"/>
</head>
<body>
  <section class="cover-page">
    ${
      coverImage
        ? `<img class="cover-img" src="images/cover.${coverImage.ext === 'jpg' ? 'jpg' : 'png'}" alt="Capa de ${escapeXml(bookTitle)}"/>`
        : ''
    }
    <h1>${escapeXml(bookTitle)}</h1>
    ${bookSubtitle ? `<p class="subtitle first">${escapeXml(bookSubtitle)}</p>` : ''}
    <p class="author first">${escapeXml(authorName)}</p>
  </section>
</body>
</html>`
  );
  manifestItems.push(`<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>`);
  spineItems.push(`<itemref idref="cover"/>`);

  // 5. Folha de rosto
  zip.file(
    'OEBPS/title.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR">
<head>
  <title>Folha de Rosto — ${escapeXml(bookTitle)}</title>
  <link rel="stylesheet" type="text/css" href="styles/book.css"/>
</head>
<body>
  <section class="title-page">
    <h1>${escapeXml(bookTitle)}</h1>
    ${bookSubtitle ? `<p class="subtitle first">${escapeXml(bookSubtitle)}</p>` : ''}
    <p class="author first">${escapeXml(authorName)}</p>
    ${
      story.isFictionDisclaimer
        ? `<p class="disclaimer first">Esta é uma obra de ficção. Acontecimentos, diálogos e situações narradas são construções ficcionais.</p>`
        : ''
    }
  </section>
</body>
</html>`
  );
  manifestItems.push(`<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>`);
  spineItems.push(`<itemref idref="title"/>`);

  // 6. Dedicatória (opcional)
  if (config.dedication?.trim()) {
    zip.file(
      'OEBPS/dedication.xhtml',
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR">
<head>
  <title>Dedicatória</title>
  <link rel="stylesheet" type="text/css" href="styles/book.css"/>
</head>
<body>
  <section class="dedication-page">
    <p class="subtitle first">${escapeXml(config.dedication.trim())}</p>
  </section>
</body>
</html>`
    );
    manifestItems.push(
      `<item id="dedication" href="dedication.xhtml" media-type="application/xhtml+xml"/>`
    );
    spineItems.push(`<itemref idref="dedication"/>`);
    navEntries.push({ id: 'dedication', href: 'dedication.xhtml', label: 'Dedicatória' });
  }

  // 7. Capítulos individuais (apenas versão ativa)
  for (const ch of cleanChapters) {
    const fileId = `chapter-${String(ch.number).padStart(3, '0')}`;
    const href = `${fileId}.xhtml`;
    const paragraphsHtml = ch.paragraphs
      .map((p, idx) => `  <p${idx === 0 ? ' class="first"' : ''}>${escapeXml(p)}</p>`)
      .join('\n');

    zip.file(
      `OEBPS/${href}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR">
<head>
  <title>Capítulo ${ch.number} — ${escapeXml(ch.title)}</title>
  <link rel="stylesheet" type="text/css" href="styles/book.css"/>
</head>
<body>
  <section>
    <div class="chapter-label">Capítulo ${ch.number}</div>
    <h1 class="chapter-title">${escapeXml(ch.title)}</h1>
    ${ch.povSubtitle ? `<p style="text-align:center;font-style:italic;color:#8B7477;margin-top:-0.5em;margin-bottom:1.5em;">${escapeXml(ch.povSubtitle)}</p>` : ''}
${paragraphsHtml}
  </section>
</body>
</html>`
    );

    manifestItems.push(`<item id="${fileId}" href="${href}" media-type="application/xhtml+xml"/>`);
    spineItems.push(`<itemref idref="${fileId}"/>`);
    navEntries.push({
      id: fileId,
      href,
      label: `Capítulo ${ch.number} — ${ch.title}`,
    });
  }

  // 8. Sumário navegável EPUB 3 (nav.xhtml)
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-BR">
<head>
  <title>Sumário</title>
  <link rel="stylesheet" type="text/css" href="styles/book.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Sumário</h1>
    <ol>
      ${navEntries
        .map((e) => `<li><a href="${e.href}">${escapeXml(e.label)}</a></li>`)
        .join('\n      ')}
    </ol>
  </nav>
</body>
</html>`
  );

  // 9. Sumário NCX (EPUB 2 / compatibilidade Kindle)
  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(bookUuid)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(bookTitle)}</text></docTitle>
  <navMap>
    ${navEntries
      .map(
        (e, i) => `<navPoint id="navPoint-${i + 1}" playOrder="${i + 1}">
      <navLabel><text>${escapeXml(e.label)}</text></navLabel>
      <content src="${e.href}"/>
    </navPoint>`
      )
      .join('\n    ')}
  </navMap>
</ncx>`
  );

  // 10. OEBPS/content.opf
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId" xml:lang="pt-BR">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="BookId">${escapeXml(bookUuid)}</dc:identifier>
    <dc:title>${escapeXml(bookTitle)}</dc:title>
    <dc:creator>${escapeXml(authorName)}</dc:creator>
    <dc:language>pt-BR</dc:language>
    <dc:subject>${escapeXml(story.genre)}</dc:subject>
    <dc:publisher>Fiction Studio</dc:publisher>
    <meta property="dcterms:modified">${modifiedIso}</meta>
    ${coverMeta}
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spineItems.join('\n    ')}
  </spine>
</package>`
  );

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
