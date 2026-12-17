import type {
  AIProviderStatus,
  AIUsageSummary,
  BookExportConfig,
  Chapter,
  Character,
  ContentLimits,
  DirectionKind,
  GenerationJob,
  Illustration,
  IllustrationType,
  LiteraryProfile,
  MemoryCategory,
  MemoryLayer,
  PublicFigureResearchResult,
  Story,
  StoryDetail,
  StoryMemoryEntry,
  StoryProjectStage,
  Subplot,
  TimelineEvent,
  TimeSkipValidationResult,
  User,
} from '@shared/types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly provider?: string;

  constructor(message: string, status: number, code?: string, provider?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.provider = provider;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let errBody: { error?: string; code?: string; provider?: string } = {};
    try {
      errBody = (await res.json()) as { error?: string; code?: string; provider?: string };
    } catch {
      errBody = { error: `Erro HTTP ${res.status}` };
    }
    throw new ApiError(
      errBody.error || `Erro na requisição (${res.status})`,
      res.status,
      errBody.code,
      errBody.provider
    );
  }

  return (await res.json()) as T;
}

export const api = {
  // Auth
  getMe: () => request<{ user: User }>('/api/auth/me'),
  register: (data: { email: string; password: string; displayName: string }) =>
    request<{ user: User; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  login: (data: { email: string; password: string }) =>
    request<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updateMe: (patch: { displayName?: string; theme?: 'light' | 'dark'; fontScale?: number }) =>
    request<{ user: User }>('/api/auth/me', { method: 'PATCH', body: JSON.stringify(patch) }),

  // Global Literary Profile & Content Limits
  getLiteraryProfile: () => request<LiteraryProfile>('/api/literary-profile'),
  updateLiteraryProfile: (patch: Partial<LiteraryProfile>) =>
    request<LiteraryProfile>('/api/literary-profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getContentLimits: () => request<ContentLimits>('/api/content-limits'),
  updateContentLimits: (patch: Partial<ContentLimits>) =>
    request<ContentLimits>('/api/content-limits', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  // Research & Story Creation Assistant
  researchPublicFigure: (name: string, contextHint?: string) =>
    request<PublicFigureResearchResult>('/api/research/public-figure', {
      method: 'POST',
      body: JSON.stringify({ name, contextHint }),
    }),
  conversationalStorySetup: (payload: {
    modality: Story['modality'];
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    selectedPublicFigures?: Array<{ name: string; publicContext: string; profession: string }>;
  }) =>
    request<{
      reply: string;
      extractedDraft: {
        title?: string;
        universeName?: string;
        universeEra?: string;
        genre?: string;
        romanceSubgenre?: string;
        premise?: string;
        suggestedCharacters?: Array<{
          name: string;
          role: Character['role'];
          origin: Character['origin'];
          profession?: string;
          personality?: string;
          fictionalAdaptations?: string;
        }>;
        readyToCreate: boolean;
      };
    }>('/api/assistant/story-setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Stories
  listStories: () => request<{ stories: Story[] }>('/api/stories'),
  getStoryDetail: (storyId: string) => request<StoryDetail>(`/api/stories/${storyId}`),
  createStory: (payload: Record<string, unknown>) =>
    request<StoryDetail>('/api/stories', { method: 'POST', body: JSON.stringify(payload) }),
  updateStory: (storyId: string, patch: Partial<Story>) =>
    request<Story>(`/api/stories/${storyId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteStory: (storyId: string) =>
    request<{ ok: boolean }>(`/api/stories/${storyId}`, { method: 'DELETE' }),

  // Characters
  createCharacter: (storyId: string, payload: Partial<Character> & { name: string }) =>
    request<Character>(`/api/stories/${storyId}/characters`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCharacter: (storyId: string, charId: string, patch: Partial<Character>) =>
    request<Character>(`/api/stories/${storyId}/characters/${charId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteCharacter: (storyId: string, charId: string) =>
    request<{ ok: boolean }>(`/api/stories/${storyId}/characters/${charId}`, {
      method: 'DELETE',
    }),

  // Chapters & Versioning
  createChapterManual: (
    storyId: string,
    payload: {
      title: string;
      content: string;
      timelineLabel?: string;
      povRole?: 'protagonista_ela' | 'protagonista_ele' | 'extra';
      povCharacterName?: string;
      povPerson?: 'primeira_pessoa' | 'terceira_pessoa_limitada';
      isExtraPov?: boolean;
    }
  ) =>
    request<Chapter>(`/api/stories/${storyId}/chapters`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateChapter: (
    storyId: string,
    payload: {
      userDirection?: string;
      directionKind?: DirectionKind;
      selectedChoiceText?: string;
      timeSkipInstruction?: string;
      timeSkipConfirmed?: boolean;
      preferredPovRole?: 'auto' | 'protagonista_ela' | 'protagonista_ele' | 'extra';
      extraPovCharacterName?: string;
      extraPovRoleDescription?: string;
      extraPovPerson?: 'primeira_pessoa' | 'terceira_pessoa_limitada';
      revisitPreviousScene?: boolean;
      generationMode?: 'full_chapter' | 'quick_scene';
      targetChapterId?: string;
    }
  ) =>
    request<{ chapter: Chapter; tokensUsed: number; provider: string; model: string }>(
      `/api/stories/${storyId}/chapters/generate`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  enqueueChapterGeneration: (
    storyId: string,
    payload: {
      userDirection?: string;
      directionKind?: DirectionKind;
      selectedChoiceText?: string;
      timeSkipInstruction?: string;
      timeSkipConfirmed?: boolean;
      preferredPovRole?: 'auto' | 'protagonista_ela' | 'protagonista_ele' | 'extra';
      extraPovCharacterName?: string;
      extraPovRoleDescription?: string;
      extraPovPerson?: 'primeira_pessoa' | 'terceira_pessoa_limitada';
      revisitPreviousScene?: boolean;
      generationMode?: 'full_chapter' | 'quick_scene';
      targetChapterId?: string;
      idempotencyKey?: string;
    }
  ) =>
    request<{ job: GenerationJob; alreadyExisted: boolean }>(
      `/api/stories/${storyId}/chapters/generate-async`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  enqueueChapterRewrite: (
    storyId: string,
    chapterId: string,
    payload: { instruction: string; directionKind?: DirectionKind }
  ) =>
    request<{ job: GenerationJob; alreadyExisted: boolean }>(
      `/api/stories/${storyId}/chapters/${chapterId}/rewrite-async`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  getGenerationJobStreamUrl: (jobId: string) =>
    `/api/generation-jobs/${encodeURIComponent(jobId)}/stream`,
  getStoryGenerationJobs: (storyId: string) =>
    request<{
      activeJob: GenerationJob | null;
      latestJob: GenerationJob | null;
      recentJobs: GenerationJob[];
    }>(`/api/stories/${storyId}/generation-jobs/latest`),
  listActiveGenerationJobs: () =>
    request<{ jobs: GenerationJob[] }>('/api/generation-jobs/active'),
  getGenerationJob: (jobId: string) =>
    request<{ job: GenerationJob }>(`/api/generation-jobs/${jobId}`),
  retryGenerationJob: (jobId: string) =>
    request<{ job: GenerationJob; alreadyExisted: boolean }>(
      `/api/generation-jobs/${jobId}/retry`,
      { method: 'POST' }
    ),
  rewriteChapterAI: (
    storyId: string,
    chapterId: string,
    payload: { instruction: string; directionKind?: DirectionKind }
  ) =>
    request<{ chapter: Chapter; tokensUsed: number; provider: string; model: string }>(
      `/api/stories/${storyId}/chapters/${chapterId}/rewrite`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  addChapterVersionManual: (
    storyId: string,
    chapterId: string,
    payload: { title: string; content: string; rewriteInstruction?: string }
  ) =>
    request<Chapter>(`/api/stories/${storyId}/chapters/${chapterId}/versions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateChapterVersion: (
    storyId: string,
    chapterId: string,
    versionId: string,
    patch: Record<string, unknown>
  ) =>
    request<Chapter>(`/api/stories/${storyId}/chapters/${chapterId}/versions/${versionId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  activateChapterVersion: (storyId: string, chapterId: string, versionId: string) =>
    request<Chapter>(
      `/api/stories/${storyId}/chapters/${chapterId}/versions/${versionId}/activate`,
      { method: 'POST' }
    ),
  deleteChapter: (storyId: string, chapterId: string) =>
    request<{ ok: boolean }>(`/api/stories/${storyId}/chapters/${chapterId}`, {
      method: 'DELETE',
    }),

  // Notebook (Memories, Timeline, Projects, Subplots)
  addMemory: (
    storyId: string,
    payload: {
      layer: MemoryLayer;
      category: MemoryCategory;
      title: string;
      content: string;
      importance?: 'alta' | 'media' | 'baixa';
    }
  ) =>
    request<StoryMemoryEntry>(`/api/stories/${storyId}/memories`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteMemory: (storyId: string, memId: string) =>
    request<{ ok: boolean }>(`/api/stories/${storyId}/memories/${memId}`, { method: 'DELETE' }),
  addTimelineEvent: (
    storyId: string,
    payload: Omit<TimelineEvent, 'id' | 'storyId' | 'orderIndex' | 'isActive' | 'createdAt'>
  ) =>
    request<TimelineEvent>(`/api/stories/${storyId}/timeline`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  validateTimeSkip: (storyId: string, requestedSkip: string, proposedNewDate?: string) =>
    request<TimeSkipValidationResult>(`/api/stories/${storyId}/timeline/validate-skip`, {
      method: 'POST',
      body: JSON.stringify({ requestedSkip, proposedNewDate }),
    }),
  upsertProject: (
    storyId: string,
    payload: Omit<StoryProjectStage, 'id' | 'storyId' | 'updatedAt'> & { id?: string }
  ) =>
    request<StoryProjectStage>(`/api/stories/${storyId}/projects`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  upsertSubplot: (
    storyId: string,
    payload: Omit<Subplot, 'id' | 'storyId' | 'updatedAt'> & { id?: string }
  ) =>
    request<Subplot>(`/api/stories/${storyId}/subplots`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSubplot: (storyId: string, subId: string) =>
    request<{ ok: boolean }>(`/api/stories/${storyId}/subplots/${subId}`, { method: 'DELETE' }),

  // Illustrations & Gallery
  generateIllustration: (
    storyId: string,
    payload: {
      type: IllustrationType;
      title: string;
      sceneDescription: string;
      characterIds?: string[];
      chapterId?: string | null;
      setAsCover?: boolean;
    }
  ) =>
    request<Illustration>(`/api/stories/${storyId}/illustrations/generate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadIllustration: (storyId: string, formData: FormData) =>
    request<{ illustration?: Illustration; story?: Story; imageUrl: string }>(
      `/api/stories/${storyId}/illustrations/upload`,
      { method: 'POST', body: formData }
    ),
  setCoverIllustration: (storyId: string, illId: string) =>
    request<{ ok: boolean }>(`/api/stories/${storyId}/illustrations/${illId}/set-cover`, {
      method: 'POST',
    }),
  deleteIllustration: (storyId: string, illId: string) =>
    request<{ ok: boolean }>(`/api/stories/${storyId}/illustrations/${illId}`, {
      method: 'DELETE',
    }),

  // Export Book (PDF / EPUB)
  getExportPreview: (storyId: string) =>
    request<{
      storyTitle: string;
      chapterCount: number;
      totalWords: number;
      chapters: Array<{ number: number; title: string; paragraphCount: number; excerpt: string }>;
    }>(`/api/stories/${storyId}/export/preview`),
  downloadBook: async (storyId: string, config: BookExportConfig): Promise<void> => {
    const res = await fetch(`/api/stories/${storyId}/export/${config.format}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(err.error || 'Erro ao exportar livro.', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = (config.title || 'livro')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .toLowerCase();
    a.download = `${slug || 'livro'}.${config.format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Settings
  getProviderStatus: () => request<AIProviderStatus>('/api/settings/providers'),
  saveProviderSettings: (patch: Record<string, string>) =>
    request<AIProviderStatus>('/api/settings/providers', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getUsageSummary: () => request<AIUsageSummary>('/api/settings/usage'),
  getInterruptedJobs: () => request<{ jobs: GenerationJob[] }>('/api/settings/jobs'),
  getSupabaseHealth: () =>
    request<{ configured: boolean; connected: boolean; message: string }>(
      '/api/settings/supabase-health'
    ),
  getBackupSnapshot: () => request<Record<string, unknown>>('/api/backup/snapshot'),
  restoreBackup: (backup: Record<string, unknown>) =>
    request<{ ok: boolean; restoredStories: number }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(backup),
    }),
};
