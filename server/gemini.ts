import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { ApiValidationError } from './store.ts';

const USER_AGENT_HEADER = { 'User-Agent': 'aistudio-build' };

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!key) {
    throw new ApiValidationError(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to use Gemini AI features.',
      503
    );
  }
  return key;
}

// Lazy module-scope singletons so server startup never throws if GEMINI_API_KEY is absent until invoked
let sharedAiClient: GoogleGenAI | null = null;
let decisionsAiClient: GoogleGenAI | null = null;
let liveAiClient: GoogleGenAI | null = null;

function getSharedAi(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!sharedAiClient) {
    sharedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return sharedAiClient;
}

function getDecisionsAi(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!decisionsAiClient) {
    // Decisions API is v1beta-only in @google/genai >= 3.2.0
    decisionsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return decisionsAiClient;
}

function getLiveAi(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!liveAiClient) {
    // Live API (BidiGenerateContent) & /voices require v1beta in @google/genai >= 3.0.0
    liveAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return liveAiClient;
}

// Policy regex checking for thermal/cold-chain terminology without blocking unrelated substrings
const STRICT_AI_TEMP_POLICY =
  /\b(temp|temps|temperature|temperatures|thermometer|celsius|fahrenheit)\b|cold.?chain|refrigerat|degrees|°c|°f/i;

export function assertAiPolicyCompliant(text: string): void {
  if (STRICT_AI_TEMP_POLICY.test(text)) {
    throw new ApiValidationError(
      'EcoNova safety policy prohibits thermal or cooling-sensor queries. Evaluate items using category duration limits and visual/hygiene checks.',
      400
    );
  }
}

export function mapGeminiError(err: unknown): ApiValidationError {
  if (err instanceof ApiValidationError) return err;
  const anyErr = err as { status?: number; statusCode?: number; message?: string };
  const msg = anyErr?.message ?? String(err ?? 'Gemini API request failed.');
  const code = anyErr?.status ?? anyErr?.statusCode;

  if (code === 400 || msg.includes('API_KEY_INVALID') || msg.includes('INVALID_ARGUMENT')) {
    return new ApiValidationError(`Gemini request error: ${msg}`, 400);
  }
  if (code === 401 || code === 403 || msg.includes('PERMISSION_DENIED')) {
    return new ApiValidationError(
      'Gemini API access denied. Check your GEMINI_API_KEY configuration in Settings > Secrets.',
      403
    );
  }
  if (code === 404 || msg.includes('NOT_FOUND')) {
    return new ApiValidationError(`Requested Gemini model or endpoint was not found: ${msg}`, 404);
  }
  if (code === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    return new ApiValidationError(
      'Gemini API rate or quota limit reached. Please wait a moment and try again.',
      429
    );
  }
  return new ApiValidationError(msg, code && code >= 400 && code < 600 ? code : 502);
}

export interface GroundedSourceLink {
  url: string;
  title?: string;
}

export interface GroundedPlaceCitation {
  name?: string;
  url: string;
  reviewSnippets?: string[];
}

export interface GroundedAdvisorResult {
  mode: 'search' | 'maps';
  answerText: string;
  sources: GroundedSourceLink[];
  places: GroundedPlaceCitation[];
  model: 'gemini-4-hydrogen';
}

export async function runGroundedAdvisor(params: {
  query: string;
  mode: 'search' | 'maps';
  latitude?: number;
  longitude?: number;
}): Promise<GroundedAdvisorResult> {
  const query = params.query.trim();
  if (!query) {
    throw new ApiValidationError('Please enter a question for the EcoNova advisor.', 400);
  }
  assertAiPolicyCompliant(query);

  const ai = getSharedAi();
  const hasCoords =
    typeof params.latitude === 'number' &&
    typeof params.longitude === 'number' &&
    Number.isFinite(params.latitude) &&
    Number.isFinite(params.longitude);

  const systemInstruction =
    params.mode === 'maps'
      ? 'You are EcoNova Dispatch Advisor for food rescue and organic waste-to-biogas logistics. Recommend real nearby NGOs, community kitchens, charities, markets, or organic composting/biogas sites using grounded Google Maps data. Keep guidance practical and never mention thermal checks or degree readings.'
      : 'You are EcoNova Sustainability & Policy Advisor supporting food donation safety, NGO partnerships, and anaerobic biogas programs in Andhra Pradesh / India. Provide concise, actionable, cited answers using grounded web search results. Never discuss thermal monitoring or cooling hardware.';

  try {
    const tools =
      params.mode === 'maps'
        ? [
            hasCoords
              ? {
                  type: 'google_maps' as const,
                  latitude: params.latitude,
                  longitude: params.longitude,
                }
              : { type: 'google_maps' as const },
          ]
        : [{ type: 'google_search' as const }];

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: query,
      system_instruction: systemInstruction,
      tools,
      store: false,
    });

    const sourcesByUrl = new Map<string, GroundedSourceLink>();
    const placesByUrl = new Map<string, GroundedPlaceCitation>();

    for (const step of interaction.steps ?? []) {
      const anyStep = step as unknown as {
        type?: string;
        result?: Array<{
          places?: Array<{
            name?: string;
            url?: string;
            review_snippets?: Array<{ content?: string } | string>;
          }>;
        }>;
        content?: Array<{
          type?: string;
          annotations?: Array<{
            type?: string;
            url?: string;
            title?: string;
            name?: string;
            review_snippets?: Array<{ content?: string } | string>;
          }>;
        }>;
      };

      if (anyStep.type === 'google_maps_result') {
        for (const res of anyStep.result ?? []) {
          for (const place of res.places ?? []) {
            if (place.url) {
              const snippets = (place.review_snippets ?? [])
                .map((s) => (typeof s === 'string' ? s : s?.content ?? ''))
                .filter(Boolean);
              placesByUrl.set(place.url, {
                name: place.name,
                url: place.url,
                reviewSnippets: snippets.length > 0 ? snippets : undefined,
              });
            }
          }
        }
      } else if (anyStep.type === 'model_output') {
        for (const block of anyStep.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'place_citation' && ann.url && !placesByUrl.has(ann.url)) {
                const snippets = (ann.review_snippets ?? [])
                  .map((s) => (typeof s === 'string' ? s : s?.content ?? ''))
                  .filter(Boolean);
                placesByUrl.set(ann.url, {
                  name: ann.name,
                  url: ann.url,
                  reviewSnippets: snippets.length > 0 ? snippets : undefined,
                });
              } else if (ann.type === 'url_citation' && ann.url) {
                if (!sourcesByUrl.has(ann.url)) {
                  sourcesByUrl.set(ann.url, { url: ann.url, title: ann.title });
                }
                if (params.mode === 'maps' && !placesByUrl.has(ann.url)) {
                  placesByUrl.set(ann.url, { name: ann.title, url: ann.url });
                }
              }
            }
          }
        }
      }
    }

    return {
      mode: params.mode,
      answerText: interaction.output_text?.trim() || 'No grounded answer returned.',
      sources: Array.from(sourcesByUrl.values()),
      places: Array.from(placesByUrl.values()),
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface DecisionTriageResult {
  model: 'gemini-decision-2';
  eligibleForHumanConsumption: {
    probabilityYes: number;
    confidence: number;
    passed: boolean;
  };
  recommendedPathway: {
    choice: string;
    confidence: number;
    probabilities: Record<string, number>;
  };
  urgencyScore: {
    score: number;
    normalized: number;
    confidence: number;
    topLabel: string;
    legend: Record<string, string>;
    probabilities: Record<string, number>;
  };
  totalOutputTokens: number;
}

const URGENCY_CRITERIA = [
  'Low urgency: shelf-stable packaged pantry items with 24+ safe hours left.',
  'Moderate urgency: baked goods or firm produce with 8 to 24 safe hours left.',
  'High urgency: freshly prepared cooked meals or mixed batches with under 6 hours left.',
  'Critical urgency: less than 2 hours remaining or unsuitable/spoiling stock needing immediate routing.',
];

export async function runDecisionTriage(params: {
  title: string;
  category: string;
  donorName?: string;
  quantityLabel?: string;
  preparedHoursAgo?: number;
  maxSafeHours?: number;
  checklistVerified?: boolean;
  notes?: string;
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
}): Promise<DecisionTriageResult> {
  const title = params.title.trim();
  if (!title) {
    throw new ApiValidationError('Batch title or description is required for Decision triage.', 400);
  }

  assertAiPolicyCompliant(`${title} ${params.notes ?? ''} ${params.category}`);

  const decisionsAi = getDecisionsAi();

  const structuredBatch = {
    title,
    category: params.category,
    donor: params.donorName || 'Verified EcoNova Partner',
    quantity: params.quantityLabel || 'Unspecified quantity',
    hoursSincePrepared:
      typeof params.preparedHoursAgo === 'number' ? params.preparedHoursAgo : null,
    categorySafeLimitHours:
      typeof params.maxSafeHours === 'number' ? params.maxSafeHours : null,
    hygieneChecklistConfirmed: Boolean(params.checklistVerified),
    notes: params.notes?.trim() || '',
  };

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | {
        type: 'image';
        data: string;
        mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
        resolution: 'low';
      }
  > = [
    {
      type: 'text',
      text: `EcoNova surplus batch metadata:\n${JSON.stringify(structuredBatch)}`,
    },
  ];

  if (params.imageBase64 && params.imageMimeType) {
    inputBlocks.push({
      type: 'image',
      data: params.imageBase64,
      mime_type: params.imageMimeType,
      resolution: 'low',
    });
  }

  try {
    const result = await decisionsAi.decisions.create({
      model: 'gemini-decision-2',
      input: inputBlocks,
      questions: {
        human_consumption_eligible: {
          type: 'noul',
          instructions:
            'Based on category safe hour limits, preparation timing, cleanliness notes, and any attached image, is this batch safe and suitable for human food donation rather than biogas disposal?',
          criteria: {
            true_description:
              'Edible food within safe duration window, unspoiled, properly covered/packaged, and suitable for NGO/community distribution.',
            false_description:
              'Expired past safe window, visibly spoiled, inedible trimmings/peels, or unsafe organic waste suited for anaerobic biogas.',
          },
        },
        recommended_pathway: {
          type: 'choice',
          instructions:
            'Select the primary EcoNova operational routing action for this batch.',
          criteria: {
            priority_ngo_donation:
              'Edible cooked meals or fresh produce within safe limits needing immediate NGO pickup.',
            bulk_pantry_distribution:
              'Baked goods or shelf-stable packaged food ready for scheduled community pantry distribution.',
            biogas_digester_routing:
              'Inedible scraps, expired stock, peels, or bakery rejects to route to an anaerobic biogas facility.',
            supervisor_review:
              'Insufficient evidence or mixed cues requiring a human operator check before routing.',
          },
        },
        dispatch_urgency: {
          type: 'score',
          instructions:
            'Score dispatch urgency from 0 (lowest) to 3 (critical) based on spoilage speed and remaining safe hours.',
          criteria: URGENCY_CRITERIA,
        },
      },
    });

    if (!result.answers) {
      throw new ApiValidationError(
        'Decisions API could not evaluate this input (blocked or empty answer set).',
        400
      );
    }

    const humanAns = result.answers.human_consumption_eligible;
    const pathwayAns = result.answers.recommended_pathway;
    const urgencyAns = result.answers.dispatch_urgency;

    if (
      humanAns?.type !== 'noul' ||
      pathwayAns?.type !== 'choice' ||
      urgencyAns?.type !== 'score'
    ) {
      throw new ApiValidationError('Unexpected response structure from Decisions API.', 502);
    }

    const topLevelIdx = Object.entries(urgencyAns.probabilities).sort(
      ([, a], [, b]) => b - a
    )[0]?.[0];

    return {
      model: 'gemini-decision-2',
      eligibleForHumanConsumption: {
        probabilityYes: humanAns.noul,
        confidence: humanAns.confidence,
        passed: humanAns.noul >= 0.6,
      },
      recommendedPathway: {
        choice: pathwayAns.confidence >= 0.45 ? pathwayAns.choice : 'supervisor_review',
        confidence: pathwayAns.confidence,
        probabilities: pathwayAns.probabilities,
      },
      urgencyScore: {
        score: urgencyAns.score,
        normalized: Number((urgencyAns.score / (URGENCY_CRITERIA.length - 1)).toFixed(3)),
        confidence: urgencyAns.confidence,
        topLabel: topLevelIdx ? urgencyAns.legend[topLevelIdx] ?? URGENCY_CRITERIA[0] : URGENCY_CRITERIA[0],
        legend: urgencyAns.legend,
        probabilities: urgencyAns.probabilities,
      },
      totalOutputTokens: result.usage?.total_output_tokens ?? 0,
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface LiveVoicePreset {
  id: string;
  displayName: string;
  gender?: string;
  languageCode?: string;
  description?: string;
}

const FALLBACK_LIVE_VOICES: LiveVoicePreset[] = [
  { id: 'Zephyr', displayName: 'Zephyr', gender: 'neutral', languageCode: 'en-US', description: 'Bright, clear dispatcher voice' },
  { id: 'Puck', displayName: 'Puck', gender: 'male', languageCode: 'en-US', description: 'Energetic, upbeat logistics assistant' },
  { id: 'Kore', displayName: 'Kore', gender: 'female', languageCode: 'en-US', description: 'Firm, calm operations lead' },
  { id: 'Charon', displayName: 'Charon', gender: 'male', languageCode: 'en-US', description: 'Informative, steady coordinator' },
  { id: 'Fenrir', displayName: 'Fenrir', gender: 'male', languageCode: 'en-US', description: 'Warm, grounded field assistant' },
];

export async function listLiveVoices(): Promise<LiveVoicePreset[]> {
  try {
    const liveAi = getLiveAi();
    const res = await liveAi.voices.list({
      type: ['prebuilt'],
      language_code: ['en-US', 'en-IN'],
      page_size: 25,
    });
    const list = (res.voices ?? []).map((v) => ({
      id: v.id ?? 'Zephyr',
      displayName: v.display_name ?? v.id ?? 'Zephyr',
      gender: v.gender,
      languageCode: Array.isArray(v.language_code) ? v.language_code[0] : v.language_code,
      description: v.description,
    }));
    return list.length > 0 ? list : FALLBACK_LIVE_VOICES;
  } catch {
    return FALLBACK_LIVE_VOICES;
  }
}

export async function connectEcoNovaLiveSession(params: {
  voiceName?: string;
  liveSummaryText: string;
  onAudioChunk: (base64Pcm24k: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onInterrupted: () => void;
  onError: (msg: string) => void;
  onClose: () => void;
  onGetLiveSnapshot: () => Record<string, unknown>;
}) {
  const liveAi = getLiveAi();
  const chosenVoice = params.voiceName?.trim() || 'Zephyr';

  const getActiveQueueTool: FunctionDeclaration = {
    name: 'getEcoNovaDispatchSnapshot',
    description:
      'Returns the latest active food listings, urgent tracking pickups, and biogas processing batches in EcoNova.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  };

  const session = await liveAi.live.connect({
    model: 'gemini-4-live',
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: chosenVoice },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [{ functionDeclarations: [getActiveQueueTool] }],
      systemInstruction:
        'You are the EcoNova Voice Dispatch Assistant helping donors, NGOs, and biogas plant operators in Bhimavaram coordinate surplus food recovery and organic waste-to-biogas routing. Be concise, warm, and action-oriented. Never discuss thermal monitoring, thermometers, or degree readings. Current operational context: ' +
        params.liveSummaryText,
    },
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        const content = message.serverContent;
        if (content?.interrupted) {
          params.onInterrupted();
        }
        if (content?.inputTranscription?.text) {
          params.onInputTranscript(content.inputTranscription.text);
        }
        if (content?.outputTranscription?.text) {
          params.onOutputTranscript(content.outputTranscription.text);
        }
        for (const part of content?.modelTurn?.parts ?? []) {
          if (part.inlineData?.data) {
            params.onAudioChunk(part.inlineData.data);
          }
        }
        for (const call of message.toolCall?.functionCalls ?? []) {
          if (call.name === 'getEcoNovaDispatchSnapshot') {
            session.sendToolResponse({
              functionResponses: [
                {
                  id: call.id,
                  name: call.name,
                  response: { result: params.onGetLiveSnapshot() },
                },
              ],
            });
          }
        }
      },
      onerror: (e: unknown) => {
        params.onError(e instanceof Error ? e.message : 'Live voice stream encountered an error.');
      },
      onclose: () => {
        params.onClose();
      },
    },
  });

  return session;
}

// ============================================================================
// EcoNova AI Layer — Context Chat, Vision Photo Analysis, Smart Recommendations,
// Impact Summaries, and Natural-Language Smart Search (all via gemini-4-hydrogen)
// ============================================================================

export interface EcoNovaChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

function buildEcoNovaChatSystemInstruction(
  locale: 'en' | 'te',
  contextSnapshot: Record<string, unknown>
): string {
  const langRule =
    locale === 'te'
      ? 'Respond primarily in natural, clear Telugu (తెలుగు) unless the user explicitly writes in English, in which case mirror the user language.'
      : 'Respond in the same language as the user message (English or Telugu తెలుగు).';

  return [
    'Your name is ECO NOVA. You are a smart operations copilot for a Two-Pathway Food Recovery & Waste-to-Biogas platform operating in Bhimavaram, Andhra Pradesh.',
    langRule,
    'Always prioritize Pathway 1 (Food Donation for safe human consumption) before Pathway 2 (Waste-to-Biogas anaerobic digestion).',
    'STRICT POLICY: Never mention, suggest, or fabricate temperature readings, thermometers, Celsius/Fahrenheit values, or cold-chain logs. Use category safe-duration windows (Cooked Meals 4h, Fresh Produce 24h, Baked Goods 36h, Packaged Items 72h) and the 3-item hygiene checklist.',
    'Answer concisely (2–5 short sentences or clean bullet points) using ONLY the live operational context provided below when citing tracking IDs, counts, plants, or NGOs. If a requested tracking ID is not present in the context, state that clearly.',
    'Always remind users to verify AI suggestions before confirming physical handoffs when giving routing advice.',
    `LIVE_ECONOVA_CONTEXT_JSON:\n${JSON.stringify(contextSnapshot)}`,
  ].join('\n\n');
}

export async function runContextChat(params: {
  message: string;
  history: EcoNovaChatMessage[];
  locale: 'en' | 'te';
  contextSnapshot: Record<string, unknown>;
}): Promise<{ reply: string; model: 'gemini-4-hydrogen' }> {
  const message = params.message.trim();
  if (!message) {
    throw new ApiValidationError('Please enter a message.', 400);
  }
  if (message.length > 1000) {
    throw new ApiValidationError('Message must be 1,000 characters or fewer.', 400);
  }
  assertAiPolicyCompliant(message);

  const ai = getSharedAi();
  const safeHistory = (params.history ?? []).slice(-8).filter(
    (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()
  );

  const inputBlocks = [
    ...safeHistory.map((m) => ({
      type: m.role === 'user' ? ('user_input' as const) : ('model_output' as const),
      content: [{ type: 'text' as const, text: m.content.trim().slice(0, 1200) }],
    })),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: message }],
    },
  ];

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: inputBlocks,
      system_instruction: buildEcoNovaChatSystemInstruction(params.locale, params.contextSnapshot),
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    return {
      reply: interaction.output_text?.trim() || 'No response generated.',
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export async function streamContextChat(params: {
  message: string;
  history: EcoNovaChatMessage[];
  locale: 'en' | 'te';
  contextSnapshot: Record<string, unknown>;
  onDelta: (textChunk: string) => void;
}): Promise<string> {
  const message = params.message.trim();
  if (!message) {
    throw new ApiValidationError('Please enter a message.', 400);
  }
  if (message.length > 1000) {
    throw new ApiValidationError('Message must be 1,000 characters or fewer.', 400);
  }
  assertAiPolicyCompliant(message);

  const ai = getSharedAi();
  const safeHistory = (params.history ?? []).slice(-8).filter(
    (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()
  );

  const inputBlocks = [
    ...safeHistory.map((m) => ({
      type: m.role === 'user' ? ('user_input' as const) : ('model_output' as const),
      content: [{ type: 'text' as const, text: m.content.trim().slice(0, 1200) }],
    })),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: message }],
    },
  ];

  try {
    const stream = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: inputBlocks,
      system_instruction: buildEcoNovaChatSystemInstruction(params.locale, params.contextSnapshot),
      generation_config: { thinking_level: 'low' },
      stream: true,
      store: false,
    });

    let full = '';
    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        full += event.delta.text;
        params.onDelta(event.delta.text);
      }
    }
    return full.trim();
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface PhotoAnalysisResult {
  suggestedCategory: 'cooked-meals' | 'baked-goods' | 'fresh-produce' | 'packaged-items' | 'organic-waste';
  suggestedWasteType?: 'Vegetable Peels & Trimmings' | 'Expired Cooked Food' | 'Bakery Waste' | 'Mixed Organic';
  suggestedTitle: string;
  recommendedPathway: 'Food Donation' | 'Waste-to-Biogas';
  conditionNotes: string;
  packagingObserved: string;
  estimatedQuantityHint: string;
  confidencePct: number;
  disclaimer: string;
  model: 'gemini-4-hydrogen';
}

export async function runAnalyzePhoto(params: {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  hintText?: string;
}): Promise<PhotoAnalysisResult> {
  if (!params.imageBase64) {
    throw new ApiValidationError('A valid image is required for AI photo analysis.', 400);
  }
  if (params.hintText) {
    assertAiPolicyCompliant(params.hintText);
  }

  const ai = getSharedAi();
  const promptText = [
    'Inspect this photo of food or organic waste for EcoNova (Bhimavaram two-pathway platform).',
    'Classify it into one category: cooked-meals, baked-goods, fresh-produce, packaged-items, or organic-waste.',
    'Recommend pathway: "Food Donation" ONLY if visually edible, intact, and clean; otherwise recommend "Waste-to-Biogas" (e.g., peels, trimmings, scraps, crushed/spoiled items).',
    'Do NOT mention temperatures, thermometers, Celsius/Fahrenheit, or refrigeration.',
    params.hintText ? `User context note: ${params.hintText.trim().slice(0, 300)}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: [
        {
          type: 'image',
          mime_type: params.mimeType,
          data: params.imageBase64,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      system_instruction:
        'You are EcoNova visual inspection assistant. Return strictly structured JSON assessing visible food/waste category, condition, packaging, and pathway. Never reference thermal readings or cooling hardware.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            suggestedCategory: {
              type: 'string',
              enum: ['cooked-meals', 'baked-goods', 'fresh-produce', 'packaged-items', 'organic-waste'],
            },
            suggestedWasteType: {
              type: 'string',
              enum: [
                'Vegetable Peels & Trimmings',
                'Expired Cooked Food',
                'Bakery Waste',
                'Mixed Organic',
              ],
            },
            suggestedTitle: { type: 'string' },
            recommendedPathway: {
              type: 'string',
              enum: ['Food Donation', 'Waste-to-Biogas'],
            },
            conditionNotes: { type: 'string' },
            packagingObserved: { type: 'string' },
            estimatedQuantityHint: { type: 'string' },
            confidencePct: { type: 'number' },
          },
          required: [
            'suggestedCategory',
            'suggestedTitle',
            'recommendedPathway',
            'conditionNotes',
            'packagingObserved',
            'estimatedQuantityHint',
            'confidencePct',
          ],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<PhotoAnalysisResult>;
    const validCategories = [
      'cooked-meals',
      'baked-goods',
      'fresh-produce',
      'packaged-items',
      'organic-waste',
    ] as const;
    const cat = validCategories.includes(parsed.suggestedCategory as (typeof validCategories)[number])
      ? (parsed.suggestedCategory as PhotoAnalysisResult['suggestedCategory'])
      : 'cooked-meals';
    const pathway: PhotoAnalysisResult['recommendedPathway'] =
      parsed.recommendedPathway === 'Waste-to-Biogas' || cat === 'organic-waste'
        ? 'Waste-to-Biogas'
        : 'Food Donation';

    return {
      suggestedCategory: cat,
      suggestedWasteType: parsed.suggestedWasteType,
      suggestedTitle: String(parsed.suggestedTitle || 'Inspected Surplus Batch').slice(0, 120),
      recommendedPathway: pathway,
      conditionNotes: String(parsed.conditionNotes || 'Visual check complete. Verify hygiene manually.').slice(0, 260),
      packagingObserved: String(parsed.packagingObserved || 'Standard container / loose batch').slice(0, 120),
      estimatedQuantityHint: String(parsed.estimatedQuantityHint || 'Estimate weight or meals before posting').slice(0, 100),
      confidencePct: Math.max(0, Math.min(100, Math.round(Number(parsed.confidencePct ?? 75)))),
      disclaimer: 'AI suggestion — please verify visually and confirm the 3-item checklist before handoff.',
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface SmartRecommendationResult {
  headline: string;
  recommendation: string;
  bestMatchName: string;
  bestMatchType: 'NGO / Receiver' | 'Biogas Facility' | 'Volunteer Pickup';
  pickupOrderAdvice: string;
  fallbackEscalation: string;
  urgencyLevel: 'Critical' | 'High' | 'Moderate' | 'Low';
  disclaimer: string;
  model: 'gemini-4-hydrogen';
}

export async function runSmartRecommendation(params: {
  entry: Record<string, unknown>;
  candidates: Record<string, unknown>;
  locale: 'en' | 'te';
}): Promise<SmartRecommendationResult> {
  assertAiPolicyCompliant(JSON.stringify(params.entry));

  const ai = getSharedAi();
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: JSON.stringify({
        entry: params.entry,
        candidates: params.candidates,
        outputLanguage: params.locale === 'te' ? 'Telugu (తెలుగు)' : 'English',
      }),
      system_instruction:
        'You are EcoNova Dispatch Optimizer. Return a concise 1–2 line routing recommendation selecting the best NGO receiver or authorized biogas facility by distance, capacity, category compatibility, and safe-duration urgency. Include pickup order guidance and fallback escalation if unclaimed. Never mention temperatures, thermometers, or cooling hardware.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            recommendation: { type: 'string' },
            bestMatchName: { type: 'string' },
            bestMatchType: {
              type: 'string',
              enum: ['NGO / Receiver', 'Biogas Facility', 'Volunteer Pickup'],
            },
            pickupOrderAdvice: { type: 'string' },
            fallbackEscalation: { type: 'string' },
            urgencyLevel: {
              type: 'string',
              enum: ['Critical', 'High', 'Moderate', 'Low'],
            },
          },
          required: [
            'headline',
            'recommendation',
            'bestMatchName',
            'bestMatchType',
            'pickupOrderAdvice',
            'fallbackEscalation',
            'urgencyLevel',
          ],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<SmartRecommendationResult>;
    return {
      headline: String(parsed.headline || 'Dispatch Recommendation'),
      recommendation: String(parsed.recommendation || 'Verify safe duration window and assign the nearest partner.'),
      bestMatchName: String(parsed.bestMatchName || 'Nearest Verified Partner'),
      bestMatchType:
        parsed.bestMatchType === 'Biogas Facility' || parsed.bestMatchType === 'Volunteer Pickup'
          ? parsed.bestMatchType
          : 'NGO / Receiver',
      pickupOrderAdvice: String(parsed.pickupOrderAdvice || 'Prioritize shortest remaining safe window first.'),
      fallbackEscalation: String(parsed.fallbackEscalation || 'Reroute unclaimed expired food directly to biogas.'),
      urgencyLevel:
        parsed.urgencyLevel === 'Critical' ||
        parsed.urgencyLevel === 'High' ||
        parsed.urgencyLevel === 'Moderate'
          ? parsed.urgencyLevel
          : 'Low',
      disclaimer: 'AI suggestion — please verify before confirming handoff.',
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface ImpactSummaryResult {
  scope: 'dashboard' | 'tracking';
  headline: string;
  summary: string;
  highlights: string[];
  delaysOrRisks: string[];
  suggestedActions: string[];
  model: 'gemini-4-hydrogen';
}

export async function runImpactSummary(params: {
  scope: 'dashboard' | 'tracking';
  metricsSnapshot: Record<string, unknown>;
  locale: 'en' | 'te';
}): Promise<ImpactSummaryResult> {
  const ai = getSharedAi();
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: JSON.stringify({
        scope: params.scope,
        outputLanguage: params.locale === 'te' ? 'Telugu (తెలుగు)' : 'English',
        metrics: params.metricsSnapshot,
      }),
      system_instruction:
        'You are EcoNova Impact Analyst. Summarize the provided dashboard or tracking log metrics into a crisp, plain-language executive summary covering meals/kg saved, CO₂e avoided, any pending delays/urgency risks, and 2–3 actionable next steps. Use ONLY the numbers provided. Never mention temperatures or thermal logs.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            summary: { type: 'string' },
            highlights: { type: 'array', items: { type: 'string' } },
            delaysOrRisks: { type: 'array', items: { type: 'string' } },
            suggestedActions: { type: 'array', items: { type: 'string' } },
          },
          required: ['headline', 'summary', 'highlights', 'delaysOrRisks', 'suggestedActions'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<ImpactSummaryResult>;
    return {
      scope: params.scope,
      headline: String(parsed.headline || 'EcoNova Impact Summary'),
      summary: String(parsed.summary || ''),
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights.map(String) : [],
      delaysOrRisks: Array.isArray(parsed.delaysOrRisks) ? parsed.delaysOrRisks.map(String) : [],
      suggestedActions: Array.isArray(parsed.suggestedActions)
        ? parsed.suggestedActions.map(String)
        : [],
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface SmartSearchFilterResult {
  pathway: 'all' | 'Food Donation' | 'Waste-to-Biogas';
  status:
    | 'all'
    | 'Pending / Logged'
    | 'Confirmed / Assigned'
    | 'In Transit / Picked Up'
    | 'Completed / Delivered'
    | 'Cancelled / Rerouted';
  maxDistanceKm: number | null;
  searchQuery: string;
  sortBy: 'urgency' | 'newest';
  interpretation: string;
  model: 'gemini-4-hydrogen';
}

export async function runSmartSearchParse(query: string): Promise<SmartSearchFilterResult> {
  const cleaned = query.trim();
  if (!cleaned) {
    throw new ApiValidationError('Enter a natural-language search query.', 400);
  }
  if (cleaned.length > 240) {
    throw new ApiValidationError('Smart Search query must be 240 characters or fewer.', 400);
  }
  assertAiPolicyCompliant(cleaned);

  const ai = getSharedAi();
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: cleaned,
      system_instruction:
        'Convert the user natural-language tracking query into structured filter values for EcoNova. Valid pathways: all, Food Donation, Waste-to-Biogas. Valid statuses: all, Pending / Logged, Confirmed / Assigned, In Transit / Picked Up, Completed / Delivered, Cancelled / Rerouted. Set maxDistanceKm to a number only if user mentions distance (e.g., "within 5 km" -> 5), else null. Keep searchQuery short for keyword matching (or empty string if query is purely filter-based).',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            pathway: { type: 'string', enum: ['all', 'Food Donation', 'Waste-to-Biogas'] },
            status: {
              type: 'string',
              enum: [
                'all',
                'Pending / Logged',
                'Confirmed / Assigned',
                'In Transit / Picked Up',
                'Completed / Delivered',
                'Cancelled / Rerouted',
              ],
            },
            maxDistanceKm: { type: ['number', 'null'] },
            searchQuery: { type: 'string' },
            sortBy: { type: 'string', enum: ['urgency', 'newest'] },
            interpretation: { type: 'string' },
          },
          required: ['pathway', 'status', 'searchQuery', 'sortBy', 'interpretation'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<SmartSearchFilterResult>;
    const maxDist =
      typeof parsed.maxDistanceKm === 'number' && Number.isFinite(parsed.maxDistanceKm) && parsed.maxDistanceKm > 0
        ? Math.min(100, parsed.maxDistanceKm)
        : null;

    return {
      pathway:
        parsed.pathway === 'Food Donation' || parsed.pathway === 'Waste-to-Biogas'
          ? parsed.pathway
          : 'all',
      status:
        parsed.status === 'Pending / Logged' ||
        parsed.status === 'Confirmed / Assigned' ||
        parsed.status === 'In Transit / Picked Up' ||
        parsed.status === 'Completed / Delivered' ||
        parsed.status === 'Cancelled / Rerouted'
          ? parsed.status
          : 'all',
      maxDistanceKm: maxDist,
      searchQuery: String(parsed.searchQuery ?? '').slice(0, 80),
      sortBy: parsed.sortBy === 'newest' ? 'newest' : 'urgency',
      interpretation: String(parsed.interpretation || `Filtered for "${cleaned}"`).slice(0, 160),
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export type WasteRecognitionCategory =
  | 'Biodegradable'
  | 'Non-biodegradable'
  | 'Recyclable'
  | 'Plastic'
  | 'Paper'
  | 'Glass'
  | 'Metal'
  | 'Food waste'
  | 'Hazardous waste';

export interface WasteRecognitionResult {
  detectedCategory: WasteRecognitionCategory;
  secondaryCategories: WasteRecognitionCategory[];
  confidenceScore: number;
  isUnclearImage: boolean;
  unclearReason?: string;
  itemName: string;
  collectionCategory: string;
  handlingType: 'Recyclable' | 'Compostable' | 'Special Handling' | 'Biogas / Organic';
  disposalInstructions: string[];
  segregationTip: string;
  suggestedEcoNovaPathway: 'Food Donation' | 'Waste-to-Biogas' | 'Recycling Pickup' | 'Hazardous Disposal';
  disclaimer: string;
  model: 'gemini-4-hydrogen';
}

const ALL_WASTE_CATEGORIES: WasteRecognitionCategory[] = [
  'Biodegradable',
  'Non-biodegradable',
  'Recyclable',
  'Plastic',
  'Paper',
  'Glass',
  'Metal',
  'Food waste',
  'Hazardous waste',
];

export async function runWasteRecognition(params: {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  note?: string;
}): Promise<WasteRecognitionResult> {
  if (!params.imageBase64) {
    throw new ApiValidationError('Please capture or upload a valid waste photo.', 400);
  }
  if (params.note) {
    assertAiPolicyCompliant(params.note);
  }

  const ai = getSharedAi();
  const prompt = [
    'Identify the primary waste item shown in this photograph.',
    'Classify it strictly into one of these 9 categories: Biodegradable, Non-biodegradable, Recyclable, Plastic, Paper, Glass, Metal, Food waste, Hazardous waste.',
    'If the image is blurry, too dark, obstructed, or does not clearly show waste, set isUnclearImage=true and explain why in unclearReason.',
    'Provide clear, practical step-by-step disposal instructions, the recommended collection bin/category, and whether it is Recyclable, Compostable, Biogas / Organic, or requires Special Handling.',
    'Do NOT mention temperatures, thermometers, Celsius/Fahrenheit, or refrigeration.',
    params.note ? `User note: ${params.note.trim().slice(0, 240)}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: [
        {
          type: 'image',
          mime_type: params.mimeType,
          data: params.imageBase64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      system_instruction:
        'You are ECO NOVA Waste Recognition Vision AI. Analyze waste photos strictly from visual evidence and output valid JSON matching the schema. Never invent detections when the photo is unclear. Never reference temperatures or thermal readings.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detectedCategory: { type: 'string', enum: ALL_WASTE_CATEGORIES },
            secondaryCategories: {
              type: 'array',
              items: { type: 'string', enum: ALL_WASTE_CATEGORIES },
            },
            confidenceScore: { type: 'number' },
            isUnclearImage: { type: 'boolean' },
            unclearReason: { type: 'string' },
            itemName: { type: 'string' },
            collectionCategory: { type: 'string' },
            handlingType: {
              type: 'string',
              enum: ['Recyclable', 'Compostable', 'Special Handling', 'Biogas / Organic'],
            },
            disposalInstructions: { type: 'array', items: { type: 'string' } },
            segregationTip: { type: 'string' },
            suggestedEcoNovaPathway: {
              type: 'string',
              enum: ['Food Donation', 'Waste-to-Biogas', 'Recycling Pickup', 'Hazardous Disposal'],
            },
          },
          required: [
            'detectedCategory',
            'confidenceScore',
            'isUnclearImage',
            'itemName',
            'collectionCategory',
            'handlingType',
            'disposalInstructions',
            'segregationTip',
            'suggestedEcoNovaPathway',
          ],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<WasteRecognitionResult>;
    const cat = ALL_WASTE_CATEGORIES.includes(parsed.detectedCategory as WasteRecognitionCategory)
      ? (parsed.detectedCategory as WasteRecognitionCategory)
      : 'Non-biodegradable';

    const secondary = Array.isArray(parsed.secondaryCategories)
      ? parsed.secondaryCategories.filter((c): c is WasteRecognitionCategory =>
          ALL_WASTE_CATEGORIES.includes(c as WasteRecognitionCategory)
        )
      : [];

    const handling: WasteRecognitionResult['handlingType'] =
      parsed.handlingType === 'Recyclable' ||
      parsed.handlingType === 'Compostable' ||
      parsed.handlingType === 'Special Handling' ||
      parsed.handlingType === 'Biogas / Organic'
        ? parsed.handlingType
        : cat === 'Hazardous waste'
        ? 'Special Handling'
        : cat === 'Food waste' || cat === 'Biodegradable'
        ? 'Compostable'
        : 'Recyclable';

    const pathway: WasteRecognitionResult['suggestedEcoNovaPathway'] =
      parsed.suggestedEcoNovaPathway === 'Food Donation' ||
      parsed.suggestedEcoNovaPathway === 'Waste-to-Biogas' ||
      parsed.suggestedEcoNovaPathway === 'Recycling Pickup' ||
      parsed.suggestedEcoNovaPathway === 'Hazardous Disposal'
        ? parsed.suggestedEcoNovaPathway
        : cat === 'Hazardous waste'
        ? 'Hazardous Disposal'
        : cat === 'Food waste'
        ? 'Waste-to-Biogas'
        : 'Recycling Pickup';

    return {
      detectedCategory: cat,
      secondaryCategories: secondary.slice(0, 3),
      confidenceScore: Math.max(0, Math.min(100, Math.round(Number(parsed.confidenceScore ?? 0)))),
      isUnclearImage: Boolean(parsed.isUnclearImage),
      unclearReason: parsed.unclearReason ? String(parsed.unclearReason).slice(0, 220) : undefined,
      itemName: String(parsed.itemName || 'Unidentified Item').slice(0, 100),
      collectionCategory: String(parsed.collectionCategory || cat).slice(0, 80),
      handlingType: handling,
      disposalInstructions: Array.isArray(parsed.disposalInstructions)
        ? parsed.disposalInstructions.map((s) => String(s).slice(0, 220)).slice(0, 6)
        : ['Verify item visually and place in the appropriate segregated bin.'],
      segregationTip: String(parsed.segregationTip || 'Keep dry recyclables separate from wet organic waste.').slice(0, 220),
      suggestedEcoNovaPathway: pathway,
      disclaimer: 'AI vision classification — please verify visually before final disposal or pickup handoff.',
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

// =========================================================================
// EcoNova AI Voice Assistant (Multilingual: EN / TE / HI + TTS / STT)
// =========================================================================

let audioAiClient: GoogleGenAI | null = null;
function getAudioAi(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!audioAiClient) {
    // Audio transcription & TTS require v1beta on @google/genai >= 3.0.0
    audioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return audioAiClient;
}

export type VoiceLangCode = 'en' | 'te' | 'hi' | 'ta' | 'kn';
export type VoiceIntentCode =
  | 'confirm'
  | 'reschedule'
  | 'cancel'
  | 'inquiry'
  | 'opt-out'
  | 'human-handoff'
  | 'survey-response'
  | 'language-switch'
  | 'unclear'
  | 'other';

export interface VoiceTurnAnalysis {
  replyText: string;
  detectedLanguage: VoiceLangCode;
  switchedLanguage: boolean;
  unclearSpeech: boolean;
  intent: VoiceIntentCode;
  intentConfirmed: boolean;
  confidence: number;
  proposedDate?: string;
  proposedSlot?: string;
  surveyRating?: number;
  escalateToHuman: boolean;
  optedOut: boolean;
  endCall: boolean;
  model: 'gemini-4-hydrogen';
}

const VOICE_LANG_NAMES: Record<VoiceLangCode, string> = {
  te: 'Telugu (తెలుగు)',
  hi: 'Hindi (हिन्दी)',
  ta: 'Tamil (தமிழ்)',
  kn: 'Kannada (ಕನ್ನಡ)',
  en: 'English',
};

const VOICE_LANG_BCP47: Record<VoiceLangCode, string> = {
  te: 'te-IN',
  hi: 'hi-IN',
  ta: 'ta-IN',
  kn: 'kn-IN',
  en: 'en-IN',
};

const VOICE_DEFAULT_SPEAKER: Record<VoiceLangCode, string> = {
  te: 'Zephyr',
  hi: 'Kore',
  ta: 'Aoede',
  kn: 'Zephyr',
  en: 'Kore',
};

const VALID_VOICE_LANGS: VoiceLangCode[] = ['te', 'hi', 'ta', 'kn', 'en'];

function normalizeVoiceLang(raw: unknown, fallback: VoiceLangCode): VoiceLangCode {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase() as VoiceLangCode;
    if (VALID_VOICE_LANGS.includes(clean)) return clean;
  }
  return fallback;
}

export async function runVoiceAssistantTurn(params: {
  language: VoiceLangCode;
  customerUtterance: string;
  customerName: string;
  callType: string;
  consecutiveUnclearCount?: number;
  bookingContext?: {
    id?: string;
    wasteCategory?: string;
    pickupDate?: string;
    timeSlot?: string;
    serviceArea?: string;
    status?: string;
    assignedDriverName?: string;
  };
  history: { speaker: 'ai' | 'customer' | 'system'; text: string }[];
}): Promise<VoiceTurnAnalysis> {
  const utterance = params.customerUtterance.trim();
  if (!utterance) {
    throw new ApiValidationError('Customer utterance text is required.', 400);
  }
  assertAiPolicyCompliant(utterance);

  const ai = getSharedAi();
  const langLabel = VOICE_LANG_NAMES[params.language] || 'English';
  const priorUnclear = Math.max(0, Math.round(Number(params.consecutiveUnclearCount ?? 0)));
  const contextText = params.bookingContext
    ? JSON.stringify(params.bookingContext)
    : 'No linked booking';
  const transcriptText = params.history
    .slice(-10)
    .map((h) => `${h.speaker.toUpperCase()}: ${h.text}`)
    .join('\n');

  const systemInstruction = [
    `You are the EcoNova AI Voice Assistant speaking naturally, warmly, and politely on a live phone call.`,
    `Supported languages ONLY: te (Telugu / తెలుగు), hi (Hindi / हिन्दी), ta (Tamil / தமிழ்), kn (Kannada / ಕನ್ನಡ), en (English).`,
    `Current conversation language: ${params.language} (${langLabel}).`,
    'NEVER assume the customer speaks English. Always respond naturally in the customer’s active/detected language using its native script.',
    'Keep every spoken reply concise (1 to 3 short sentences) and easy to pronounce clearly on a phone call.',
    'LANGUAGE SWITCHING:',
    '- Detect which supported language the customer is speaking or requesting.',
    '- If they speak or explicitly ask to switch to a different supported language (te, hi, ta, kn, or en), set detectedLanguage to that code, switchedLanguage=true, and reply immediately in the NEW language.',
    '- If they request an unsupported language, keep detectedLanguage as the current supported language and politely ask them to choose Telugu, Hindi, Tamil, Kannada, or English.',
    'UNCLEAR SPEECH HANDLING:',
    `- Previous consecutive unclear attempts in this call: ${priorUnclear}.`,
    '- If the utterance is garbled, noisy, cut off, or ambiguous, set unclearSpeech=true, intent="unclear", intentConfirmed=false.',
    '- When unclear and priorUnclear is 0: politely ask the customer to repeat slowly in their language.',
    '- When unclear and priorUnclear >= 1: apologize clearly, set escalateToHuman=true, intent="human-handoff", and tell them our human support team will follow up.',
    'STRICT BOOKING ACCURACY:',
    '- NEVER set intentConfirmed=true unless the customer unambiguously confirms their intent (clear yes/confirm, clear cancel request, or clear reschedule request).',
    '- If the customer asks a question or gives a hesitant/partial answer, set intentConfirmed=false and ask for confirmation politely.',
    'COMPLIANCE RULES:',
    '- NEVER ask for passwords, OTPs, PINs, bank account details, or card numbers.',
    '- NEVER mention temperatures, thermometers, Celsius/Fahrenheit, or refrigeration.',
    '- If the customer asks to stop receiving calls / opt out / DND, set optedOut=true, intent="opt-out", intentConfirmed=true, endCall=true.',
    '- If the customer asks for a human agent or raises a complex dispute, set escalateToHuman=true, intent="human-handoff".',
    '- If confirming availability clearly, set intent="confirm", intentConfirmed=true, endCall=true.',
    '- If requesting a reschedule clearly, set intent="reschedule", intentConfirmed=true, and extract proposedDate (YYYY-MM-DD if clear) and proposedSlot if mentioned.',
    '- If answering a satisfaction survey with a 1-5 rating, set intent="survey-response", intentConfirmed=true, and extract surveyRating (1-5).',
    'Output strictly valid JSON matching the schema.',
  ].join('\n');

  const prompt = [
    `Customer: ${params.customerName}`,
    `Call Type: ${params.callType}`,
    `Booking Context: ${contextText}`,
    transcriptText ? `Recent Transcript:\n${transcriptText}` : '',
    `Latest Customer Statement: "${utterance}"`,
    `Detect the language, switch if requested, check clarity, verify whether booking intent is unambiguously confirmed, and reply naturally in the customer's language.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            replyText: { type: 'string' },
            detectedLanguage: { type: 'string', enum: ['te', 'hi', 'ta', 'kn', 'en'] },
            switchedLanguage: { type: 'boolean' },
            unclearSpeech: { type: 'boolean' },
            intent: {
              type: 'string',
              enum: [
                'confirm',
                'reschedule',
                'cancel',
                'inquiry',
                'opt-out',
                'human-handoff',
                'survey-response',
                'language-switch',
                'unclear',
                'other',
              ],
            },
            intentConfirmed: { type: 'boolean' },
            confidence: { type: 'number' },
            proposedDate: { type: 'string' },
            proposedSlot: { type: 'string' },
            surveyRating: { type: 'number' },
            escalateToHuman: { type: 'boolean' },
            optedOut: { type: 'boolean' },
            endCall: { type: 'boolean' },
          },
          required: [
            'replyText',
            'detectedLanguage',
            'switchedLanguage',
            'unclearSpeech',
            'intent',
            'intentConfirmed',
            'confidence',
            'escalateToHuman',
            'optedOut',
            'endCall',
          ],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<VoiceTurnAnalysis>;
    const validIntents: VoiceIntentCode[] = [
      'confirm',
      'reschedule',
      'cancel',
      'inquiry',
      'opt-out',
      'human-handoff',
      'survey-response',
      'language-switch',
      'unclear',
      'other',
    ];
    const detectedLanguage = normalizeVoiceLang(parsed.detectedLanguage, params.language);
    const switchedLanguage = Boolean(parsed.switchedLanguage || detectedLanguage !== params.language);
    const unclearSpeech = Boolean(parsed.unclearSpeech || parsed.intent === 'unclear');
    const confidence = Math.max(0, Math.min(100, Math.round(Number(parsed.confidence ?? 0))));
    const escalateDueToUnclear = unclearSpeech && priorUnclear >= 1;

    const intent: VoiceIntentCode = escalateDueToUnclear
      ? 'human-handoff'
      : validIntents.includes(parsed.intent as VoiceIntentCode)
      ? (parsed.intent as VoiceIntentCode)
      : 'other';

    const ratingNum =
      typeof parsed.surveyRating === 'number' && parsed.surveyRating >= 1 && parsed.surveyRating <= 5
        ? Math.round(parsed.surveyRating)
        : undefined;

    // Never allow booking mutations without explicit, high-confidence confirmed intent
    const intentConfirmed =
      !unclearSpeech &&
      Boolean(parsed.intentConfirmed) &&
      confidence >= 70;

    return {
      replyText: String(parsed.replyText || 'Thank you for speaking with EcoNova.').slice(0, 600),
      detectedLanguage,
      switchedLanguage,
      unclearSpeech,
      intent,
      intentConfirmed,
      confidence,
      proposedDate: parsed.proposedDate ? String(parsed.proposedDate).slice(0, 16) : undefined,
      proposedSlot: parsed.proposedSlot ? String(parsed.proposedSlot).slice(0, 40) : undefined,
      surveyRating: ratingNum,
      escalateToHuman: Boolean(parsed.escalateToHuman || escalateDueToUnclear || intent === 'human-handoff'),
      optedOut: Boolean(parsed.optedOut || intent === 'opt-out'),
      endCall: Boolean(parsed.endCall || intent === 'opt-out'),
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export async function summarizeVoiceCall(params: {
  language: VoiceLangCode;
  callType: string;
  bookingId?: string;
  transcript: { speaker: string; text: string; language?: VoiceLangCode }[];
}): Promise<{
  summaryEnglish: string;
  summaryOriginal: string;
  summary: string;
  actionItems: string[];
  model: 'gemini-4-hydrogen';
}> {
  if (!params.transcript.length) {
    throw new ApiValidationError('Cannot summarize a call without a transcript.', 400);
  }

  const ai = getSharedAi();
  const lines = params.transcript
    .map((t) => `${t.speaker.toUpperCase()}${t.language ? ` [${t.language}]` : ''}: ${t.text}`)
    .join('\n');
  const originalLangName = VOICE_LANG_NAMES[params.language] || 'English';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: [
        `Call Type: ${params.callType}`,
        params.bookingId ? `Booking ID: ${params.bookingId}` : '',
        `Primary Customer Language: ${originalLangName}`,
        `Transcript:\n${lines}`,
        'Provide: (1) summaryEnglish — a clear 1-2 sentence ENGLISH translation of the call outcome and customer response for the admin dashboard; (2) summaryOriginal — the same summary in the customer’s primary language; (3) actionItems — 1-3 concrete English admin follow-up items.',
      ]
        .filter(Boolean)
        .join('\n'),
      system_instruction:
        'You translate and summarize multilingual EcoNova customer voice calls (Telugu, Hindi, Tamil, Kannada, English) accurately into English for operations admins. Preserve booking facts accurately and never fabricate confirmed bookings. Never include thermal/temperature terms or sensitive credentials.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summaryEnglish: { type: 'string' },
            summaryOriginal: { type: 'string' },
            actionItems: { type: 'array', items: { type: 'string' } },
          },
          required: ['summaryEnglish', 'summaryOriginal', 'actionItems'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      summaryEnglish?: string;
      summaryOriginal?: string;
      actionItems?: string[];
    };
    const summaryEnglish = String(
      parsed.summaryEnglish || 'Call completed. Review original transcript for details.'
    ).slice(0, 450);
    const summaryOriginal = String(parsed.summaryOriginal || summaryEnglish).slice(0, 450);
    return {
      summaryEnglish,
      summaryOriginal,
      summary: summaryEnglish,
      actionItems: Array.isArray(parsed.actionItems)
        ? parsed.actionItems.map((a) => String(a).slice(0, 180)).slice(0, 4)
        : [],
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export async function synthesizeVoiceSpeech(params: {
  text: string;
  language: VoiceLangCode;
  voice?: string;
}): Promise<{ audioBase64: string; mimeType: string; model: 'gemini-3.8-flash-lite-tts' }> {
  const cleanText = params.text.trim();
  if (!cleanText || cleanText.length > 900) {
    throw new ApiValidationError('Speech text must be between 1 and 900 characters.', 400);
  }
  assertAiPolicyCompliant(cleanText);

  const audioAi = getAudioAi();
  const langTag = VOICE_LANG_BCP47[params.language] || 'en-IN';
  const allowedVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr', 'Aoede'];
  const voiceName =
    params.voice && allowedVoices.includes(params.voice)
      ? params.voice
      : VOICE_DEFAULT_SPEAKER[params.language] || 'Kore';

  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Warm, friendly, natural pronunciation, clear customer service voice assistant',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: langTag,
            voice: voiceName,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw new ApiValidationError('Voice synthesis did not return audio data.', 502);
    }

    return {
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      model: 'gemini-3.8-flash-lite-tts',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export async function transcribeVoiceAudio(params: {
  audioBase64: string;
  mimeType: string;
  language?: VoiceLangCode;
}): Promise<{ transcript: string; detectedLanguage?: VoiceLangCode; model: 'gemini-3.5-transcribe' }> {
  if (!params.audioBase64) {
    throw new ApiValidationError('Audio payload is required for transcription.', 400);
  }
  const audioAi = getAudioAi();
  const langHint = params.language
    ? VOICE_LANG_NAMES[params.language]
    : 'Telugu, Hindi, Tamil, Kannada, or English';

  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: params.audioBase64,
          mime_type: params.mimeType || 'audio/wav',
        },
        {
          type: 'text',
          text: `Transcribe this customer phone audio accurately in its original spoken script (${langHint}). Do not translate. Return only the spoken words.`,
        },
      ],
      store: false,
    });
    return {
      transcript: (interaction.output_text ?? '').trim().slice(0, 2000),
      detectedLanguage: params.language,
      model: 'gemini-3.5-transcribe',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

// =========================================================================
// EcoNova AI Intelligence Center (Reasoning, Vision Solver, Quiz Generator)
// =========================================================================

import type {
  PracticeQuestionType,
  ReasoningCategory,
  ReasoningDifficulty,
  StructuredSolution,
} from '../src/types/econova.ts';

const VALID_REASONING_CATEGORIES: ReasoningCategory[] = [
  'arithmetic',
  'percentage-ratio',
  'average-finance',
  'time-work-speed',
  'geometry-statistics',
  'probability',
  'number-series',
  'logical-reasoning',
  'puzzle-riddle',
  'coding-logic',
  'visual-problem',
  'general-problem',
];

export async function solveReasoningWithGemini(params: {
  question: string;
  language: VoiceLangCode;
  explanationStyle?: 'concise' | 'detailed';
  categoryHint?: ReasoningCategory;
  followUpContext?: string;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<StructuredSolution> {
  const question = params.question.trim() || (params.imageBase64 ? 'Solve the problem shown in the attached image.' : '');
  if (!question) {
    throw new ApiValidationError('Please enter a question or attach an image.', 400);
  }
  assertAiPolicyCompliant(question);
  if (params.followUpContext) assertAiPolicyCompliant(params.followUpContext);

  const ai = getSharedAi();
  const langName = VOICE_LANG_NAMES[params.language] ?? 'English';
  const styleNote =
    params.explanationStyle === 'concise'
      ? 'Keep steps crisp, direct, and easy to scan.'
      : 'Provide thorough, beginner-friendly step-by-step reasoning and verify every calculation.';

  const userParts: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (params.imageBase64 && params.imageMimeType) {
    userParts.push({
      type: 'image',
      mime_type: params.imageMimeType,
      data: params.imageBase64,
    });
  }

  const composedPrompt = [
    params.categoryHint ? `Category hint: ${params.categoryHint}` : '',
    params.followUpContext ? `Previous context:\n${params.followUpContext.slice(0, 1800)}` : '',
    `Problem to solve:\n${question.slice(0, 3000)}`,
    `Respond strictly in ${langName} (keep standard math symbols and code syntax intact). ${styleNote}`,
    'If the problem has ambiguous interpretations (like multiple valid number-series rules), note the ambiguity honestly in ambiguityNote and mention the alternative in alternativeAnswer.',
    'For programming/coding questions (C, C++, Python, Java, JavaScript, HTML/CSS), provide clean pseudocode or code, explain bugs/logic, state time/space complexity, and provide sample I/O. Never claim you executed the code.',
  ]
    .filter(Boolean)
    .join('\n\n');

  userParts.push({ type: 'text', text: composedPrompt });

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: userParts,
      system_instruction:
        'You are the EcoNova AI Intelligence Center — a rigorous mathematician, logical reasoning expert, puzzle solver, and computer science tutor. Always solve step by step, verify your final answer carefully, flag ambiguities honestly, and respond in valid structured JSON matching the requested schema. Never discuss thermal monitoring or cooling hardware.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            category: { type: 'string', enum: VALID_REASONING_CATEGORIES },
            given: { type: 'array', items: { type: 'string' } },
            required: { type: 'string' },
            method: { type: 'string' },
            steps: { type: 'array', items: { type: 'string' } },
            finalAnswer: { type: 'string' },
            verification: { type: 'string' },
            learningTip: { type: 'string' },
            ambiguityNote: { type: 'string' },
            alternativeAnswer: { type: 'string' },
            codeBlock: {
              type: 'object',
              properties: {
                language: { type: 'string' },
                code: { type: 'string' },
                complexity: { type: 'string' },
                sampleInput: { type: 'string' },
                sampleOutput: { type: 'string' },
              },
            },
          },
          required: ['category', 'given', 'required', 'method', 'steps', 'finalAnswer', 'verification', 'learningTip'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text || '{}') as Partial<StructuredSolution>;
    const cat = VALID_REASONING_CATEGORIES.includes(parsed.category as ReasoningCategory)
      ? (parsed.category as ReasoningCategory)
      : params.categoryHint ?? 'general-problem';

    return {
      question,
      category: cat,
      given: Array.isArray(parsed.given) && parsed.given.length > 0 ? parsed.given.map(String) : ['Derived from problem statement'],
      required: String(parsed.required || 'Solve the problem accurately'),
      method: String(parsed.method || 'Structured logical & analytical reasoning'),
      steps: Array.isArray(parsed.steps) && parsed.steps.length > 0 ? parsed.steps.map(String) : ['Analyzed the given constraints and solved directly.'],
      finalAnswer: String(parsed.finalAnswer || 'See steps above.'),
      verification: String(parsed.verification || 'Verified against original problem constraints.'),
      learningTip: String(parsed.learningTip || 'Break complex problems into smaller verified constraints.'),
      ambiguityNote: parsed.ambiguityNote ? String(parsed.ambiguityNote) : undefined,
      alternativeAnswer: parsed.alternativeAnswer ? String(parsed.alternativeAnswer) : undefined,
      engine: 'gemini-ai',
      model: 'gemini-4-hydrogen',
      language: params.language,
      codeBlock:
        parsed.codeBlock && typeof parsed.codeBlock.code === 'string' && parsed.codeBlock.code.trim()
          ? {
              language: String(parsed.codeBlock.language || 'text'),
              code: String(parsed.codeBlock.code),
              complexity: parsed.codeBlock.complexity ? String(parsed.codeBlock.complexity) : undefined,
              sampleInput: parsed.codeBlock.sampleInput ? String(parsed.codeBlock.sampleInput) : undefined,
              sampleOutput: parsed.codeBlock.sampleOutput ? String(parsed.codeBlock.sampleOutput) : undefined,
            }
          : undefined,
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface GeneratedQuestionDraft {
  subject: string;
  topic: string;
  difficulty: ReasoningDifficulty;
  type: PracticeQuestionType;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  hint?: string;
}

export async function generatePracticeQuestionsWithGemini(params: {
  subject: string;
  topic: string;
  difficulty: ReasoningDifficulty;
  types: PracticeQuestionType[];
  count: number;
  language: VoiceLangCode;
}): Promise<GeneratedQuestionDraft[]> {
  assertAiPolicyCompliant(`${params.subject} ${params.topic}`);
  const ai = getSharedAi();
  const count = Math.min(15, Math.max(1, Math.round(params.count)));
  const langName = VOICE_LANG_NAMES[params.language] ?? 'English';

  const prompt = [
    `Generate exactly ${count} original, accurate practice questions.`,
    `Subject: ${params.subject}`,
    `Topic: ${params.topic}`,
    `Difficulty: ${params.difficulty}`,
    `Allowed question types: ${params.types.join(', ')}`,
    `Language: ${langName}.`,
    'For mcq questions, provide exactly 4 clear options and set correctAnswer to the EXACT text of the matching option.',
    'For true-false questions, set options to ["True", "False"] and correctAnswer to "True" or "False".',
    'For fill-blank, short-answer, puzzle, or math-problem questions, omit options and provide a crisp canonical correctAnswer.',
    'Verify EVERY math calculation and logical deduction before returning. Include a concise explanation and optional hint.',
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction:
        'You are an expert exam author creating verified aptitude, mathematics, logical reasoning, coding, and sustainability practice tests. Return strictly valid JSON with zero mistakes in answer keys. Never reference thermal measurements.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: {
                    type: 'string',
                    enum: ['mcq', 'true-false', 'fill-blank', 'short-answer', 'puzzle', 'math-problem'],
                  },
                  topic: { type: 'string' },
                  prompt: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' } },
                  correctAnswer: { type: 'string' },
                  explanation: { type: 'string' },
                  hint: { type: 'string' },
                },
                required: ['type', 'topic', 'prompt', 'correctAnswer', 'explanation'],
              },
            },
          },
          required: ['questions'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text || '{}') as {
      questions?: Array<Record<string, unknown>>;
    };
    const items = Array.isArray(parsed.questions) ? parsed.questions : [];
    if (items.length === 0) {
      throw new ApiValidationError('AI returned no questions. Please adjust topic and try again.', 502);
    }

    return items.slice(0, count).map((q) => {
      const type = String(q.type || 'mcq') as PracticeQuestionType;
      const options = Array.isArray(q.options) && q.options.length > 0 ? q.options.map(String) : undefined;
      return {
        subject: params.subject,
        topic: String(q.topic || params.topic),
        difficulty: params.difficulty,
        type,
        prompt: String(q.prompt || ''),
        options,
        correctAnswer: String(q.correctAnswer || ''),
        explanation: String(q.explanation || ''),
        hint: q.hint ? String(q.hint) : undefined,
      };
    });
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export async function generateManagementReportWithGemini(params: {
  metricsJson: string;
}): Promise<{ headline: string; executiveSummary: string; strengths: string[]; risks: string[]; actionPlan: string[]; model: 'gemini-4-hydrogen' }> {
  const ai = getSharedAi();
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Create an honest executive operations report strictly from these real EcoNova database metrics (do not invent any numbers not present below):\n${params.metricsJson}`,
      system_instruction:
        'You are the EcoNova Operations Analyst. Summarize ONLY the provided real database metrics. Never fabricate numbers, payments, or sensor readings. Return valid JSON.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            executiveSummary: { type: 'string' },
            strengths: { type: 'array', items: { type: 'string' } },
            risks: { type: 'array', items: { type: 'string' } },
            actionPlan: { type: 'array', items: { type: 'string' } },
          },
          required: ['headline', 'executiveSummary', 'strengths', 'risks', 'actionPlan'],
        },
      },
      store: false,
    });
    const parsed = JSON.parse(interaction.output_text || '{}') as {
      headline?: string;
      executiveSummary?: string;
      strengths?: string[];
      risks?: string[];
      actionPlan?: string[];
    };
    return {
      headline: String(parsed.headline || 'EcoNova Operational Summary'),
      executiveSummary: String(parsed.executiveSummary || ''),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String) : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks.map(String) : [],
      actionPlan: Array.isArray(parsed.actionPlan) ? parsed.actionPlan.map(String) : [],
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}



