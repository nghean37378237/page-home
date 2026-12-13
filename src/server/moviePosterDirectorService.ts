import { GoogleGenAI, Type } from '@google/genai';
import {
  MoviePosterStyleId,
  PosterDirectorResult,
  buildPosterAiArtPrompt,
  getMoviePosterPreset,
  sanitizePosterDirectorPayload,
} from '../utils/moviePosterPresets';
import { searchExternalRelatedImages } from './wpPublishService';

const POSTER_DIRECTOR_PRIMARY_MODEL = 'gemini-4-hydrogen';
const POSTER_DIRECTOR_FALLBACK_MODEL = 'gemini-2.5-flash';

const ALLOWED_STYLE_IDS: MoviePosterStyleId[] = [
  'action_thriller',
  'gothic_horror',
  'epic_fantasy',
  'scifi_cyber',
];

export interface PosterCandidateImage {
  url: string;
  alt: string;
  source?: string;
}

export interface MoviePosterDirectorResponse {
  ok: true;
  usedGemini: boolean;
  styleId: MoviePosterStyleId;
  director: PosterDirectorResult;
  images: PosterCandidateImage[];
}

function createServerGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function normalizePosterStyleId(raw: unknown): MoviePosterStyleId {
  const s = String(raw || '').trim() as MoviePosterStyleId;
  return ALLOWED_STYLE_IDS.includes(s) ? s : 'action_thriller';
}

export async function generateMoviePosterDirection(params: {
  movieIdea: string;
  styleId?: MoviePosterStyleId;
  language?: 'en' | 'vi';
  fetchImages?: boolean;
}): Promise<MoviePosterDirectorResponse> {
  const movieIdea = String(params.movieIdea || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);

  if (movieIdea.length < 2) {
    throw new Error('Vui lòng nhập tên phim, phần tiếp theo hoặc ý tưởng poster (ít nhất 2 ký tự).');
  }

  const styleId = normalizePosterStyleId(params.styleId);
  const language: 'en' | 'vi' = params.language === 'vi' ? 'vi' : 'en';
  const preset = getMoviePosterPreset(styleId);

  const ai = createServerGeminiClient();
  let usedGemini = false;
  let parsedDirector: PosterDirectorResult | null = null;

  if (ai) {
    const systemInstruction =
      language === 'vi'
        ? `Bạn là Giám đốc Mỹ thuật Poster Phim Hollywood chuyên nghiệp.
Dựa vào tên phim / ý tưởng người dùng nhập và phong cách poster "${preset.genreLabel}", hãy sáng tạo bộ chữ poster chuẩn rạp chiếu phim bằng tiếng Việt (hoặc giữ tên phim quốc tế nếu hợp lý) gồm:
- topTagline: Câu khẩu hiệu ngắn kịch tính trên cùng (6–12 từ, viết hoa).
- topAccentWord: 1 từ đắt giá trong topTagline để tô màu nhấn.
- titleTop: Dòng phụ phía trên tiêu đề chính (có thể rỗng nếu tiêu đề 1 dòng).
- titleMain: Tên phim chính ngắn gọn, mạnh mẽ (1–3 từ).
- sequelNumber: Số phần nếu là phần tiếp theo (ví dụ "2", "9", hoặc rỗng "").
- subtitleLine: Dòng phụ dưới tiêu đề (ví dụ "MÙA 2", "BẢN ĐẶC BIỆT", "(2026)").
- castNames: Mảng 3–5 tên diễn viên chính phù hợp với bộ phim (nếu là phim nổi tiếng hãy điền đúng tên diễn viên thật).
- bottomTagline: Câu khẩu hiệu kết dưới đáy poster (5–10 từ).
- releaseLine: Thời điểm phát hành (ví dụ "MÙA XUÂN 2027" hoặc "2026").
- networkLine: Tên hãng phim / nền tảng (ví dụ "NETFLIX", "HBO", "IMAX", hoặc rỗng).
- imageSearchQueries: Mảng 2–3 từ khóa tiếng Anh ngắn gọn để tìm ảnh chân dung diễn viên và bối cảnh phim chất lượng cao trên Pinterest/Web (ưu tiên tên diễn viên thật + tên phim).
- aiArtPrompt: 1 prompt tiếng Anh hoàn chỉnh chuẩn điện ảnh để vẽ poster này.`
        : `You are an elite Hollywood Theatrical Key-Art Director.
Given the user's movie/series concept and visual poster style "${preset.genreLabel}", craft authentic theatrical movie poster copy in punchy English:
- topTagline: Dramatic top hook line (6-12 words, uppercase).
- topAccentWord: 1 high-impact word from topTagline to highlight in accent color.
- titleTop: Optional upper title line (e.g. "THE DAY OF THE", "GAME OF", or "" if single-line title).
- titleMain: Bold hero display title word(s) (1-3 words, uppercase).
- sequelNumber: Optional sequel digit (e.g. "2", "9", or "").
- subtitleLine: Secondary line under title (e.g. "SEASON 2", "THE ANTHOLOGY SERIES", "(2026)", "BATTLE ANGEL").
- castNames: Array of 3-5 realistic starring actor names (use the real stars if it is a known film/series).
- bottomTagline: Chilling or epic bottom hook (5-10 words, uppercase).
- releaseLine: Release window or year (e.g. "SPRING 2027", "2026").
- networkLine: Studio or streaming credit (e.g. "IMAX", "HBO", "SKY | PEACOCK", or "").
- imageSearchQueries: Array of 2-3 crisp English image-search queries to find authentic high-res actor portraits & dramatic movie scene backdrops on Pinterest/Web (e.g., "<Lead Actor> <Movie> portrait", "<Movie> movie cast still").
- aiArtPrompt: A complete 8K Hollywood theatrical poster prompt matching the "${preset.genreLabel}" visual composition.`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        topTagline: { type: Type.STRING },
        topAccentWord: { type: Type.STRING },
        titleTop: { type: Type.STRING },
        titleMain: { type: Type.STRING },
        sequelNumber: { type: Type.STRING },
        subtitleLine: { type: Type.STRING },
        castNames: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        bottomTagline: { type: Type.STRING },
        releaseLine: { type: Type.STRING },
        networkLine: { type: Type.STRING },
        imageSearchQueries: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        aiArtPrompt: { type: Type.STRING },
      },
      required: [
        'topTagline',
        'titleMain',
        'subtitleLine',
        'castNames',
        'bottomTagline',
        'releaseLine',
        'imageSearchQueries',
        'aiArtPrompt',
      ],
    };

    for (const modelName of [POSTER_DIRECTOR_PRIMARY_MODEL, POSTER_DIRECTOR_FALLBACK_MODEL]) {
      try {
        const resp = await ai.models.generateContent({
          model: modelName,
          contents: `Movie / Poster Concept: "${movieIdea}"\nTarget Visual Style: ${preset.name} (${preset.genreLabel})\nReturn strictly valid JSON.`,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema,
          },
        });
        const text = (resp.text || '').trim();
        if (text) {
          const json = JSON.parse(text);
          parsedDirector = sanitizePosterDirectorPayload(json, styleId, movieIdea);
          usedGemini = true;
          break;
        }
      } catch {
        // Try fallback free model cleanly
      }
    }
  }

  if (!parsedDirector) {
    const tokens = movieIdea.trim().split(/\s+/);
    const lastTok = tokens[tokens.length - 1] || '';
    const isSeq = /^\d{1,2}$/.test(lastTok);
    const titleMain = (isSeq ? tokens.slice(0, -1).join(' ') : movieIdea).toUpperCase().slice(0, 32);
    const sequelNumber = isSeq ? lastTok : '';
    const fallbackText = {
      ...preset.defaults,
      titleTop: '',
      titleMain: titleMain || preset.defaults.titleMain,
      sequelNumber,
    };
    parsedDirector = sanitizePosterDirectorPayload(
      {
        ...fallbackText,
        imageSearchQueries: [
          `${movieIdea} movie cast portrait`,
          `${movieIdea} cinematic scene wallpaper`,
        ],
        aiArtPrompt: buildPosterAiArtPrompt({ styleId, text: fallbackText }),
      },
      styleId,
      movieIdea
    );
  }

  // Fetch real actor & scene reference photos from Pinterest / web when requested
  const collectedImages: PosterCandidateImage[] = [];
  if (params.fetchImages !== false) {
    const seen = new Set<string>();
    const queries = parsedDirector.imageSearchQueries.slice(0, 2);
    for (const q of queries) {
      if (collectedImages.length >= 12) break;
      try {
        const found = await searchExternalRelatedImages(q, 6, seen);
        for (const item of found) {
          if (!item?.url || seen.has(item.url)) continue;
          seen.add(item.url);
          collectedImages.push({
            url: item.url,
            alt: item.alt || q,
            source: item.source || undefined,
          });
          if (collectedImages.length >= 12) break;
        }
      } catch {
        // Non-fatal: still return full AI poster copy & prompt
      }
    }
  }

  return {
    ok: true,
    usedGemini,
    styleId,
    director: parsedDirector,
    images: collectedImages,
  };
}
