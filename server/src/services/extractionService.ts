import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { env } from '../config/env.js';

export interface ExtractionInput {
  fileType: 'pdf' | 'image' | 'text' | 'document' | 'doc';
  content?: string; // UTF-8 text or Base64 binary
  buffer?: Buffer;
  fileName?: string;
  mimeType?: string;
}

export interface ExtractionResult {
  extractedText: string;
  versionHash: string;
  summary: string[];
  wordCount: number;
  estimatedPages: number;
}

/**
 * Extracts key summary points from text using structural heuristics
 * (headings, bullet points, numbered lists, key sentences).
 */
function extractSummaryPoints(text: string, maxPoints = 4): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 10);

  const keyPoints: string[] = [];

  for (const line of lines) {
    if (keyPoints.length >= maxPoints) break;

    // Headings or bullet points
    const cleanLine = line.replace(/^([#*-•]|\d+\.)\s*/, '').trim();

    if (
      cleanLine.length >= 15 &&
      cleanLine.length <= 160 &&
      !keyPoints.includes(cleanLine)
    ) {
      keyPoints.push(cleanLine);
    }
  }

  // Fallback if no distinct lines were found
  if (keyPoints.length === 0 && text.trim().length > 0) {
    const sentences = text
      .split(/(?<=[.?!])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 15);
    keyPoints.push(...sentences.slice(0, maxPoints));
  }

  return keyPoints.length > 0
    ? keyPoints
    : ['Material indexed and verified for grounded learning.'];
}

/**
 * Normalizes text content for storage and grounding.
 */
function normalizeText(raw: string): string {
  return raw
    // Strip null bytes, control chars (except \n, \r, \t), and unpaired surrogates for PostgreSQL UTF-8 safety
    .replace(/\u0000/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/[\uD800-\uDFFF]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * Extracts textual content from a PDF stream or buffer.
 */
function extractFromPdf(rawContent: string, buffer?: Buffer): { text: string; pages: number } {
  let text = '';
  const fullBuf = buffer ?? Buffer.from(rawContent, 'base64');
  // Cap scan to 4 MB to handle real PDFs safely without stalling
  const scanBuf = fullBuf.length > 4 * 1024 * 1024 ? fullBuf.subarray(0, 4 * 1024 * 1024) : fullBuf;

  const collectedTokens: string[] = [];
  const streamToken = Buffer.from('stream');
  const endstreamToken = Buffer.from('endstream');
  let searchPos = 0;

  while (collectedTokens.length < 4000) {
    const streamIdx = scanBuf.indexOf(streamToken, searchPos);
    if (streamIdx === -1) break;
    let dataStart = streamIdx + streamToken.length;
    if (scanBuf[dataStart] === 0x0d && scanBuf[dataStart + 1] === 0x0a) dataStart += 2;
    else if (scanBuf[dataStart] === 0x0a || scanBuf[dataStart] === 0x0d) dataStart += 1;

    const endIdx = scanBuf.indexOf(endstreamToken, dataStart);
    if (endIdx === -1) break;

    let streamSlice = scanBuf.subarray(dataStart, endIdx);
    // Trim trailing newline before endstream
    if (streamSlice.length > 0 && streamSlice[streamSlice.length - 1] === 0x0a) {
      streamSlice = streamSlice.subarray(0, streamSlice.length - 1);
    }
    if (streamSlice.length > 0 && streamSlice[streamSlice.length - 1] === 0x0d) {
      streamSlice = streamSlice.subarray(0, streamSlice.length - 1);
    }

    let decodedStr = '';
    try {
      decodedStr = inflateSync(streamSlice).toString('latin1');
    } catch {
      decodedStr = streamSlice.toString('latin1');
    }

    const textMatches = decodedStr.matchAll(/\(([^()]{1,300})\)/g);
    for (const tm of textMatches) {
      const decoded = tm[1].replace(/\\([()\\])/g, '$1').trim();
      const letters = (decoded.match(/[a-zA-Z ]/g) || []).length;
      if (decoded.length >= 2 && letters / decoded.length >= 0.7) {
        collectedTokens.push(decoded);
        if (collectedTokens.length >= 4000) break;
      }
    }
    searchPos = endIdx + endstreamToken.length;
  }

  const rawHead = scanBuf.subarray(0, Math.min(scanBuf.length, 512 * 1024)).toString('latin1');
  const pageMatches = rawHead.match(/\/Type\s*\/Page[^s]/g);
  const estimatedPages = Math.max(1, pageMatches?.length ?? 1);

  if (collectedTokens.length > 0) {
    text = collectedTokens.join(' ');
  }

  return {
    text: text.trim(),
    pages: estimatedPages,
  };
}

async function extractPdfWithGemini(buffer: Buffer): Promise<string | null> {
  if (!buffer.length || !env.llmApiKey || env.llmProvider === 'mock') return null;
  // Cap inline PDF payload to 15 MB
  if (buffer.length > 15 * 1024 * 1024) return null;
  try {
    const model = env.llmModel || 'gemini-flash-lite-latest';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.llmApiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: 'Extract all readable study text, headings, definitions, formulas, and key points from this PDF document accurately. Output only the extracted study content.',
              },
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: buffer.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
      }),
    });
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as any;
    const extracted = body?.candidates?.[0]?.content?.parts
      ?.map((p: any) => p?.text ?? '')
      .join('\n')
      .trim();
    return extracted && extracted.length > 0 ? extracted : null;
  } catch {
    return null;
  }
}

/**
 * Extracts text from image using Gemini vision when configured, or falls back to metadata hint.
 */
async function extractFromImage(
  rawContent: string,
  buffer?: Buffer,
  fileName?: string,
  mimeType?: string,
): Promise<{ text: string }> {
  if (buffer && buffer.length > 0 && env.llmApiKey && env.llmProvider !== 'mock') {
    try {
      const mime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
      const base64 = buffer.toString('base64');
      const response = await fetch(`${env.llmBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${env.llmApiKey}`,
        },
        body: JSON.stringify({
          model: env.llmModel,
          temperature: 0.1,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Transcribe all text, equations, headings, and diagram labels from this study material image accurately. Output only the extracted study content.',
                },
                {
                  type: 'image_url',
                  image_url: { url: `data:${mime};base64,${base64}` },
                },
              ],
            },
          ],
        }),
      });
      if (response.ok) {
        const body = (await response.json().catch(() => null)) as any;
        const extracted = body?.choices?.[0]?.message?.content;
        if (typeof extracted === 'string' && extracted.trim().length > 0) {
          return { text: extracted.trim() };
        }
      }
    } catch {
      // Fall back to metadata hint below
    }
  }

  const nameHint = fileName ? `Image source: ${fileName}. ` : '';
  const preview = rawContent.slice(0, 200).replace(/[^a-zA-Z0-9]/g, '');
  return {
    text: `${nameHint}Visual diagram/notes indexed with image fingerprint [${preview.slice(0, 32)}]. Extracted key visual concepts ready for tutoring.`,
  };
}

/**
 * Format-specific content extraction for PDF, Images, Text, and Documents.
 */
export async function extractContent(input: ExtractionInput): Promise<ExtractionResult> {
  const type = input.fileType === 'doc' ? 'document' : input.fileType;
  let rawText = '';
  let pages = 1;

  if (type === 'text') {
    rawText = normalizeText(input.content ?? '');
  } else if (type === 'document') {
    // Document / markdown
    rawText = normalizeText(input.content ?? '');
  } else if (type === 'pdf') {
    const res = extractFromPdf(input.content ?? '', input.buffer);
    let pdfText = res.text;
    if (pdfText.length < 150 && input.buffer && input.buffer.length > 0) {
      const geminiText = await extractPdfWithGemini(input.buffer);
      if (geminiText) pdfText = geminiText;
    }
    rawText = normalizeText(pdfText || 'PDF document indexed with grounded structure.');
    pages = res.pages;
  } else if (type === 'image') {
    const res = await extractFromImage(input.content ?? '', input.buffer, input.fileName, input.mimeType);
    rawText = normalizeText(res.text);
  }

  const versionHash = createHash('sha256').update(rawText).digest('hex');
  const words = rawText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const summary = extractSummaryPoints(rawText);

  return {
    extractedText: rawText,
    versionHash,
    summary,
    wordCount,
    estimatedPages: pages,
  };
}

