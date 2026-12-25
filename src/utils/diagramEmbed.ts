const DIAGRAM_OPEN_PATTERN = /^\s*:::\s*diagram\s*$/i;
const DIAGRAM_CLOSE_PATTERN = /^\s*:::\s*$/;
const DIAGRAM_MARKER_PREFIX = 'GLORIS_DIAGRAM_EMBED_';

export interface DiagramEmbed {
  marker: string;
  num: string;
  title: string;
  image: string;
  alt: string;
  labels: string[];
  note: string;
}

function isFenceLine(line: string): { character: '`' | '~'; length: number } | null {
  const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
  if (!match) return null;
  return {
    character: match[1].startsWith('`') ? '`' : '~',
    length: match[1].length,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeImageUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^https?:\/\/\S+$/i.test(trimmed) || /^\/\S+$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function prepareDiagramBlocks(markdown: string): {
  markdown: string;
  diagrams: DiagramEmbed[];
} {
  const diagrams: DiagramEmbed[] = [];
  const output: string[] = [];
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let activeFence: { character: '`' | '~'; length: number } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = isFenceLine(line);
    if (fence) {
      if (!activeFence) {
        activeFence = fence;
      } else if (activeFence.character === fence.character && fence.length >= activeFence.length) {
        activeFence = null;
      }
      output.push(line);
      continue;
    }

    if (activeFence || !DIAGRAM_OPEN_PATTERN.test(line)) {
      output.push(line);
      continue;
    }

    let endIdx = -1;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (DIAGRAM_CLOSE_PATTERN.test(lines[j])) {
        endIdx = j;
        break;
      }
    }

    if (endIdx === -1) {
      output.push(line);
      continue;
    }

    const fields: Record<string, string> = {};
    for (let j = i + 1; j < endIdx; j += 1) {
      const m = lines[j].match(/^\s*([a-zA-Z]+)\s*:\s*(.*)\s*$/);
      if (m) {
        fields[m[1].toLowerCase()] = m[2].trim();
      }
    }

    const image = sanitizeImageUrl(fields.image ?? '');
    if (!image) {
      for (let j = i; j <= endIdx; j += 1) output.push(lines[j]);
      i = endIdx;
      continue;
    }

    const title = fields.title ?? '';
    const labels = (fields.labels ?? '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    const marker = `${DIAGRAM_MARKER_PREFIX}${diagrams.length}`;
    diagrams.push({
      marker,
      num: fields.num ?? '',
      title,
      image,
      alt: fields.alt || title,
      labels,
      note: fields.note ?? '',
    });

    output.push('', marker, '');
    i = endIdx;
  }

  return { markdown: output.join('\n'), diagrams };
}

export function stripDiagramBlocks(value?: string | null): string {
  if (!value) return '';
  return value.replace(/^\s*:::\s*diagram\s*\n[\s\S]*?^\s*:::\s*$/gim, ' ');
}

export function renderDiagramEmbed(diagram: DiagramEmbed): string {
  const numHtml = diagram.num
    ? `<span class="article-diagram-num">${escapeHtml(diagram.num)}</span>`
    : '';
  const titleHtml = diagram.title
    ? `<span class="article-diagram-title">${escapeHtml(diagram.title)}</span>`
    : '';
  const captionHtml =
    numHtml || titleHtml
      ? `<figcaption class="article-diagram-header">${numHtml}${titleHtml}</figcaption>`
      : '';

  const imgHtml = `<div class="article-diagram-media"><img src="${escapeHtml(diagram.image)}" alt="${escapeHtml(diagram.alt)}" loading="lazy" decoding="async" /></div>`;

  const labelsHtml =
    diagram.labels.length > 0
      ? `<div class="article-diagram-labels" style="--diagram-cols: ${diagram.labels.length}">${diagram.labels
          .map((label) => `<span class="article-diagram-label">${escapeHtml(label)}</span>`)
          .join('')}</div>`
      : '';

  const noteHtml = diagram.note
    ? `<p class="article-diagram-note">${escapeHtml(diagram.note)}</p>`
    : '';

  return `<figure class="article-diagram">${captionHtml}${imgHtml}${labelsHtml}${noteHtml}</figure>`;
}

export function injectDiagramEmbeds(html: string, diagrams: DiagramEmbed[]): string {
  return diagrams.reduce((result, diagram) => {
    const marker = escapeHtml(diagram.marker);
    const rendered = renderDiagramEmbed(diagram);
    return result.replace(new RegExp(`<p>\\s*${marker}\\s*</p>`, 'g'), rendered);
  }, html);
}
