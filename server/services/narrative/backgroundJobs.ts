import type { GenerationJob } from '../../../shared/types.js';
import type { FictionDatabase } from '../../db/database.js';
import { scheduleDatabaseCloudSync } from '../../db/supabase.js';
import {
  auditContentSafety,
  generateNextChapter,
  type GenerateChapterInput,
} from './engine.js';

const runningJobIds = new Set<string>();
const runningJobPromises = new Map<string, Promise<void>>();

export type ChapterGeneratorRunner = (
  db: FictionDatabase,
  userId: string,
  storyId: string,
  input: GenerateChapterInput,
  options?: { existingJobId?: string }
) => Promise<{
  chapter: { id: string; chapterNumber: number };
  tokensUsed: number;
  provider: string;
  model: string;
  memoryAddedCount: number;
}>;

/**
 * Enfileira uma geração de capítulo em segundo plano no servidor.
 * - Retorna imediatamente o identificador único do job (estado 'queued' ou existente).
 * - Evita capítulos duplicados em cliques repetidos ou reenvios (via trava por história + idempotencyKey).
 * - Executa de forma totalmente desacoplada da requisição HTTP: fechar o app/aba não cancela a geração.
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

  const nextChapterNumber = (story.chapterCount ?? 0) + 1;
  const promptSummary =
    input.userDirection?.trim().slice(0, 140) ||
    input.selectedChoiceText?.trim().slice(0, 140) ||
    (input.extraPovCharacterName
      ? `Capítulo ${nextChapterNumber} (Extra: ${input.extraPovCharacterName})`
      : `Capítulo ${nextChapterNumber}`);

  const job = db.createGenerationJob(
    userId,
    storyId,
    `generate_chapter_${nextChapterNumber}`,
    promptSummary,
    null,
    {
      status: 'queued',
      inputPayload: JSON.stringify(input),
      storyTitle: story.title,
      idempotencyKey: cleanKey || null,
    }
  );

  scheduleDatabaseCloudSync(() => db.checkpointAndReadSnapshot());

  // Inicia a execução assíncrona real desacoplada do ciclo de vida HTTP
  scheduleBackgroundExecution(db, userId, job.id, options?.runner);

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

  let parsedInput: GenerateChapterInput = {};
  if (previous.inputPayload) {
    try {
      parsedInput = JSON.parse(previous.inputPayload) as GenerateChapterInput;
    } catch {
      parsedInput = {};
    }
  }

  return enqueueChapterGenerationJob(db, userId, previous.storyId, parsedInput, {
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

      try {
        const job = db.getGenerationJob(userId, jobId);
        if (!job || job.status !== 'queued') {
          return;
        }

        db.updateGenerationJob(userId, jobId, { status: 'running', errorMessage: null });

        let input: GenerateChapterInput = {};
        if (job.inputPayload) {
          try {
            input = JSON.parse(job.inputPayload) as GenerateChapterInput;
          } catch {
            input = {};
          }
        }

        const execute = runner || generateNextChapter;
        const result = await execute(db, userId, job.storyId, input, { existingJobId: jobId });

        // Garante que o job está marcado como concluído com o capítulo salvo (inclusive para runners customizados em testes)
        db.updateGenerationJob(userId, jobId, {
          status: 'completed',
          chapterId: result.chapter.id,
          resultChapterId: result.chapter.id,
          resultChapterNumber: result.chapter.chapterNumber,
          errorMessage: null,
        });

        // Sincroniza o banco na nuvem (Supabase) mesmo sem nenhuma requisição HTTP aberta
        scheduleDatabaseCloudSync(() => db.checkpointAndReadSnapshot());
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Não foi possível concluir a geração do capítulo.';
        try {
          db.updateGenerationJob(userId, jobId, {
            status: 'failed',
            errorMessage: message,
          });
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
