import type {
  DirectionKind,
  GenerationJob,
  GenerationProgressPayload,
} from '../../../shared/types.js';
import type { FictionDatabase } from '../../db/database.js';
import { scheduleDatabaseCloudSync } from '../../db/supabase.js';
import {
  auditContentSafety,
  generateNextChapter,
  rewriteExistingChapter,
  type ChapterGenerationCallbacks,
  type GenerateChapterInput,
} from './engine.js';

const runningJobIds = new Set<string>();
const runningJobPromises = new Map<string, Promise<void>>();

export interface JobStreamEvent {
  jobId: string;
  storyId: string;
  status: GenerationJob['status'];
  progress: GenerationProgressPayload;
  chapterId?: string | null;
  resultChapterId?: string | null;
  resultChapterNumber?: number | null;
  errorMessage?: string | null;
}

type JobListener = (event: JobStreamEvent) => void;

const jobListeners = new Map<string, Set<JobListener>>();
const jobLatestEvents = new Map<string, JobStreamEvent>();

export function subscribeToGenerationJob(jobId: string, listener: JobListener): () => void {
  let set = jobListeners.get(jobId);
  if (!set) {
    set = new Set();
    jobListeners.set(jobId, set);
  }
  set.add(listener);
  return () => {
    const current = jobListeners.get(jobId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      jobListeners.delete(jobId);
    }
  };
}

export function getLiveGenerationJobEvent(jobId: string): JobStreamEvent | null {
  return jobLatestEvents.get(jobId) ?? null;
}

function broadcastJobEvent(event: JobStreamEvent): void {
  jobLatestEvents.set(event.jobId, event);
  const listeners = jobListeners.get(event.jobId);
  if (listeners) {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // Ignora erro de socket encerrado pelo cliente
      }
    }
  }
  if (event.status === 'completed' || event.status === 'failed') {
    setTimeout(() => {
      jobLatestEvents.delete(event.jobId);
    }, 120_000).unref?.();
  }
}

export function parseJobPartialProgress(job: GenerationJob): GenerationProgressPayload {
  if (job.partialOutput) {
    try {
      const parsed = JSON.parse(job.partialOutput) as Partial<GenerationProgressPayload>;
      if (parsed && typeof parsed.partialText === 'string') {
        return {
          stage: parsed.stage || (job.status === 'running' ? 'writing' : 'queued'),
          stageLabel: parsed.stageLabel || 'Escrevendo capítulo...',
          partialTitle: parsed.partialTitle,
          partialText: parsed.partialText,
          wordCount: Number(parsed.wordCount || 0),
          mode: parsed.mode,
          model: parsed.model,
          elapsedMs: parsed.elapsedMs,
        };
      }
    } catch {
      // fallback se partialOutput for texto simples legado
      return {
        stage: job.status === 'running' ? 'writing' : 'queued',
        stageLabel: 'Escrevendo...',
        partialText: job.partialOutput,
        wordCount: job.partialOutput.trim() ? job.partialOutput.trim().split(/\s+/).length : 0,
      };
    }
  }

  const stageLabel =
    job.status === 'completed'
      ? 'Concluído e salvo!'
      : job.status === 'failed'
        ? job.errorMessage || 'Erro na geração'
        : job.status === 'running'
          ? 'Preparando a cena...'
          : 'Aguardando início...';

  return {
    stage:
      job.status === 'completed'
        ? 'completed'
        : job.status === 'failed'
          ? 'failed'
          : job.status === 'running'
            ? 'preparing'
            : 'queued',
    stageLabel,
    partialText: '',
    wordCount: 0,
  };
}

export type ChapterGeneratorRunner = (
  db: FictionDatabase,
  userId: string,
  storyId: string,
  input: GenerateChapterInput,
  options?: ChapterGenerationCallbacks
) => Promise<{
  chapter: { id: string; chapterNumber: number };
  tokensUsed: number;
  provider: string;
  model: string;
  memoryAddedCount: number;
}>;

interface StoredRewritePayload {
  __kind: 'rewrite';
  chapterId: string;
  instruction: string;
  directionKind?: DirectionKind;
}

/**
 * Enfileira uma geração de capítulo (ou cena rápida / flashback) em segundo plano no servidor.
 * - Retorna imediatamente o identificador único do job (estado 'queued' ou existente).
 * - Evita capítulos duplicados em cliques repetidos ou reenvios (via trava por história + idempotencyKey).
 * - Executa de forma totalmente desacoplada da requisição HTTP: fechar o app/aba não cancela a geração.
 * - Transmite o texto em tempo real via SSE (subscribeToGenerationJob) e salva partialOutput periodicamente.
 */
export function enqueueChapterGenerationJob(
  db: FictionDatabase,
  userId: string,
  storyId: string,
  input: GenerateChapterInput,
  options?: {
    idempotencyKey?: string;
    runner?: ChapterGeneratorRunner;
  }
): { job: GenerationJob; alreadyExisted: boolean } {
  const story = db.getStory(userId, storyId);
  if (!story) {
    throw new Error('História não encontrada.');
  }

  // 1. Prevenção de duplicata por idempotencyKey (ex.: clique duplo ou retry de rede)
  const cleanKey = options?.idempotencyKey?.trim();
  if (cleanKey) {
    const existingByKey = db.findGenerationJobByIdempotencyKey(userId, storyId, cleanKey);
    if (existingByKey) {
      return { job: existingByKey, alreadyExisted: true };
    }
  }

  // 2. Prevenção de duplicata por história: apenas 1 geração ativa por história de cada vez
  const existingActive = db.findActiveGenerationJobForStory(userId, storyId);
  if (existingActive) {
    return { job: existingActive, alreadyExisted: true };
  }

  // 3. Validação rápida dos limites de conteúdo na instrução antes de enfileirar
  if (input.userDirection) {
    const contentLimits = db.getContentLimits(userId);
    const safety = auditContentSafety(input.userDirection, contentLimits);
    if (!safety.safe) {
      throw new Error(safety.violations.join(' '));
    }
  }

  const isQuick = input.generationMode === 'quick_scene';
  const nextChapterNumber = isQuick ? Math.max(story.chapterCount ?? 1, 1) : (story.chapterCount ?? 0) + 1;
  const promptSummary =
    input.userDirection?.trim().slice(0, 140) ||
    input.selectedChoiceText?.trim().slice(0, 140) ||
    (isQuick
      ? `Cena rápida / flashback (Cap. ${nextChapterNumber})`
      : input.extraPovCharacterName
        ? `Capítulo ${nextChapterNumber} (Extra: ${input.extraPovCharacterName})`
        : `Capítulo ${nextChapterNumber}`);

  const operation = isQuick
    ? `quick_scene_${nextChapterNumber}`
    : `generate_chapter_${nextChapterNumber}`;

  const job = db.createGenerationJob(
    userId,
    storyId,
    operation,
    promptSummary,
    input.targetChapterId ?? null,
    {
      status: 'queued',
      inputPayload: JSON.stringify(input),
      storyTitle: story.title,
      idempotencyKey: cleanKey || null,
    }
  );

  broadcastJobEvent({
    jobId: job.id,
    storyId,
    status: 'queued',
    progress: {
      stage: 'queued',
      stageLabel: isQuick
        ? 'Iniciando cena rápida / flashback...'
        : 'Iniciando escrita do capítulo...',
      partialText: '',
      wordCount: 0,
      mode: isQuick ? 'quick_scene' : 'full_chapter',
    },
  });

  scheduleDatabaseCloudSync(() => db.checkpointAndReadSnapshot());
  scheduleBackgroundExecution(db, userId, job.id, options?.runner);

  return { job, alreadyExisted: false };
}

/**
 * Enfileira a reescrita de um capítulo existente em segundo plano com streaming ao vivo,
 * evitando timeouts HTTP em capítulos longos.
 */
export function enqueueChapterRewriteJob(
  db: FictionDatabase,
  userId: string,
  storyId: string,
  chapterId: string,
  input: {
    instruction: string;
    directionKind?: DirectionKind;
  }
): { job: GenerationJob; alreadyExisted: boolean } {
  const story = db.getStory(userId, storyId);
  if (!story) throw new Error('História não encontrada.');
  const chapter = db.getChapter(userId, storyId, chapterId);
  if (!chapter) throw new Error('Capítulo não encontrado.');

  const existingActive = db.findActiveGenerationJobForStory(userId, storyId);
  if (existingActive) {
    return { job: existingActive, alreadyExisted: true };
  }

  const contentLimits = db.getContentLimits(userId);
  const safety = auditContentSafety(input.instruction, contentLimits);
  if (!safety.safe) {
    throw new Error(safety.violations.join(' '));
  }

  const payload: StoredRewritePayload = {
    __kind: 'rewrite',
    chapterId,
    instruction: input.instruction,
    directionKind: input.directionKind || 'correcao',
  };

  const job = db.createGenerationJob(
    userId,
    storyId,
    `rewrite_chapter_${chapter.chapterNumber}`,
    `Reescrever Cap. ${chapter.chapterNumber}: ${input.instruction.trim().slice(0, 110)}`,
    chapterId,
    {
      status: 'queued',
      inputPayload: JSON.stringify(payload),
      storyTitle: story.title,
    }
  );

  broadcastJobEvent({
    jobId: job.id,
    storyId,
    status: 'queued',
    progress: {
      stage: 'queued',
      stageLabel: `Iniciando reescrita do Capítulo ${chapter.chapterNumber}...`,
      partialTitle: chapter.activeVersion.title,
      partialText: '',
      wordCount: 0,
      mode: 'rewrite',
    },
  });

  scheduleDatabaseCloudSync(() => db.checkpointAndReadSnapshot());
  scheduleBackgroundExecution(db, userId, job.id);

  return { job, alreadyExisted: false };
}

export function retryChapterGenerationJob(
  db: FictionDatabase,
  userId: string,
  jobId: string,
  options?: { runner?: ChapterGeneratorRunner }
): { job: GenerationJob; alreadyExisted: boolean } {
  const previous = db.getGenerationJob(userId, jobId);
  if (!previous) {
    throw new Error('Geração não encontrada.');
  }
  if (previous.status === 'queued' || previous.status === 'running') {
    return { job: previous, alreadyExisted: true };
  }

  if (previous.inputPayload) {
    try {
      const parsed = JSON.parse(previous.inputPayload) as StoredRewritePayload | GenerateChapterInput;
      if ((parsed as StoredRewritePayload).__kind === 'rewrite') {
        const rw = parsed as StoredRewritePayload;
        return enqueueChapterRewriteJob(db, userId, previous.storyId, rw.chapterId, {
          instruction: rw.instruction,
          directionKind: rw.directionKind,
        });
      }
      return enqueueChapterGenerationJob(db, userId, previous.storyId, parsed as GenerateChapterInput, {
        runner: options?.runner,
      });
    } catch {
      // fallback abaixo
    }
  }

  return enqueueChapterGenerationJob(db, userId, previous.storyId, {}, {
    runner: options?.runner,
  });
}

function scheduleBackgroundExecution(
  db: FictionDatabase,
  userId: string,
  jobId: string,
  runner?: ChapterGeneratorRunner
): void {
  if (runningJobIds.has(jobId)) return;

  const task = new Promise<void>((resolve) => {
    setImmediate(async () => {
      if (runningJobIds.has(jobId)) {
        resolve();
        return;
      }
      runningJobIds.add(jobId);

      let lastPersistedAt = 0;
      let latestProgress: GenerationProgressPayload = {
        stage: 'preparing',
        stageLabel: 'Preparando...',
        partialText: '',
        wordCount: 0,
      };

      try {
        const job = db.getGenerationJob(userId, jobId);
        if (!job || job.status !== 'queued') {
          return;
        }

        db.updateGenerationJob(userId, jobId, { status: 'running', errorMessage: null });

        const handleProgress = (progress: GenerationProgressPayload) => {
          latestProgress = progress;
          broadcastJobEvent({
            jobId,
            storyId: job.storyId,
            status: 'running',
            progress,
          });

          const now = Date.now();
          if (now - lastPersistedAt >= 450) {
            lastPersistedAt = now;
            try {
              db.updateGenerationJob(userId, jobId, {
                status: 'running',
                partialOutput: JSON.stringify(progress),
                errorMessage: null,
              });
            } catch {
              // Ignora se banco fechou em ambiente de teste
            }
          }
        };

        let rawPayload: unknown = {};
        if (job.inputPayload) {
          try {
            rawPayload = JSON.parse(job.inputPayload);
          } catch {
            rawPayload = {};
          }
        }

        let resultChapter: { id: string; chapterNumber: number };

        if (
          rawPayload &&
          typeof rawPayload === 'object' &&
          (rawPayload as StoredRewritePayload).__kind === 'rewrite'
        ) {
          const rw = rawPayload as StoredRewritePayload;
          const rwResult = await rewriteExistingChapter(db, userId, job.storyId, rw.chapterId, {
            instruction: rw.instruction,
            directionKind: rw.directionKind,
          }, {
            existingJobId: jobId,
            onProgress: handleProgress,
          });
          resultChapter = rwResult.chapter;
        } else {
          const input = (rawPayload || {}) as GenerateChapterInput;
          const execute = runner || generateNextChapter;
          const genResult = await execute(db, userId, job.storyId, input, {
            existingJobId: jobId,
            onProgress: handleProgress,
          });
          resultChapter = genResult.chapter;
        }

        const completedProgress: GenerationProgressPayload = {
          ...latestProgress,
          stage: 'completed',
          stageLabel: 'Salvo com sucesso!',
        };

        db.updateGenerationJob(userId, jobId, {
          status: 'completed',
          chapterId: resultChapter.id,
          resultChapterId: resultChapter.id,
          resultChapterNumber: resultChapter.chapterNumber,
          partialOutput: JSON.stringify(completedProgress),
          errorMessage: null,
        });

        broadcastJobEvent({
          jobId,
          storyId: job.storyId,
          status: 'completed',
          chapterId: resultChapter.id,
          resultChapterId: resultChapter.id,
          resultChapterNumber: resultChapter.chapterNumber,
          progress: completedProgress,
        });

        // Sincroniza o banco na nuvem (Supabase) mesmo sem nenhuma requisição HTTP aberta
        scheduleDatabaseCloudSync(() => db.checkpointAndReadSnapshot());
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Não foi possível concluir a geração do capítulo.';
        const failedProgress: GenerationProgressPayload = {
          ...latestProgress,
          stage: 'failed',
          stageLabel: message,
        };
        try {
          const existing = db.getGenerationJob(userId, jobId);
          db.updateGenerationJob(userId, jobId, {
            status: 'failed',
            partialOutput: JSON.stringify(failedProgress),
            errorMessage: message,
          });
          if (existing) {
            broadcastJobEvent({
              jobId,
              storyId: existing.storyId,
              status: 'failed',
              errorMessage: message,
              progress: failedProgress,
            });
          }
          scheduleDatabaseCloudSync(() => db.checkpointAndReadSnapshot());
        } catch {
          // Evita unhandled rejection caso o banco tenha sido fechado em ambiente de teste
        }
      } finally {
        runningJobIds.delete(jobId);
        runningJobPromises.delete(jobId);
        resolve();
      }
    });
  });

  runningJobPromises.set(jobId, task);
}

/** Utilitário para testes aguardarem a conclusão de um job em segundo plano de forma determinística. */
export async function waitForBackgroundJob(jobId: string): Promise<void> {
  const pending = runningJobPromises.get(jobId);
  if (pending) {
    await pending;
  }
}
