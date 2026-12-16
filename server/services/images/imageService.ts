import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  Character,
  Illustration,
  IllustrationType,
  ImageProviderType,
  Story,
} from '../../../shared/types.js';
import { DEFAULT_VISUAL_STYLE_GUIDE } from '../../../shared/defaults.js';
import type { FictionDatabase } from '../../db/database.js';
import { uploadMediaToSupabase } from '../../db/supabase.js';

export class ImageProviderNotConfiguredError extends Error {
  public readonly code = 'IMAGE_PROVIDER_NOT_CONFIGURED';
  public readonly provider: ImageProviderType;

  constructor(provider: ImageProviderType) {
    super(
      `Nenhuma chave de API configurada para geração de imagens no provedor "${provider}". Configure GEMINI_API_KEY, OPENAI_API_KEY ou um provedor de imagem em Configurações → Provedor de Imagens.`
    );
    this.name = 'ImageProviderNotConfiguredError';
    this.provider = provider;
  }
}

export function buildCharacterVisualSnapshot(characters: Character[]): string {
  if (characters.length === 0) return 'Sem personagens específicos fixados nesta cena.';
  return characters
    .map((c) => {
      const vp = c.visualProfile;
      const parts = [
        vp.hair && `cabelo: ${vp.hair}`,
        vp.eyeColor && `olhos: ${vp.eyeColor}`,
        vp.skinTone && `tom de pele: ${vp.skinTone}`,
        vp.faceShape && `formato do rosto: ${vp.faceShape}`,
        vp.physicalTraits && `características físicas: ${vp.physicalTraits}`,
        vp.signatureClothing && `vestimenta característica: ${vp.signatureClothing}`,
        vp.distinctiveElements && `elementos marcantes: ${vp.distinctiveElements}`,
      ].filter(Boolean);
      return `${c.name}: ${parts.length > 0 ? parts.join(', ') : 'aparência natural coerente com o perfil da história'}`;
    })
    .join('\n');
}

export function buildConsistentIllustrationPrompt(params: {
  story: Story;
  type: IllustrationType;
  title: string;
  sceneDescription: string;
  characters: Character[];
}): { fullPrompt: string; styleProfile: string; characterVisualSnapshot: string } {
  const { story, type, title, sceneDescription, characters } = params;
  const styleProfile = story.visualStyleNotes?.trim() || DEFAULT_VISUAL_STYLE_GUIDE;
  const characterVisualSnapshot = buildCharacterVisualSnapshot(characters);

  const typeDirection: Record<IllustrationType, string> = {
    capa: 'Composição vertical de capa de romance literário editorial, foco emocional central, iluminação cinematográfica suave, espaço harmônico para título sem texto inserido na imagem.',
    retrato: 'Retrato editorial de personagem até o busto/cintura, rosto altamente expressivo, iluminação suave e fundo atmosférico coerente.',
    cena_romantica: 'Ilustração romântica íntima e delicada, linguagem corporal expressiva, luz dourada/quente e cenário detalhado.',
    primeiro_beijo: 'Cena marcante de primeiro beijo cheia de delicadeza, tensão emocional e pintura luminosa suave.',
    reencontro: 'Cena emotiva de reencontro com forte expressividade nos olhares e composição narrativa.',
    descoberta: 'Cena atmosférica de descoberta ou revelação com profundidade de cenário e contraste suave de luz.',
    momento_dramatico: 'Cena dramática intensa com sombras suaves, emoção genuína nos rostos e atmosfera literária.',
    cena_importante: 'Ilustração narrativa editorial de cena-chave do capítulo com cenário detalhado.',
  };

  const fullPrompt = [
    `ESTILO OBRIGATÓRIO: ${styleProfile}`,
    `TIPO DE ILUSTRAÇÃO (${type}): ${typeDirection[type]}`,
    `HISTÓRIA: "${story.title}" (${story.universeName} — ${story.genre}).`,
    `TÍTULO DA CENA: ${title}.`,
    `DESCRIÇÃO DA CENA: ${sceneDescription}`,
    `CONSISTÊNCIA VISUAL DOS PERSONAGENS (MANTER RIGOROSAMENTE IDÊNTICA EM TODAS AS ILUSTRAÇÕES DESTA HISTÓRIA):\n${characterVisualSnapshot}`,
    `RESTRIÇÕES NEGATIVAS ABSOLUTAS: NÃO usar fotografia, NÃO usar rostos fotorrealistas, NÃO parecer pessoa fotografada, NÃO usar estilo 3D/CGI, NÃO usar cartoon infantil, NÃO incluir texto ou marcas d'água.`,
  ].join('\n\n');

  return { fullPrompt, styleProfile, characterVisualSnapshot };
}

function getUploadsDir(): string {
  const dir = process.env.UPLOADS_DIR || path.resolve(process.cwd(), 'data/uploads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export async function saveImageBuffer(
  storyId: string,
  buffer: Buffer,
  ext: 'png' | 'jpg' | 'webp' = 'png'
): Promise<string> {
  const filename = `${storyId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const contentType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;

  const supabaseUrl = await uploadMediaToSupabase(`stories/${storyId}/${filename}`, buffer, contentType);
  if (supabaseUrl) return supabaseUrl;

  const fullPath = path.join(getUploadsDir(), filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}

export async function generateStoryIllustration(
  db: FictionDatabase,
  userId: string,
  storyId: string,
  input: {
    type: IllustrationType;
    title: string;
    sceneDescription: string;
    characterIds?: string[];
    chapterId?: string | null;
    setAsCover?: boolean;
  }
): Promise<Illustration> {
  const story = db.getStory(userId, storyId);
  if (!story) throw new Error('História não encontrada.');

  const allChars = db.listCharacters(userId, storyId);
  const selectedChars =
    input.characterIds && input.characterIds.length > 0
      ? allChars.filter((c) => input.characterIds!.includes(c.id))
      : allChars.filter((c) => c.role === 'protagonista' || c.role === 'par_romantico').slice(0, 2);

  const { fullPrompt, styleProfile, characterVisualSnapshot } = buildConsistentIllustrationPrompt({
    story,
    type: input.type,
    title: input.title,
    sceneDescription: input.sceneDescription,
    characters: selectedChars,
  });

  const stored = db.getProviderSettings(userId);
  const provider = stored.activeImageProvider || 'gemini';

  let imageBuffer: Buffer;
  let ext: 'png' | 'jpg' | 'webp' = 'png';

  if (provider === 'gemini') {
    const apiKey = stored.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) throw new ImageProviderNotConfiguredError('gemini');
    const rawModel =
      stored.activeImageModel || process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-3';
    const model = rawModel.startsWith('imagen-') ? 'gemini-nano-banana-3' : rawModel;

    const parts: Array<Record<string, unknown>> = [];
    if (story.visualStyleReferenceUrl?.startsWith('/uploads/')) {
      const refPath = path.join(getUploadsDir(), path.basename(story.visualStyleReferenceUrl));
      if (fs.existsSync(refPath)) {
        const refBuf = fs.readFileSync(refPath);
        const refMime = refPath.endsWith('.jpg')
          ? 'image/jpeg'
          : refPath.endsWith('.webp')
            ? 'image/webp'
            : 'image/png';
        parts.push({
          inlineData: {
            mimeType: refMime,
            data: refBuf.toString('base64'),
          },
        });
      }
    }
    parts.push({ text: fullPrompt });

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseModalities: ['IMAGE', 'TEXT'],
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro na API de imagem Gemini (${res.status}): ${errText.slice(0, 350)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
        };
      }>;
    };
    const imagePart = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const b64 = imagePart?.inlineData?.data;
    if (!b64) throw new Error('A API de imagem do Gemini não retornou dados de imagem.');
    imageBuffer = Buffer.from(b64, 'base64');
    if (imagePart?.inlineData?.mimeType?.includes('jpeg')) ext = 'jpg';
    else if (imagePart?.inlineData?.mimeType?.includes('webp')) ext = 'webp';
  } else if (provider === 'openai') {
    const apiKey = stored.openaiApiKey?.trim() || process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) throw new ImageProviderNotConfiguredError('openai');
    const model = stored.activeImageModel || process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1';
    const size = input.type === 'capa' || input.type === 'retrato' ? '1024x1536' : '1536x1024';

    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        prompt: fullPrompt,
        n: 1,
        size: model === 'dall-e-3' ? (input.type === 'capa' ? '1024x1792' : '1024x1024') : size,
        response_format: model === 'dall-e-3' ? 'b64_json' : undefined,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro na API de imagem OpenAI (${res.status}): ${errText.slice(0, 350)}`);
    }

    const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const item = data.data?.[0];
    if (item?.b64_json) {
      imageBuffer = Buffer.from(item.b64_json, 'base64');
    } else if (item?.url) {
      const imgRes = await fetch(item.url);
      imageBuffer = Buffer.from(await imgRes.arrayBuffer());
    } else {
      throw new Error('A API de imagem da OpenAI não retornou imagem.');
    }
  } else {
    const apiUrl = stored.customImageApiUrl?.trim() || process.env.CUSTOM_IMAGE_API_URL?.trim();
    const apiKey = stored.customImageApiKey?.trim() || process.env.CUSTOM_IMAGE_API_KEY?.trim();
    if (!apiUrl || !apiKey) throw new ImageProviderNotConfiguredError('custom');

    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ prompt: fullPrompt }),
    });
    if (!res.ok) {
      throw new Error(`Erro no provedor customizado de imagem (${res.status}).`);
    }
    const data = (await res.json()) as { b64_json?: string; imageBase64?: string };
    const b64 = data.b64_json || data.imageBase64;
    if (!b64) throw new Error('O provedor customizado não retornou imagem em base64.');
    imageBuffer = Buffer.from(b64, 'base64');
  }

  const imageUrl = await saveImageBuffer(storyId, imageBuffer, ext);
  const illustration = db.addIllustration(userId, storyId, {
    chapterId: input.chapterId ?? null,
    characterId: selectedChars.length === 1 ? selectedChars[0].id : null,
    type: input.type,
    title: input.title,
    promptUsed: fullPrompt,
    styleProfile,
    characterVisualSnapshot,
    imageUrl,
    isCover: Boolean(input.setAsCover || input.type === 'capa'),
  });

  return illustration;
}
