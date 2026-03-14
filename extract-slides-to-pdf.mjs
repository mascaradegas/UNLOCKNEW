/**
 * UNLOCK 2026 — Extract Slides to PDF
 *
 * Reads lessons.ts, renders all slides as styled HTML, and generates
 * one PDF per module so you can review/edit the course program.
 *
 * Usage: node extract-slides-to-pdf.mjs
 * Output: ./course-pdfs/Module-01-Perguntas-Basicas.pdf  etc.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── 1. Parse the lessons data from the TS source ───────────────────────────

const LESSONS_PATH = path.join(
  __dirname,
  'Downloads/UNLOCK 2026 REACT  2/apps/web/src/data/lessons.ts'
);

function parseLessons() {
  let src = fs.readFileSync(LESSONS_PATH, 'utf-8');

  // Strip TS imports and type annotations
  src = src.replace(/^import\s+.*$/gm, '');
  src = src.replace(/as\s+const/g, '');
  src = src.replace(/:\s*(Lesson|Module|VocabularyItem|Slide)\b(\[\])?/g, '');

  // Extract the LESSONS array
  const match = src.match(/export\s+const\s+LESSONS\s*=\s*\[/);
  if (!match) throw new Error('Could not find LESSONS array');

  const startIdx = match.index + match[0].length - 1; // start at [
  // Find matching ]
  let depth = 0;
  let endIdx = startIdx;
  for (let i = startIdx; i < src.length; i++) {
    if (src[i] === '[') depth++;
    if (src[i] === ']') depth--;
    if (depth === 0) { endIdx = i + 1; break; }
  }

  const arrStr = src.slice(startIdx, endIdx);
  // Use indirect eval to parse the array (it's valid JS object literals)
  const lessons = eval(`(${arrStr})`);
  return lessons;
}

// ─── 2. Module names ────────────────────────────────────────────────────────

const MODULE_NAMES = {
  1: 'Perguntas Basicas (WH-)',
  2: 'Estruturas Basicas',
  3: 'Verbos Essenciais',
  4: 'Tempo Passado',
  5: 'Pronomes, Posse e Artigos',
  6: 'Preposicoes e Conectores',
  7: 'Comandos, Direcoes e Acao',
  8: 'Situacoes Reais (Sobrevivencia)',
  9: 'Modulo 9',
  10: 'Modulo 10',
  11: 'Modulo 11',
  12: 'Modulo 12',
  13: 'Modulo 13',
  14: 'Modulo 14',
  15: 'Modulo 15',
  16: 'Modulo 16',
};

// ─── 3. HTML rendering helpers ──────────────────────────────────────────────

function stripHtml(s) {
  if (!s) return '';
  return s.replace(/<[^>]*>/g, '');
}

function renderSlide(slide, slideNum) {
  switch (slide.type) {
    case 'title':
      return `
        <div class="slide slide-title">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="big-emoji">${slide.emoji}</div>
          <h1>${slide.title}</h1>
          <p class="subtitle">${slide.subtitle}</p>
        </div>`;

    case 'situation':
      return `
        <div class="slide slide-situation">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">${slide.emoji} SITUAÇÃO</div>
          <div class="slide-body">${slide.text}</div>
        </div>`;

    case 'rule':
      return `
        <div class="slide slide-rule">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">📐 REGRA</div>
          <div class="slide-body">${slide.text}</div>
          <div class="keyword">${slide.keyword}</div>
          ${slide.keywordAfter ? `<div class="keyword-after">${slide.keywordAfter}</div>` : ''}
        </div>`;

    case 'tip':
      return `
        <div class="slide slide-tip">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">${slide.icon} ${slide.title}</div>
          <div class="slide-body">${slide.text}</div>
        </div>`;

    case 'example':
      return `
        <div class="slide slide-example">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">${slide.emoji} EXEMPLO</div>
          <div class="qa">
            <div class="q"><strong>Q:</strong> ${slide.question}</div>
            <div class="q-tr">${slide.questionTr}</div>
            <div class="a"><strong>A:</strong> ${slide.answer}</div>
            <div class="a-tr">${slide.answerTr}</div>
          </div>
        </div>`;

    case 'examples':
      return `
        <div class="slide slide-examples">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">${slide.title}</div>
          <table class="examples-table">
            ${(slide.items || []).map(it => `
              <tr>
                <td class="ex-emoji">${it.emoji}</td>
                <td class="ex-en">${it.en}</td>
                <td class="ex-pt">${it.pt}</td>
              </tr>`).join('')}
          </table>
        </div>`;

    case 'comparison':
      return `
        <div class="slide slide-comparison">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">${slide.title}</div>
          <div class="comp-grid">
            <div class="comp-left">
              <div class="comp-label">${slide.leftIcon} ${slide.leftLabel}</div>
              <div class="comp-text">${slide.left}</div>
              <div class="comp-note">${slide.leftNote}</div>
            </div>
            <div class="comp-vs">VS</div>
            <div class="comp-right">
              <div class="comp-label">${slide.rightIcon} ${slide.rightLabel}</div>
              <div class="comp-text">${slide.right}</div>
              <div class="comp-note">${slide.rightNote}</div>
            </div>
          </div>
          ${slide.explanation ? `<div class="comp-explanation">${slide.explanation}</div>` : ''}
        </div>`;

    case 'quiz':
      return `
        <div class="slide slide-quiz">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">🎯 QUIZ</div>
          <div class="quiz-question">${slide.question}</div>
          <div class="quiz-options">
            ${(slide.options || []).map((opt, i) => `
              <div class="quiz-opt ${i === slide.correct ? 'correct' : ''}">${String.fromCharCode(65 + i)}) ${opt}</div>
            `).join('')}
          </div>
        </div>`;

    case 'fill-blank':
      return `
        <div class="slide slide-fill">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">✍️ COMPLETE</div>
          <div class="fill-prompt">${slide.prompt}</div>
          <div class="fill-sentence">${slide.sentence}</div>
          <div class="fill-answer">Resposta: <strong>${slide.correctWord}</strong></div>
        </div>`;

    case 'list':
      return `
        <div class="slide slide-list">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-icon">${slide.title}</div>
          <ul class="list-items">
            ${(slide.items || []).map(it => `<li>${it.emoji} ${it.text}</li>`).join('')}
          </ul>
        </div>`;

    case 'end':
      return `
        <div class="slide slide-end">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="end-text">🎉 FIM DA AULA</div>
        </div>`;

    default:
      return `
        <div class="slide">
          <div class="slide-num">Slide ${slideNum}</div>
          <div class="slide-body">[Tipo: ${slide.type}]</div>
        </div>`;
  }
}

function renderVocabulary(vocab) {
  if (!vocab || vocab.length === 0) return '';
  return `
    <div class="vocab-section">
      <h3>📚 Vocabulário (${vocab.length} palavras)</h3>
      <table class="vocab-table">
        <tr><th></th><th>Português</th><th>English</th><th>Nível</th></tr>
        ${vocab.map(v => `
          <tr>
            <td>${v.emoji}</td>
            <td>${v.pt}</td>
            <td>${v.en}</td>
            <td>${v.level || 1}</td>
          </tr>`).join('')}
      </table>
    </div>`;
}

function renderLesson(lesson) {
  const slides = (lesson.slides || [])
    .map((s, i) => renderSlide(s, i + 1))
    .join('\n');

  return `
    <div class="lesson" id="lesson-${lesson.id}">
      <div class="lesson-header">
        <h2>${lesson.emoji} Aula ${lesson.order}: ${lesson.title}</h2>
        <p class="lesson-desc">${lesson.description}</p>
        <p class="lesson-meta">${lesson.slides?.length || 0} slides | ${lesson.vocabulary?.length || 0} palavras</p>
      </div>
      ${slides}
      ${renderVocabulary(lesson.vocabulary)}
    </div>`;
}

function buildModuleHTML(moduleNum, moduleName, lessons) {
  const lessonsHtml = lessons
    .sort((a, b) => a.order - b.order)
    .map(l => renderLesson(l))
    .join('\n<div class="page-break"></div>\n');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>UNLOCK 2026 — Módulo ${moduleNum}: ${moduleName}</title>
<style>
  @page {
    size: A4;
    margin: 15mm 12mm;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    color: #1a1a2e;
    background: #fff;
  }
  .module-cover {
    text-align: center;
    padding: 60px 20px;
    border-bottom: 3px solid #0d47a1;
    margin-bottom: 30px;
    page-break-after: always;
  }
  .module-cover h1 {
    font-size: 28pt;
    color: #0d47a1;
    margin-bottom: 8px;
  }
  .module-cover .module-sub {
    font-size: 14pt;
    color: #555;
  }
  .module-cover .module-stats {
    margin-top: 30px;
    font-size: 12pt;
    color: #777;
  }
  .toc { margin-bottom: 30px; page-break-after: always; }
  .toc h2 { font-size: 18pt; color: #0d47a1; margin-bottom: 15px; border-bottom: 2px solid #0d47a1; padding-bottom: 5px; }
  .toc-item { padding: 6px 0; border-bottom: 1px dotted #ccc; display: flex; justify-content: space-between; }
  .toc-title { font-weight: 600; }
  .toc-meta { color: #888; font-size: 10pt; }

  .lesson { margin-bottom: 20px; }
  .lesson-header {
    background: linear-gradient(135deg, #0d47a1, #1565c0);
    color: #fff;
    padding: 15px 20px;
    border-radius: 8px;
    margin-bottom: 15px;
  }
  .lesson-header h2 { font-size: 16pt; margin-bottom: 4px; }
  .lesson-desc { font-size: 11pt; opacity: 0.9; }
  .lesson-meta { font-size: 9pt; opacity: 0.7; margin-top: 4px; }

  .slide {
    border: 1px solid #e0e0e0;
    border-radius: 6px;
    padding: 12px 15px;
    margin-bottom: 10px;
    break-inside: avoid;
    background: #fafafa;
  }
  .slide-num {
    font-size: 8pt;
    color: #aaa;
    text-align: right;
    margin-bottom: 4px;
  }
  .slide-icon {
    font-weight: 700;
    font-size: 12pt;
    color: #0d47a1;
    margin-bottom: 6px;
  }
  .slide-body { font-size: 11pt; }

  /* Title slide */
  .slide-title {
    text-align: center;
    background: #e3f2fd;
    border-color: #90caf9;
    padding: 20px;
  }
  .slide-title .big-emoji { font-size: 30pt; }
  .slide-title h1 { font-size: 22pt; color: #0d47a1; margin: 5px 0; }
  .slide-title .subtitle { color: #555; font-size: 12pt; }

  /* Situation */
  .slide-situation { background: #f3e5f5; border-color: #ce93d8; }

  /* Rule */
  .slide-rule { background: #e0f7fa; border-color: #80deea; }
  .keyword {
    font-size: 22pt;
    font-weight: 900;
    color: #00838f;
    text-align: center;
    margin: 8px 0 4px;
  }
  .keyword-after { text-align: center; font-size: 10pt; color: #666; font-style: italic; }

  /* Tip */
  .slide-tip { background: #fff3e0; border-color: #ffb74d; }

  /* Example */
  .slide-example { background: #e8f5e9; border-color: #a5d6a7; }
  .qa { padding: 5px 0; }
  .q { font-size: 12pt; font-weight: 600; }
  .q-tr { font-size: 10pt; color: #666; margin-bottom: 4px; }
  .a { font-size: 12pt; }
  .a-tr { font-size: 10pt; color: #666; }

  /* Examples table */
  .examples-table { width: 100%; border-collapse: collapse; font-size: 10pt; }
  .examples-table td { padding: 4px 8px; border-bottom: 1px solid #eee; }
  .ex-emoji { width: 30px; text-align: center; }
  .ex-en { font-weight: 600; }
  .ex-pt { color: #666; }

  /* Comparison */
  .slide-comparison { background: #fce4ec; border-color: #ef9a9a; }
  .comp-grid { display: flex; gap: 10px; margin: 8px 0; align-items: stretch; }
  .comp-left, .comp-right {
    flex: 1;
    padding: 10px;
    border-radius: 6px;
    background: #fff;
    border: 1px solid #ddd;
  }
  .comp-left { border-left: 4px solid #e53935; }
  .comp-right { border-left: 4px solid #43a047; }
  .comp-vs { display: flex; align-items: center; font-weight: 900; color: #999; font-size: 10pt; }
  .comp-label { font-weight: 700; font-size: 10pt; margin-bottom: 4px; }
  .comp-text { font-size: 11pt; }
  .comp-note { font-size: 9pt; color: #777; margin-top: 4px; }
  .comp-explanation { font-size: 10pt; color: #444; background: #fff; padding: 8px; border-radius: 4px; margin-top: 6px; border: 1px dashed #ccc; }

  /* Quiz */
  .slide-quiz { background: #e8eaf6; border-color: #9fa8da; }
  .quiz-question { font-size: 12pt; font-weight: 600; margin-bottom: 8px; }
  .quiz-opt { padding: 4px 10px; margin: 3px 0; border-radius: 4px; font-size: 11pt; }
  .quiz-opt.correct { background: #c8e6c9; font-weight: 700; border-left: 4px solid #43a047; }

  /* Fill blank */
  .slide-fill { background: #fff9c4; border-color: #fff176; }
  .fill-prompt { font-weight: 600; margin-bottom: 4px; }
  .fill-sentence { font-size: 14pt; font-weight: 700; margin: 6px 0; }
  .fill-answer { font-size: 11pt; color: #2e7d32; }

  /* List */
  .slide-list { background: #fffde7; border-color: #ffd54f; }
  .list-items { list-style: none; padding: 0; }
  .list-items li { padding: 3px 0; font-size: 11pt; }

  /* End */
  .slide-end { text-align: center; background: #e8f5e9; border-color: #66bb6a; padding: 15px; }
  .end-text { font-size: 16pt; font-weight: 700; color: #2e7d32; }

  /* Vocabulary */
  .vocab-section {
    margin-top: 15px;
    padding: 12px;
    background: #f5f5f5;
    border-radius: 6px;
    break-inside: avoid;
  }
  .vocab-section h3 { font-size: 13pt; color: #0d47a1; margin-bottom: 8px; }
  .vocab-table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  .vocab-table th {
    background: #0d47a1;
    color: #fff;
    padding: 5px 8px;
    text-align: left;
    font-size: 9pt;
  }
  .vocab-table td { padding: 4px 8px; border-bottom: 1px solid #e0e0e0; }
  .vocab-table tr:nth-child(even) { background: #fafafa; }

  .page-break { page-break-after: always; }

  /* Notes section for editing */
  .notes-section {
    margin-top: 20px;
    border: 2px dashed #ccc;
    border-radius: 8px;
    padding: 20px;
    min-height: 100px;
  }
  .notes-section h4 { color: #999; font-size: 10pt; margin-bottom: 10px; }
  .notes-lines {
    background: repeating-linear-gradient(
      transparent, transparent 24px, #e0e0e0 24px, #e0e0e0 25px
    );
    min-height: 75px;
  }
</style>
</head>
<body>

<div class="module-cover">
  <h1>UNLOCK 2026</h1>
  <div class="module-sub">Módulo ${moduleNum}: ${moduleName}</div>
  <div class="module-stats">${lessons.length} aulas | ${lessons.reduce((s, l) => s + (l.slides?.length || 0), 0)} slides | ${lessons.reduce((s, l) => s + (l.vocabulary?.length || 0), 0)} palavras</div>
</div>

<div class="toc">
  <h2>Índice</h2>
  ${lessons.sort((a, b) => a.order - b.order).map(l => `
    <div class="toc-item">
      <span class="toc-title">${l.emoji} ${l.order}. ${l.title} — ${l.description}</span>
      <span class="toc-meta">${l.slides?.length || 0} slides / ${l.vocabulary?.length || 0} vocab</span>
    </div>`).join('')}
</div>

${lessonsHtml}

</body>
</html>`;
}

// ─── 4. Main ────────────────────────────────────────────────────────────────

async function main() {
  console.log('📖 Parsing lessons...');
  const lessons = parseLessons();
  console.log(`   Found ${lessons.length} lessons`);

  // Filter out invalid entries and group by module
  const validLessons = lessons.filter(l => l && l.module && l.id);
  console.log(`   Valid lessons: ${validLessons.length}`);
  const modules = {};
  for (const l of validLessons) {
    if (!modules[l.module]) modules[l.module] = [];
    modules[l.module].push(l);
  }

  const moduleNums = Object.keys(modules).map(Number).sort((a, b) => a - b);
  console.log(`   Modules: ${moduleNums.join(', ')}`);

  const outDir = path.join(__dirname, 'course-pdfs');
  fs.mkdirSync(outDir, { recursive: true });

  // Generate HTML files first (useful on their own)
  for (const num of moduleNums) {
    const name = MODULE_NAMES[num] || `Modulo ${num}`;
    const safeName = name.replace(/[^a-zA-Z0-9 ()-]/g, '').replace(/\s+/g, '-');
    const htmlFile = path.join(outDir, `Module-${String(num).padStart(2, '0')}-${safeName}.html`);
    const html = buildModuleHTML(num, name, modules[num]);
    fs.writeFileSync(htmlFile, html, 'utf-8');
    console.log(`   ✅ ${path.basename(htmlFile)} (${modules[num].length} lessons)`);
  }

  // Also generate a full course overview
  const overviewHtml = buildOverviewHTML(lessons, modules, moduleNums);
  fs.writeFileSync(path.join(outDir, 'Course-Overview.html'), overviewHtml, 'utf-8');
  console.log('   ✅ Course-Overview.html');

  // Try to convert to PDF with puppeteer-core using existing Chromium
  let puppeteer;
  try {
    puppeteer = await import('puppeteer-core');
  } catch {
    console.log('\n⚠️  puppeteer-core not installed. Installing...');
    const { execSync } = await import('child_process');
    execSync('npm install puppeteer-core', { cwd: __dirname, stdio: 'inherit' });
    puppeteer = await import('puppeteer-core');
  }
  const CHROME_PATH = '/root/.cache/ms-playwright/chromium-1194/chrome-linux/chrome';

  console.log('\n📄 Generating PDFs...');
  const browser = await puppeteer.default.launch({
    headless: true,
    executablePath: CHROME_PATH,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  for (const num of moduleNums) {
    const name = MODULE_NAMES[num] || `Modulo ${num}`;
    const safeName = name.replace(/[^a-zA-Z0-9 ()-]/g, '').replace(/\s+/g, '-');
    const htmlFile = path.join(outDir, `Module-${String(num).padStart(2, '0')}-${safeName}.html`);
    const pdfFile = path.join(outDir, `Module-${String(num).padStart(2, '0')}-${safeName}.pdf`);

    const page = await browser.newPage();
    await page.goto(`file://${htmlFile}`, { waitUntil: 'networkidle0' });
    await page.pdf({
      path: pdfFile,
      format: 'A4',
      printBackground: true,
      margin: { top: '15mm', bottom: '15mm', left: '12mm', right: '12mm' }
    });
    await page.close();
    console.log(`   📄 ${path.basename(pdfFile)}`);
  }

  // Overview PDF
  {
    const page = await browser.newPage();
    await page.goto(`file://${path.join(outDir, 'Course-Overview.html')}`, { waitUntil: 'networkidle0' });
    await page.pdf({
      path: path.join(outDir, 'Course-Overview.pdf'),
      format: 'A4',
      printBackground: true,
      margin: { top: '15mm', bottom: '15mm', left: '12mm', right: '12mm' }
    });
    await page.close();
    console.log('   📄 Course-Overview.pdf');
  }

  await browser.close();
  console.log(`\n🎉 Done! PDFs saved to: ${outDir}/`);
}

function buildOverviewHTML(lessons, modules, moduleNums) {
  const totalSlides = lessons.reduce((s, l) => s + (l.slides?.length || 0), 0);
  const totalVocab = lessons.reduce((s, l) => s + (l.vocabulary?.length || 0), 0);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>UNLOCK 2026 — Visão Geral do Curso</title>
<style>
  @page { size: A4; margin: 15mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 11pt; line-height: 1.5; color: #1a1a2e; }
  .cover { text-align: center; padding: 80px 20px; page-break-after: always; }
  .cover h1 { font-size: 36pt; color: #0d47a1; }
  .cover .sub { font-size: 16pt; color: #555; margin-top: 10px; }
  .cover .stats { margin-top: 40px; font-size: 14pt; color: #777; }
  .cover .stats span { display: inline-block; margin: 0 15px; }
  h2 { font-size: 16pt; color: #0d47a1; margin: 20px 0 10px; border-bottom: 2px solid #0d47a1; padding-bottom: 4px; }
  .module-block { margin-bottom: 25px; break-inside: avoid; }
  .module-title { font-size: 14pt; font-weight: 700; color: #1565c0; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 10pt; margin-bottom: 10px; }
  th { background: #0d47a1; color: #fff; padding: 5px 8px; text-align: left; }
  td { padding: 4px 8px; border-bottom: 1px solid #e0e0e0; }
  tr:nth-child(even) { background: #f5f5f5; }
  .notes { border: 2px dashed #ccc; border-radius: 8px; padding: 20px; margin: 15px 0; min-height: 120px; }
  .notes h4 { color: #999; font-size: 10pt; }
</style>
</head>
<body>

<div class="cover">
  <h1>UNLOCK 2026</h1>
  <div class="sub">Visão Geral do Programa</div>
  <div class="stats">
    <span>📦 ${moduleNums.length} Módulos</span>
    <span>📖 ${lessons.length} Aulas</span>
    <span>🎴 ${totalSlides} Slides</span>
    <span>📚 ${totalVocab} Palavras</span>
  </div>
</div>

<h2>Estrutura do Curso</h2>

${moduleNums.map(num => {
  const name = MODULE_NAMES[num] || `Modulo ${num}`;
  const mLessons = modules[num].sort((a, b) => a.order - b.order);
  return `
  <div class="module-block">
    <div class="module-title">Módulo ${num}: ${name}</div>
    <table>
      <tr><th>#</th><th></th><th>Aula</th><th>Descrição</th><th>Slides</th><th>Vocab</th></tr>
      ${mLessons.map(l => `
        <tr>
          <td>${l.order}</td>
          <td>${l.emoji}</td>
          <td><strong>${l.title}</strong></td>
          <td>${l.description}</td>
          <td>${l.slides?.length || 0}</td>
          <td>${l.vocabulary?.length || 0}</td>
        </tr>`).join('')}
    </table>
    <div class="notes"><h4>✏️ Notas / Mudanças planejadas:</h4></div>
  </div>`;
}).join('')}

</body>
</html>`;
}

main().catch(err => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});
