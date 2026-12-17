import fs from 'node:fs';
import path from 'node:path';
import express, { type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { BookExportConfig, IllustrationType } from '../../shared/types.js';
import type { FictionDatabase } from '../db/database.js';
import { signSessionToken } from '../db/crypto.js';
import { checkSupabaseHealth } from '../db/supabase.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { AINotConfiguredError, getAIProviderStatus } from '../services/ai/providers.js';
import {
  conversationalStoryAssistant,
  generateNextChapter,
  rewriteExistingChapter,
  validateTimeSkip,
} from '../services/narrative/engine.js';
import {
  enqueueChapterGenerationJob,
  enqueueChapterRewriteJob,
  getLiveGenerationJobEvent,
  parseJobPartialProgress,
  retryChapterGenerationJob,
  subscribeToGenerationJob,
} from '../services/narrative/backgroundJobs.js';
import { researchPublicFigure } from '../services/research/publicFigure.js';
import {
  generateStoryIllustration,
  ImageProviderNotConfiguredError,
  saveImageBuffer,
} from '../services/images/imageService.js';
import {
  buildCleanBookChapters,
  generateBookEpub,
  generateBookPdf,
} from '../services/export/bookExport.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 }, // 12 MB
});

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof AINotConfiguredError) {
    res.status(400).json({
      error: err.message,
      code: err.code,
      provider: err.provider,
    });
    return;
  }
  if (err instanceof ImageProviderNotConfiguredError) {
    res.status(400).json({
      error: err.message,
      code: err.code,
      provider: err.provider,
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: 'Dados inválidos enviados na requisição.',
      details: err.issues,
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Erro interno do servidor.';
  const status = message.includes('não encontrad') ? 404 : 400;
  res.status(status).json({ error: message });
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `fs_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${
      60 * 60 * 24 * 30
    }`
  );
}

export function createApiRouter(db: FictionDatabase): express.Router {
  const router = express.Router();

  // =========================================================================
  // HEALTH
  // =========================================================================
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'fiction-studio', timestamp: new Date().toISOString() });
  });

  // =========================================================================
  // AUTH & USER PROFILE
  // =========================================================================
  router.get('/auth/me', (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  router.post('/auth/register', (req, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(6, 'A senha precisa ter pelo menos 6 caracteres.'),
        displayName: z.string().min(1).max(80),
      });
      const body = schema.parse(req.body);
      const user = db.createUser(body.email, body.password, body.displayName);
      const token = signSessionToken({ userId: user.id, email: user.email });
      setSessionCookie(res, token);
      res.status(201).json({ user, token });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/auth/login', (req, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(1),
      });
      const body = schema.parse(req.body);
      const user = db.authenticateUser(body.email, body.password);
      if (!user) {
        res.status(401).json({ error: 'E-mail ou senha incorretos.' });
        return;
      }
      const token = signSessionToken({ userId: user.id, email: user.email });
      setSessionCookie(res, token);
      res.json({ user, token });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', 'fs_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    res.json({ ok: true });
  });

  router.patch('/auth/me', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        displayName: z.string().min(1).max(80).optional(),
        theme: z.enum(['light', 'dark']).optional(),
        fontScale: z.number().min(0.85).max(1.4).optional(),
      });
      const body = schema.parse(req.body);
      const user = db.updateUserPreferences(req.user!.id, body);
      res.json({ user });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // GLOBAL LITERARY PROFILE & CONTENT LIMITS
  // =========================================================================
  router.get('/literary-profile', (req: AuthenticatedRequest, res) => {
    res.json(db.getLiteraryProfile(req.user!.id));
  });

  router.put('/literary-profile', (req: AuthenticatedRequest, res) => {
    try {
      const updated = db.updateLiteraryProfile(req.user!.id, req.body);
      res.json(updated);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/content-limits', (req: AuthenticatedRequest, res) => {
    res.json(db.getContentLimits(req.user!.id));
  });

  router.put('/content-limits', (req: AuthenticatedRequest, res) => {
    try {
      const updated = db.updateContentLimits(req.user!.id, req.body);
      res.json(updated);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // PUBLIC FIGURE RESEARCH & CONVERSATIONAL ASSISTANT
  // =========================================================================
  router.post('/research/public-figure', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        contextHint: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const result = await researchPublicFigure(db, req.user!.id, body.name, body.contextHint);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/assistant/story-setup', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        modality: z.enum(['existing_universe', 'real_person', 'original']),
        messages: z
          .array(
            z.object({
              role: z.enum(['user', 'assistant']),
              content: z.string().min(1),
            })
          )
          .min(1),
        selectedPublicFigures: z
          .array(
            z.object({
              name: z.string(),
              publicContext: z.string(),
              profession: z.string(),
            })
          )
          .optional(),
      });
      const body = schema.parse(req.body);
      const result = await conversationalStoryAssistant(db, req.user!.id, body);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // STORIES CRUD
  // =========================================================================
  router.get('/stories', (req: AuthenticatedRequest, res) => {
    res.json({ stories: db.listStories(req.user!.id) });
  });

  router.post('/stories', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        title: z.string().min(1),
        subtitle: z.string().optional(),
        authorName: z.string().optional(),
        modality: z.enum(['existing_universe', 'real_person', 'original']),
        universeName: z.string().optional(),
        universeEra: z.string().optional(),
        genre: z.string().optional(),
        romanceSubgenre: z.string().optional(),
        premise: z.string().optional(),
        pacing: z.enum(['lento_detalhado', 'equilibrado', 'dinamico']).optional(),
        pov: z
          .enum([
            'primeira_pessoa',
            'terceira_pessoa_limitada',
            'terceira_pessoa_onisciente',
            'alternado',
          ])
          .optional(),
        rating: z.string().optional(),
        illustrationsEnabled: z.boolean().optional(),
        currentStoryDate: z.string().optional(),
        visualStyleNotes: z.string().optional(),
        initialBriefing: z.string().optional(),
        initialCharacters: z
          .array(
            z.object({
              name: z.string().min(1),
              role: z
                .enum([
                  'protagonista',
                  'par_romantico',
                  'amigo',
                  'familia',
                  'colega',
                  'antagonista',
                  'secundario',
                ])
                .optional(),
              origin: z.enum(['canone', 'pessoa_real', 'original']).optional(),
              age: z.string().optional(),
              profession: z.string().optional(),
              universeSource: z.string().optional(),
              publicContext: z.string().optional(),
              fictionalAdaptations: z.string().optional(),
              personality: z.string().optional(),
            })
          )
          .optional(),
      });

      const body = schema.parse(req.body);
      const story = db.createStory(req.user!.id, body);

      if (body.initialCharacters?.length) {
        for (const ch of body.initialCharacters) {
          db.createCharacter(req.user!.id, story.id, ch);
        }
      }

      if (body.premise?.trim()) {
        db.addMemory(req.user!.id, story.id, {
          layer: body.modality === 'existing_universe' ? 'alteracao_fanfic' : 'criacao_original',
          category: 'regra_universo',
          title: 'Premissa Inicial da História',
          content: body.premise.trim(),
          importance: 'alta',
        });
      }

      if (body.initialBriefing?.trim()) {
        db.addMemory(req.user!.id, story.id, {
          layer: body.modality === 'existing_universe' ? 'alteracao_fanfic' : 'criacao_original',
          category: 'decisao_usuaria',
          title: 'Pedido Original da Usuária',
          content: body.initialBriefing.trim(),
          importance: 'alta',
        });
      }

      res.status(201).json(db.getStoryDetail(req.user!.id, story.id));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/stories/:id', (req: AuthenticatedRequest, res) => {
    const detail = db.getStoryDetail(req.user!.id, String(req.params.id));
    if (!detail) {
      res.status(404).json({ error: 'História não encontrada.' });
      return;
    }
    res.json(detail);
  });

  router.patch('/stories/:id', (req: AuthenticatedRequest, res) => {
    try {
      const updated = db.updateStory(req.user!.id, String(req.params.id), req.body);
      res.json(updated);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/stories/:id', (req: AuthenticatedRequest, res) => {
    try {
      db.deleteStory(req.user!.id, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // CHARACTERS (PER STORY)
  // =========================================================================
  router.post('/stories/:id/characters', (req: AuthenticatedRequest, res) => {
    try {
      const char = db.createCharacter(req.user!.id, String(req.params.id), req.body);
      res.status(201).json(char);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.patch('/stories/:id/characters/:charId', (req: AuthenticatedRequest, res) => {
    try {
      const char = db.updateCharacter(
        req.user!.id,
        String(req.params.id),
        String(req.params.charId),
        req.body
      );
      res.json(char);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/stories/:id/characters/:charId', (req: AuthenticatedRequest, res) => {
    try {
      db.deleteCharacter(req.user!.id, String(req.params.id), String(req.params.charId));
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // CHAPTERS, VERSIONS & AI LITERARY GENERATION
  // =========================================================================
  router.post('/stories/:id/chapters', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        title: z.string().min(1),
        content: z.string().min(1),
        status: z.enum(['rascunho', 'em_revisao', 'aprovado']).optional(),
        timelineLabel: z.string().optional(),
        povRole: z.enum(['protagonista_ela', 'protagonista_ele', 'extra']).optional(),
        povCharacterName: z.string().optional(),
        povPerson: z.enum(['primeira_pessoa', 'terceira_pessoa_limitada']).optional(),
        isExtraPov: z.boolean().optional(),
      });
      const body = schema.parse(req.body);
      const chapter = db.createChapter(req.user!.id, String(req.params.id), body);
      res.status(201).json(chapter);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  const chapterGenerateSchema = z.object({
    userDirection: z.string().optional(),
    directionKind: z.enum(['direcao', 'acontecimento', 'correcao']).optional(),
    selectedChoiceText: z.string().optional(),
    timeSkipInstruction: z.string().optional(),
    timeSkipConfirmed: z.boolean().optional(),
    preferredPovRole: z.enum(['auto', 'protagonista_ela', 'protagonista_ele', 'extra']).optional(),
    extraPovCharacterName: z.string().optional(),
    extraPovRoleDescription: z.string().optional(),
    extraPovPerson: z.enum(['primeira_pessoa', 'terceira_pessoa_limitada']).optional(),
    revisitPreviousScene: z.boolean().optional(),
    generationMode: z.enum(['full_chapter', 'quick_scene']).optional(),
    targetChapterId: z.string().optional(),
    idempotencyKey: z.string().optional(),
  });

  router.post('/stories/:id/chapters/generate', async (req: AuthenticatedRequest, res) => {
    try {
      const body = chapterGenerateSchema.parse(req.body || {});
      const result = await generateNextChapter(db, req.user!.id, String(req.params.id), body);
      res.status(201).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/chapters/generate-async', (req: AuthenticatedRequest, res) => {
    try {
      const body = chapterGenerateSchema.parse(req.body || {});
      const { idempotencyKey, ...chapterInput } = body;
      const result = enqueueChapterGenerationJob(
        db,
        req.user!.id,
        String(req.params.id),
        chapterInput,
        { idempotencyKey }
      );
      res.status(result.alreadyExisted ? 200 : 202).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/stories/:id/generation-jobs/latest', (req: AuthenticatedRequest, res) => {
    try {
      const storyId = String(req.params.id);
      const recentJobs = db.listStoryGenerationJobs(req.user!.id, storyId, 8);
      const activeJob =
        recentJobs.find((j) => j.status === 'queued' || j.status === 'running') || null;
      const latestJob = recentJobs[0] || null;
      res.json({ activeJob, latestJob, recentJobs });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/generation-jobs/active', (req: AuthenticatedRequest, res) => {
    try {
      const jobs = db.listActiveAndRecentGenerationJobs(req.user!.id, 15);
      res.json({ jobs });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/generation-jobs/:jobId', (req: AuthenticatedRequest, res) => {
    try {
      const job = db.getGenerationJob(req.user!.id, String(req.params.jobId));
      if (!job) {
        res.status(404).json({ error: 'Geração não encontrada.' });
        return;
      }
      res.json({ job });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/generation-jobs/:jobId/stream', (req: AuthenticatedRequest, res) => {
    const jobId = String(req.params.jobId);
    const job = db.getGenerationJob(req.user!.id, jobId);
    if (!job) {
      res.status(404).json({ error: 'Geração não encontrada.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (payload: unknown) => {
      try {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch {
        // Cliente desconectou
      }
    };

    const liveEvent = getLiveGenerationJobEvent(jobId) || {
      jobId: job.id,
      storyId: job.storyId,
      status: job.status,
      chapterId: job.chapterId,
      resultChapterId: job.resultChapterId,
      resultChapterNumber: job.resultChapterNumber,
      errorMessage: job.errorMessage,
      progress: parseJobPartialProgress(job),
    };

    sendEvent(liveEvent);

    if (liveEvent.status === 'completed' || liveEvent.status === 'failed') {
      res.end();
      return;
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // Ignora
      }
    }, 15_000);

    const unsubscribe = subscribeToGenerationJob(jobId, (ev) => {
      sendEvent(ev);
      if (ev.status === 'completed' || ev.status === 'failed') {
        clearInterval(heartbeat);
        unsubscribe();
        res.end();
      }
    });

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  router.post('/generation-jobs/:jobId/retry', (req: AuthenticatedRequest, res) => {
    try {
      const result = retryChapterGenerationJob(db, req.user!.id, String(req.params.jobId));
      res.status(result.alreadyExisted ? 200 : 202).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/chapters/:chapterId/rewrite', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        instruction: z.string().min(3, 'Descreva o que deseja alterar na reescrita.'),
        directionKind: z.enum(['direcao', 'acontecimento', 'correcao']).optional(),
      });
      const body = schema.parse(req.body);
      const result = await rewriteExistingChapter(
        db,
        req.user!.id,
        String(req.params.id),
        String(req.params.chapterId),
        body
      );
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/chapters/:chapterId/rewrite-async', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        instruction: z.string().min(3, 'Descreva o que deseja alterar na reescrita.'),
        directionKind: z.enum(['direcao', 'acontecimento', 'correcao']).optional(),
      });
      const body = schema.parse(req.body);
      const result = enqueueChapterRewriteJob(
        db,
        req.user!.id,
        String(req.params.id),
        String(req.params.chapterId),
        body
      );
      res.status(result.alreadyExisted ? 200 : 202).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/chapters/:chapterId/versions', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        title: z.string().min(1),
        content: z.string().min(1),
        status: z.enum(['rascunho', 'em_revisao', 'aprovado']).optional(),
        rewriteInstruction: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const chapter = db.addChapterVersion(
        req.user!.id,
        String(req.params.id),
        String(req.params.chapterId),
        body
      );
      res.status(201).json(chapter);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.patch(
    '/stories/:id/chapters/:chapterId/versions/:versionId',
    (req: AuthenticatedRequest, res) => {
      try {
        const chapter = db.updateChapterVersionMeta(
          req.user!.id,
          String(req.params.id),
          String(req.params.chapterId),
          String(req.params.versionId),
          req.body
        );
        res.json(chapter);
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/stories/:id/chapters/:chapterId/versions/:versionId/activate',
    (req: AuthenticatedRequest, res) => {
      try {
        const chapter = db.activateChapterVersion(
          req.user!.id,
          String(req.params.id),
          String(req.params.chapterId),
          String(req.params.versionId)
        );
        res.json(chapter);
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.delete('/stories/:id/chapters/:chapterId', (req: AuthenticatedRequest, res) => {
    try {
      db.deleteChapter(req.user!.id, String(req.params.id), String(req.params.chapterId));
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // STORY NOTEBOOK: MEMORIES, TIMELINE, TIME SKIP, PROJECTS, SUBPLOTS
  // =========================================================================
  router.post('/stories/:id/memories', (req: AuthenticatedRequest, res) => {
    try {
      const mem = db.addMemory(req.user!.id, String(req.params.id), req.body);
      res.status(201).json(mem);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/stories/:id/memories/:memId', (req: AuthenticatedRequest, res) => {
    try {
      db.deleteMemory(req.user!.id, String(req.params.id), String(req.params.memId));
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/timeline', (req: AuthenticatedRequest, res) => {
    try {
      const ev = db.addTimelineEvent(req.user!.id, String(req.params.id), req.body);
      res.status(201).json(ev);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/timeline/validate-skip', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        requestedSkip: z.string().min(2),
        proposedNewDate: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const story = db.getStory(req.user!.id, String(req.params.id));
      if (!story) {
        res.status(404).json({ error: 'História não encontrada.' });
        return;
      }
      const projects = db.listProjects(req.user!.id, story.id);
      const result = validateTimeSkip({
        story,
        projects,
        requestedSkip: body.requestedSkip,
        proposedNewDate: body.proposedNewDate,
      });
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/projects', (req: AuthenticatedRequest, res) => {
    try {
      const proj = db.upsertProject(req.user!.id, String(req.params.id), req.body);
      res.status(201).json(proj);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/stories/:id/subplots', (req: AuthenticatedRequest, res) => {
    try {
      const sub = db.upsertSubplot(req.user!.id, String(req.params.id), req.body);
      res.status(201).json(sub);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/stories/:id/subplots/:subId', (req: AuthenticatedRequest, res) => {
    try {
      db.deleteSubplot(req.user!.id, String(req.params.id), String(req.params.subId));
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // GALLERY, COVERS & VISUAL REFERENCE IMAGES
  // =========================================================================
  router.post('/stories/:id/illustrations/generate', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        type: z.enum([
          'capa',
          'retrato',
          'cena_romantica',
          'primeiro_beijo',
          'reencontro',
          'descoberta',
          'momento_dramatico',
          'cena_importante',
        ]),
        title: z.string().min(1),
        sceneDescription: z.string().min(5),
        characterIds: z.array(z.string()).optional(),
        chapterId: z.string().nullable().optional(),
        setAsCover: z.boolean().optional(),
      });
      const body = schema.parse(req.body);
      const illustration = await generateStoryIllustration(
        db,
        req.user!.id,
        String(req.params.id),
        body
      );
      res.status(201).json(illustration);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post(
    '/stories/:id/illustrations/upload',
    upload.single('image'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Envie um arquivo de imagem válido.' });
          return;
        }
        const storyId = String(req.params.id);
        const story = db.getStory(req.user!.id, storyId);
        if (!story) {
          res.status(404).json({ error: 'História não encontrada.' });
          return;
        }
        const ext: 'png' | 'jpg' | 'webp' = file.mimetype.includes('jpeg')
          ? 'jpg'
          : file.mimetype.includes('webp')
            ? 'webp'
            : 'png';
        const imageUrl = await saveImageBuffer(storyId, file.buffer, ext);

        const purpose = String(req.body.purpose || 'gallery');
        if (purpose === 'visual_reference') {
          const updated = db.updateStory(req.user!.id, storyId, {
            visualStyleReferenceUrl: imageUrl,
          });
          res.status(201).json({ story: updated, imageUrl });
          return;
        }

        const type = (req.body.type as IllustrationType) || (purpose === 'cover' ? 'capa' : 'cena_importante');
        const illustration = db.addIllustration(req.user!.id, storyId, {
          chapterId: req.body.chapterId || null,
          characterId: req.body.characterId || null,
          type,
          title: String(req.body.title || (purpose === 'cover' ? `Capa — ${story.title}` : 'Ilustração enviada')),
          promptUsed: 'Imagem enviada pela usuária',
          styleProfile: story.visualStyleNotes,
          characterVisualSnapshot: '',
          imageUrl,
          isCover: purpose === 'cover' || req.body.setAsCover === 'true',
        });
        res.status(201).json({ illustration, imageUrl });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  router.post('/stories/:id/illustrations/:illId/set-cover', (req: AuthenticatedRequest, res) => {
    try {
      db.setStoryCoverFromIllustration(
        req.user!.id,
        String(req.params.id),
        String(req.params.illId)
      );
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/stories/:id/illustrations/:illId', (req: AuthenticatedRequest, res) => {
    try {
      db.deleteIllustration(req.user!.id, String(req.params.id), String(req.params.illId));
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // BOOK FINALIZATION & REAL PDF / EPUB EXPORT
  // =========================================================================
  router.get('/stories/:id/export/preview', (req: AuthenticatedRequest, res) => {
    const detail = db.getStoryDetail(req.user!.id, String(req.params.id));
    if (!detail) {
      res.status(404).json({ error: 'História não encontrada.' });
      return;
    }
    const cleanChapters = buildCleanBookChapters(detail.chapters);
    res.json({
      storyTitle: detail.title,
      chapterCount: cleanChapters.length,
      totalWords: cleanChapters.reduce(
        (sum, c) => sum + c.paragraphs.join(' ').split(/\s+/).filter(Boolean).length,
        0
      ),
      chapters: cleanChapters.map((c) => ({
        number: c.number,
        title: c.title,
        paragraphCount: c.paragraphs.length,
        excerpt: c.paragraphs[0]?.slice(0, 180) || '',
      })),
    });
  });

  router.post('/stories/:id/export/:format', async (req: AuthenticatedRequest, res) => {
    try {
      const format = String(req.params.format).toLowerCase();
      if (format !== 'pdf' && format !== 'epub') {
        res.status(400).json({ error: 'Formato inválido. Utilize pdf ou epub.' });
        return;
      }
      const detail = db.getStoryDetail(req.user!.id, String(req.params.id));
      if (!detail) {
        res.status(404).json({ error: 'História não encontrada.' });
        return;
      }

      const config: BookExportConfig = {
        title: String(req.body.title || detail.title),
        subtitle: req.body.subtitle ? String(req.body.subtitle) : detail.subtitle,
        authorName: String(req.body.authorName || detail.authorName || req.user!.displayName),
        dedication: req.body.dedication !== undefined ? String(req.body.dedication) : detail.dedication,
        coverUrl: req.body.coverUrl ? String(req.body.coverUrl) : detail.coverUrl,
        chapterIds: Array.isArray(req.body.chapterIds)
          ? req.body.chapterIds.map(String)
          : detail.chapters.map((c) => c.id),
        format,
      };

      const safeFilename = (config.title || 'livro')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase();

      if (format === 'pdf') {
        const buffer = await generateBookPdf(detail, detail.chapters, config);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename || 'livro'}.pdf"`);
        res.send(buffer);
      } else {
        const buffer = await generateBookEpub(detail, detail.chapters, config);
        res.setHeader('Content-Type', 'application/epub+zip');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename || 'livro'}.epub"`);
        res.send(buffer);
      }
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // =========================================================================
  // SETTINGS: PROVIDERS, USAGE, INTERRUPTED JOBS, SUPABASE, BACKUP
  // =========================================================================
  router.get('/settings/providers', (req: AuthenticatedRequest, res) => {
    res.json(getAIProviderStatus(db, req.user!.id));
  });

  router.put('/settings/providers', (req: AuthenticatedRequest, res) => {
    try {
      const allowedFields = [
        'activeProvider',
        'activeModel',
        'geminiApiKey',
        'geminiModel',
        'openaiApiKey',
        'openaiModel',
        'anthropicApiKey',
        'anthropicModel',
        'customBaseUrl',
        'customApiKey',
        'customModel',
        'activeImageProvider',
        'activeImageModel',
        'customImageApiUrl',
        'customImageApiKey',
        'tavilyApiKey',
        'serperApiKey',
      ] as const;

      const patch: Record<string, unknown> = {};
      for (const field of allowedFields) {
        if (req.body[field] !== undefined && req.body[field] !== '') {
          patch[field] = req.body[field];
        }
      }

      db.saveProviderSettings(req.user!.id, patch);
      res.json(getAIProviderStatus(db, req.user!.id));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/settings/usage', (req: AuthenticatedRequest, res) => {
    res.json(db.getAIUsageSummary(req.user!.id));
  });

  router.get('/settings/jobs', (req: AuthenticatedRequest, res) => {
    res.json({ jobs: db.listInterruptedJobs(req.user!.id) });
  });

  router.get('/settings/supabase-health', async (_req, res) => {
    const health = await checkSupabaseHealth();
    res.json(health);
  });

  router.get('/backup/export', (req: AuthenticatedRequest, res) => {
    const backup = db.exportUserBackup(req.user!.id);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="fiction-studio-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(backup, null, 2));
  });

  router.get('/backup/snapshot', (req: AuthenticatedRequest, res) => {
    res.json(db.exportUserBackup(req.user!.id));
  });

  router.post('/backup/restore', (req: AuthenticatedRequest, res) => {
    try {
      const result = db.importUserBackup(req.user!.id, req.body || {});
      res.json({ ok: true, ...result });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  return router;
}
