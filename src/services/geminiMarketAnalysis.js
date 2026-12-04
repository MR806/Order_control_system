/**
 * geminiMarketAnalysis.js
 * Analyzes a product image using Gemini 2.5 Flash (Vision + Google Search Grounding)
 * to recommend market pricing in MZN for Maputo, Mozambique.
 */

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

/**
 * Extract MIME type and raw Base64 payload from a Data URL.
 * @param {string} dataUrl
 * @returns {{ mimeType: string, base64Data: string }}
 */
function parseBase64DataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new Error('Nenhuma imagem disponível para análise.');
  }

  const match = dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/s);
  if (!match) {
    throw new Error('Formato de imagem inválido. Carregue uma imagem PNG, JPG ou WEBP.');
  }

  return {
    mimeType: match[1].trim(),
    base64Data: match[2].trim(),
  };
}

/**
 * Strip markdown code fences (e.g. ```json ... ```) and parse JSON safely.
 * @param {string} rawText
 * @returns {object}
 */
function parseGeminiJson(rawText) {
  let cleaned = String(rawText || '').trim();
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('A resposta da IA não retornou um JSON válido.');
  }
}

/**
 * Analyze product market pricing via Gemini 2.5 Flash + Google Search Grounding.
 *
 * @param {object} params
 * @param {string} params.photo - Base64 Data URL of the product photo
 * @param {number} params.manufacturingCost - Base manufacturing cost in MZN
 * @returns {Promise<{
 *   suggestedPrice: number,
 *   minMarketPrice: number,
 *   maxMarketPrice: number,
 *   category: string,
 *   justification: string
 * }>}
 */
export async function analyzeMarketWithGemini({ photo, manufacturingCost }) {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Chave VITE_GEMINI_API_KEY não configurada no ambiente.');
  }

  const { mimeType, base64Data } = parseBase64DataUrl(photo);
  const costFormatted = Number(manufacturingCost || 0).toFixed(2);

  const prompt = `Analise a imagem deste item decorativo ou utilitário produzido em impressão 3D (marca AfroPrint, Maputo, Moçambique). Considere o custo base de fabricação de ${costFormatted} MZN. Pesquise referências de preços de peças similares de decoração, presentes personalizados ou utilidades domésticas vendidas em lojas online, marketplaces e lojas em Maputo (em MZN) ou África do Sul (convertendo ZAR para MZN). Responda apenas com um JSON válido contendo: suggestedPrice (número inteiro em MZN ideal para venda em Maputo), minMarketPrice (número), maxMarketPrice (número), category (sugestão de categoria) e justification (explicação curta de 2 linhas em português justificando o posicionamento de preço).`;

  const response = await fetch(GEMINI_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': import.meta.env.VITE_GEMINI_API_KEY,
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              inline_data: {
                mime_type: mimeType,
                data: base64Data,
              },
            },
            {
              text: prompt,
            },
          ],
        },
      ],
      tools: [{ google_search: {} }],
    }),
  });

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => null);
    const apiMessage = errorPayload?.error?.message;
    throw new Error(apiMessage || `Falha na requisição à API Gemini (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const rawText = parts
    .filter((part) => typeof part?.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();

  if (!rawText) {
    throw new Error('A IA não retornou conteúdo para esta imagem.');
  }

  const parsed = parseGeminiJson(rawText);

  const suggestedPrice = Math.round(Number(parsed.suggestedPrice));
  const minMarketPrice = Math.round(Number(parsed.minMarketPrice));
  const maxMarketPrice = Math.round(Number(parsed.maxMarketPrice));

  if (!Number.isFinite(suggestedPrice) || suggestedPrice <= 0) {
    throw new Error('A IA não retornou um preço sugerido válido.');
  }

  return {
    suggestedPrice,
    minMarketPrice: Number.isFinite(minMarketPrice) && minMarketPrice > 0 ? minMarketPrice : suggestedPrice,
    maxMarketPrice: Number.isFinite(maxMarketPrice) && maxMarketPrice > 0 ? maxMarketPrice : suggestedPrice,
    category: typeof parsed.category === 'string' ? parsed.category.trim() : '',
    justification: typeof parsed.justification === 'string' ? parsed.justification.trim() : '',
  };
}
