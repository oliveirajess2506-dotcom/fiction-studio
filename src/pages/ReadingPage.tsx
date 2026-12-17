import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  Eye,
  Feather,
  History,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import type {
  Chapter,
  ChapterGenerationMode,
  ChapterPovChoice,
  ChapterPovPerson,
  DirectionKind,
  GenerationJob,
  GenerationProgressPayload,
  PointOfView,
  StoryDetail,
  StoryPacing,
  TimeSkipValidationResult,
} from '@shared/types';
import {
  computeNextPovPlan,
  formatPovPersonLabel,
  formatPovRoleShort,
  getStoredChapterPovRole,
  resolveEffectivePovPerson,
  resolveMalePovPerson,
} from '@shared/pov';
import { StorySubNav, type StoryTab } from '../components/StorySubNav';
import { api, ApiError } from '../services/api';

interface Props {
  story: StoryDetail;
  backgroundJob?: GenerationJob | null;
  onBackgroundJobStarted?: (job: GenerationJob) => void;
  onRefresh: () => Promise<void>;
  onSelectTab: (tab: StoryTab) => void;
  onNavigate: (path: string) => void;
  onNotify: (msg: string) => void;
}

function makeClientIdempotencyKey(storyId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${storyId}-${crypto.randomUUID()}`;
  }
  return `${storyId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const ReadingPage: React.FC<Props> = ({
  story,
  backgroundJob,
  onBackgroundJobStarted,
  onRefresh,
  onSelectTab,
  onNavigate,
  onNotify,
}) => {
  const [activeChapterId, setActiveChapterId] = useState<string>(
    story.chapters[story.chapters.length - 1]?.id || ''
  );
  const chapterTopRef = useRef<HTMLDivElement | null>(null);

  // Sincroniza quando um novo capítulo chega ou quando troca de história
  useEffect(() => {
    if (!story.chapters.some((c) => c.id === activeChapterId)) {
      setActiveChapterId(story.chapters[story.chapters.length - 1]?.id || '');
    }
  }, [story.id, story.chapters, activeChapterId]);

  // Recupera o estado da última geração desta história ao abrir/reabrir o app
  const [localStoryJob, setLocalStoryJob] = useState<GenerationJob | null>(null);
  const [dismissedJobIds, setDismissedJobIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    api
      .getStoryGenerationJobs(story.id)
      .then((res) => {
        if (cancelled) return;
        const job = res.activeJob || res.latestJob;
        if (job) {
          setLocalStoryJob(job);
          if (job.status === 'queued' || job.status === 'running') {
            onBackgroundJobStarted?.(job);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [story.id, onBackgroundJobStarted]);

  // Combina o job global em tempo real com o job recuperado para esta história
  const effectiveJob: GenerationJob | null =
    backgroundJob && backgroundJob.storyId === story.id
      ? backgroundJob
      : localStoryJob && localStoryJob.storyId === story.id
        ? localStoryJob
        : null;

  const isJobActive = effectiveJob?.status === 'queued' || effectiveJob?.status === 'running';
  const isJobFailed =
    effectiveJob &&
    (effectiveJob.status === 'failed' || effectiveJob.status === 'interrupted') &&
    !dismissedJobIds.has(effectiveJob.id);
  const isJobCompletedReady =
    effectiveJob &&
    effectiveJob.status === 'completed' &&
    Boolean(effectiveJob.resultChapterId) &&
    effectiveJob.resultChapterId !== activeChapterId &&
    !dismissedJobIds.has(effectiveJob.id);

  // Streaming progressivo ao vivo (SSE) + relógio de segundos decorridos
  const [liveProgress, setLiveProgress] = useState<GenerationProgressPayload | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const liveStreamRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!effectiveJob || !isJobActive) {
      setLiveProgress(null);
      setElapsedSec(0);
      return;
    }

    // Restaura imediatamente o texto parcial já escrito no servidor (se ela minimizou/reabriu o app)
    if (effectiveJob.partialOutput) {
      try {
        const parsed = JSON.parse(effectiveJob.partialOutput) as GenerationProgressPayload;
        if (parsed && typeof parsed.partialText === 'string') {
          setLiveProgress(parsed);
        }
      } catch {
        // ignora legado
      }
    }

    const startedMs = new Date(effectiveJob.createdAt).getTime();
    const updateElapsed = () => {
      const diff = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
      setElapsedSec(Number.isFinite(diff) ? diff : 0);
    };
    updateElapsed();
    const secTimer = window.setInterval(updateElapsed, 1000);

    let es: EventSource | null = null;
    if (typeof window !== 'undefined' && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(api.getGenerationJobStreamUrl(effectiveJob.id), {
          withCredentials: true,
        });
        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as {
              jobId: string;
              status: GenerationJob['status'];
              progress?: GenerationProgressPayload;
              chapterId?: string | null;
              resultChapterId?: string | null;
              resultChapterNumber?: number | null;
              errorMessage?: string | null;
            };
            if (payload.progress) {
              setLiveProgress(payload.progress);
            }
            if (payload.status === 'completed' || payload.status === 'failed') {
              es?.close();
              setLocalStoryJob((prev) =>
                prev && prev.id === payload.jobId
                  ? {
                      ...prev,
                      status: payload.status,
                      chapterId: payload.chapterId ?? prev.chapterId,
                      resultChapterId: payload.resultChapterId ?? prev.resultChapterId,
                      resultChapterNumber: payload.resultChapterNumber ?? prev.resultChapterNumber,
                      errorMessage: payload.errorMessage ?? null,
                    }
                  : prev
              );
              if (payload.status === 'completed') {
                void onRefresh().then(() => {
                  if (payload.resultChapterId) {
                    setActiveChapterId(payload.resultChapterId);
                    setDismissedJobIds((prev) => new Set(prev).add(payload.jobId));
                  }
                });
              }
            }
          } catch {
            // ignora pacotes SSE inválidos
          }
        };
      } catch {
        // fallback silencioso para polling já existente no App.tsx
      }
    }

    return () => {
      window.clearInterval(secTimer);
      es?.close();
    };
  }, [effectiveJob?.id, isJobActive, onRefresh]);

  // Quando a geração terminar enquanto a leitora ainda não tem capítulos (Cap 1), abre automaticamente
  useEffect(() => {
    if (
      effectiveJob?.status === 'completed' &&
      effectiveJob.resultChapterId &&
      story.chapters.some((c) => c.id === effectiveJob.resultChapterId) &&
      !activeChapterId
    ) {
      setActiveChapterId(effectiveJob.resultChapterId);
    }
  }, [effectiveJob, story.chapters, activeChapterId]);

  const currentIndex = story.chapters.findIndex((c) => c.id === activeChapterId);
  const resolvedIndex = currentIndex >= 0 ? currentIndex : story.chapters.length - 1;
  const currentChapter: Chapter | undefined = story.chapters[resolvedIndex];

  // Menu recolhível de ferramentas do capítulo (mantém a leitura limpa!)
  const [showChapterTools, setShowChapterTools] = useState(false);

  // Painel rápido acessível de continuação (Bottom Sheet / Floating Drawer)
  const [sheetOpen, setSheetOpen] = useState(false);
  const [generationMode, setGenerationMode] = useState<ChapterGenerationMode>('full_chapter');

  // Direção criativa + POV flexível (sem alternância rígida)
  const [showAdvancedDirection, setShowAdvancedDirection] = useState(false);
  const [directionKind, setDirectionKind] = useState<DirectionKind>('direcao');
  const [directionText, setDirectionText] = useState('');
  const [selectedChoiceKey, setSelectedChoiceKey] = useState<'A' | 'B' | 'C' | 'D' | null>(null);
  const [freeChoiceText, setFreeChoiceText] = useState('');

  const [preferredPovRole, setPreferredPovRole] = useState<ChapterPovChoice>('auto');
  const [extraPovName, setExtraPovName] = useState('');
  const [extraPovRoleDesc, setExtraPovRoleDesc] = useState('');
  const [extraPovPerson, setExtraPovPerson] = useState<ChapterPovPerson>(
    resolveMalePovPerson(story.pov)
  );
  const [revisitPreviousScene, setRevisitPreviousScene] = useState(false);

  // Salto temporal com validação cronológica
  const [showTimeSkip, setShowTimeSkip] = useState(false);
  const [timeSkipInput, setTimeSkipInput] = useState('');
  const [timeSkipValidation, setTimeSkipValidation] = useState<TimeSkipValidationResult | null>(
    null
  );
  const [timeSkipConfirmed, setTimeSkipConfirmed] = useState(false);

  // Envio assíncrono (evita cliques duplos antes da resposta 202)
  const [submittingJob, setSubmittingJob] = useState(false);
  const pendingKeyRef = useRef<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<{ msg: string; needsSetup?: boolean } | null>(null);

  const [showVersionsDrawer, setShowVersionsDrawer] = useState(false);
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [rewriting, setRewriting] = useState(false);

  const [manualEditOpen, setManualEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  const [manualNewOpen, setManualNewOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualContent, setManualContent] = useState('');

  const [generatingIllust, setGeneratingIllust] = useState(false);

  // Plano flexível de POV (sem forçar alternância fixa!)
  const povPlan = computeNextPovPlan(story, story.chapters, story.characters, {
    preferredPovRole,
    extraPovCharacterName: preferredPovRole === 'extra' ? extraPovName.trim() : undefined,
    extraPovPerson,
  });

  const secondaryCharacters = story.characters.filter(
    (c) => c.role !== 'protagonista' && c.role !== 'par_romantico'
  );

  const goToChapter = (chapterId: string) => {
    setActiveChapterId(chapterId);
    setSelectedChoiceKey(null);
    setFreeChoiceText('');
    setErrorBanner(null);
    if (effectiveJob?.resultChapterId === chapterId) {
      setDismissedJobIds((prev) => new Set(prev).add(effectiveJob.id));
    }
    chapterTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleChangePacing = async (pacing: StoryPacing) => {
    try {
      await api.updateStory(story.id, { pacing });
      await onRefresh();
      onNotify('Ritmo narrativo atualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar ritmo.');
    }
  };

  const handleChangeMalePov = async (pov: PointOfView) => {
    try {
      await api.updateStory(story.id, { pov });
      await onRefresh();
      onNotify(
        pov === 'primeira_pessoa'
          ? 'POV do protagonista (ele) alterado para 1ª pessoa.'
          : 'POV do protagonista (ele) alterado para 3ª pessoa limitada.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar POV.');
    }
  };

  const handleValidateSkip = async () => {
    if (!timeSkipInput.trim()) return;
    try {
      const res = await api.validateTimeSkip(story.id, timeSkipInput.trim());
      setTimeSkipValidation(res);
      setTimeSkipConfirmed(!res.requiresConfirmation);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao validar salto temporal.');
    }
  };

  const handleStartBackgroundGeneration = async (overrideExtra?: {
    characterName: string;
    roleDescription?: string;
    direction?: string;
  }) => {
    if (submittingJob || isJobActive) return;

    const chosenRole: ChapterPovChoice = overrideExtra ? 'extra' : preferredPovRole;
    const useExtraName =
      overrideExtra?.characterName?.trim() ||
      (chosenRole === 'extra' ? extraPovName.trim() : '');

    if (chosenRole === 'extra' && !useExtraName) {
      const msg = 'Digite ou escolha o nome do personagem para o capítulo extra.';
      setErrorBanner({ msg });
      onNotify(msg);
      return;
    }

    setSubmittingJob(true);
    setErrorBanner(null);

    if (!pendingKeyRef.current) {
      pendingKeyRef.current = makeClientIdempotencyKey(story.id);
    }

    let selectedChoiceText: string | undefined;
    if (selectedChoiceKey && currentChapter?.activeVersion.choicePrompt) {
      if (selectedChoiceKey === 'D') {
        selectedChoiceText = freeChoiceText.trim() || undefined;
      } else {
        const opt = currentChapter.activeVersion.choicePrompt.options.find(
          (o) => o.key === selectedChoiceKey
        );
        selectedChoiceText = opt?.label;
      }
      if (selectedChoiceText) {
        await api
          .updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
            choicePrompt: {
              ...currentChapter.activeVersion.choicePrompt,
              selectedKey: selectedChoiceKey,
              selectedText: selectedChoiceText,
            },
          })
          .catch(() => {});
      }
    }

    try {
      const effectiveMode: ChapterGenerationMode =
        overrideExtra || story.chapters.length === 0 ? 'full_chapter' : generationMode;

      const res = await api.enqueueChapterGeneration(story.id, {
        userDirection: overrideExtra?.direction || directionText.trim() || undefined,
        directionKind,
        selectedChoiceText,
        timeSkipInstruction: showTimeSkip && timeSkipInput.trim() ? timeSkipInput.trim() : undefined,
        timeSkipConfirmed,
        preferredPovRole: chosenRole,
        extraPovCharacterName: useExtraName || undefined,
        extraPovRoleDescription:
          overrideExtra?.roleDescription ||
          (chosenRole === 'extra' ? extraPovRoleDesc.trim() || undefined : undefined),
        extraPovPerson: useExtraName ? extraPovPerson : undefined,
        revisitPreviousScene: revisitPreviousScene || undefined,
        generationMode: effectiveMode,
        targetChapterId:
          effectiveMode === 'quick_scene' && currentChapter ? currentChapter.id : undefined,
        idempotencyKey: pendingKeyRef.current,
      });

      pendingKeyRef.current = null;
      setLocalStoryJob(res.job);
      onBackgroundJobStarted?.(res.job);
      setSheetOpen(false);
      setDirectionText('');
      setSelectedChoiceKey(null);
      setFreeChoiceText('');
      setRevisitPreviousScene(false);
      setShowTimeSkip(false);
      setTimeSkipInput('');
      setTimeSkipValidation(null);
      if (chosenRole === 'extra') {
        setPreferredPovRole('auto');
        setExtraPovName('');
        setExtraPovRoleDesc('');
      }

      setTimeout(() => {
        liveStreamRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 140);

      onNotify(
        res.alreadyExisted
          ? 'Já existe uma geração em andamento para esta história.'
          : effectiveMode === 'quick_scene'
            ? 'Escrevendo sua cena rápida ao vivo! Você também pode sair ou minimizar.'
            : 'Escrevendo ao vivo em segundo plano! Você pode acompanhar aqui ou minimizar o app.'
      );
    } catch (err) {
      pendingKeyRef.current = null;
      const msg =
        err instanceof Error ? err.message : 'Não foi possível iniciar a geração do capítulo.';
      if (err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED') {
        setErrorBanner({ msg, needsSetup: true });
      } else {
        setErrorBanner({ msg });
      }
      onNotify(msg);
    } finally {
      setSubmittingJob(false);
    }
  };

  const handleRetryFailedJob = async () => {
    if (!effectiveJob || submittingJob || isJobActive) return;
    setSubmittingJob(true);
    setErrorBanner(null);
    try {
      const res = await api.retryGenerationJob(effectiveJob.id);
      setLocalStoryJob(res.job);
      onBackgroundJobStarted?.(res.job);
      onNotify('Tentando gerar novamente em segundo plano…');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao tentar novamente.';
      setErrorBanner({ msg });
      onNotify(msg);
    } finally {
      setSubmittingJob(false);
    }
  };

  const handleCreateManualChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualContent.trim()) return;
    try {
      const ch = await api.createChapterManual(story.id, {
        title: manualTitle.trim(),
        content: manualContent.trim(),
        timelineLabel: story.currentStoryDate,
      });
      await onRefresh();
      setActiveChapterId(ch.id);
      setManualTitle('');
      setManualContent('');
      setManualNewOpen(false);
      setShowChapterTools(false);
      onNotify(`Capítulo ${ch.chapterNumber} salvo na história.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar capítulo.');
    }
  };

  const handleRewriteAI = async () => {
    if (!currentChapter || !rewriteInstruction.trim() || isJobActive || rewriting) return;
    setRewriting(true);
    setErrorBanner(null);
    try {
      const res = await api.enqueueChapterRewrite(story.id, currentChapter.id, {
        instruction: rewriteInstruction.trim(),
        directionKind: 'correcao',
      });
      setLocalStoryJob(res.job);
      onBackgroundJobStarted?.(res.job);
      setRewriteOpen(false);
      setRewriteInstruction('');
      setShowChapterTools(false);
      setTimeout(() => {
        liveStreamRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 140);
      onNotify('Reescrita iniciada ao vivo! A versão anterior continua preservada.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao reescrever capítulo.';
      setErrorBanner({
        msg,
        needsSetup: err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED',
      });
      onNotify(msg);
    } finally {
      setRewriting(false);
    }
  };

  const openManualEdit = () => {
    if (!currentChapter) return;
    setEditTitle(currentChapter.activeVersion.title);
    setEditContent(currentChapter.activeVersion.content);
    setManualEditOpen(true);
    setShowChapterTools(false);
  };

  const handleSaveManualEdit = async (asNewVersion: boolean) => {
    if (!currentChapter) return;
    try {
      if (asNewVersion) {
        await api.addChapterVersionManual(story.id, currentChapter.id, {
          title: editTitle.trim(),
          content: editContent.trim(),
          rewriteInstruction: 'Edição manual salva como nova versão',
        });
      } else {
        await api.updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
          title: editTitle.trim(),
          content: editContent.trim(),
        });
      }
      await onRefresh();
      setManualEditOpen(false);
      onNotify(asNewVersion ? 'Nova versão manual ativada.' : 'Capítulo atualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar edição.');
    }
  };

  const handleApproveChapter = async () => {
    if (!currentChapter) return;
    await api.updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
      status: 'aprovado',
    });
    await onRefresh();
    onNotify('Capítulo marcado como aprovado.');
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!currentChapter) return;
    await api.activateChapterVersion(story.id, currentChapter.id, versionId);
    await onRefresh();
    onNotify('Versão anterior restaurada.');
  };

  const handleDeleteChapter = async () => {
    if (!currentChapter) return;
    if (
      !window.confirm(
        `Deseja realmente excluir o Capítulo ${currentChapter.chapterNumber} ("${currentChapter.activeVersion.title}")?`
      )
    ) {
      return;
    }
    await api.deleteChapter(story.id, currentChapter.id);
    await onRefresh();
    setActiveChapterId('');
    setShowVersionsDrawer(false);
    onNotify('Capítulo excluído.');
  };

  const handleAcceptIllustrationSuggestion = async () => {
    const sug = currentChapter?.activeVersion.illustrationSuggestion;
    if (!currentChapter || !sug) return;
    setGeneratingIllust(true);
    try {
      const charIds = story.characters
        .filter((c) =>
          sug.characterNames.some((n) => n.toLowerCase().includes(c.name.toLowerCase()))
        )
        .map((c) => c.id);
      const ill = await api.generateIllustration(story.id, {
        type: sug.type,
        title: sug.title,
        sceneDescription: sug.sceneSummary,
        characterIds: charIds.length > 0 ? charIds : undefined,
        chapterId: currentChapter.id,
      });
      await api.updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
        illustrationSuggestion: { ...sug, status: 'generated', illustrationId: ill.id },
      });
      await onRefresh();
      onNotify('Ilustração da cena salva na Galeria!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao gerar ilustração.');
    } finally {
      setGeneratingIllust(false);
    }
  };

  const [uploadingIllust, setUploadingIllust] = useState(false);
  const chapterIllustInputRef = useRef<HTMLInputElement | null>(null);

  const handleCopyIllustrationPrompt = async () => {
    const sug = currentChapter?.activeVersion.illustrationSuggestion;
    if (!sug) return;
    const matchedChars = story.characters.filter((c) =>
      sug.characterNames.some((n) => n.toLowerCase().includes(c.name.toLowerCase()))
    );
    const visualLines = matchedChars
      .map((c) => {
        const vp = c.visualProfile;
        const traits = [
          vp.hair && `cabelo ${vp.hair}`,
          vp.eyeColor && `olhos ${vp.eyeColor}`,
          vp.skinTone && `pele ${vp.skinTone}`,
          vp.physicalTraits,
          vp.signatureClothing,
          vp.distinctiveElements,
        ]
          .filter(Boolean)
          .join(', ');
        return traits ? `- ${c.name}: ${traits}` : '';
      })
      .filter(Boolean)
      .join('\n');

    const promptText = [
      `Ilustração digital 2D semi-realista estilo capa de romance editorial / webtoon sofisticado, traços delicados, pintura digital com sombras e iluminação suaves, cenário detalhado. NÃO usar fotografia, NÃO parecer foto real, NÃO usar 3D, NÃO usar cartoon infantil, sem texto na imagem.`,
      `Cena (${sug.title}): ${sug.sceneSummary}`,
      visualLines ? `Aparência dos personagens:\n${visualLines}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      await navigator.clipboard.writeText(promptText);
      onNotify('Prompt copiado! Cole no app do Gemini para gerar grátis e depois toque em "Enviar imagem".');
    } catch {
      onNotify('Não foi possível copiar automaticamente. Selecione o texto da cena acima.');
    }
  };

  const handleUploadChapterIllustration = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const sug = currentChapter?.activeVersion.illustrationSuggestion;
    if (!file || !currentChapter || !sug) return;
    setUploadingIllust(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('purpose', 'gallery');
      formData.append('type', sug.type || 'cena_importante');
      formData.append('title', sug.title);
      formData.append('chapterId', currentChapter.id);
      const res = await api.uploadIllustration(story.id, formData);
      await api.updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
        illustrationSuggestion: {
          ...sug,
          status: 'generated',
          illustrationId: res.illustration?.id,
        },
      });
      await onRefresh();
      onNotify('Ilustração adicionada ao capítulo e salva na Galeria!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao enviar imagem.');
    } finally {
      setUploadingIllust(false);
    }
  };

  const handleDismissIllustrationSuggestion = async () => {
    const sug = currentChapter?.activeVersion.illustrationSuggestion;
    if (!currentChapter || !sug) return;
    await api.updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
      illustrationSuggestion: { ...sug, status: 'dismissed' },
    });
    await onRefresh();
  };

  const handleDismissExtraPovSuggestion = async () => {
    const sug = currentChapter?.activeVersion.extraPovSuggestion;
    if (!currentChapter || !sug) return;
    await api.updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
      extraPovSuggestion: { ...sug, status: 'dismissed' },
    });
    await onRefresh();
  };

  const handleAcceptExtraPovSuggestion = async () => {
    const sug = currentChapter?.activeVersion.extraPovSuggestion;
    if (!currentChapter || !sug || isJobActive || submittingJob) return;
    await api
      .updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
        extraPovSuggestion: { ...sug, status: 'accepted' },
      })
      .catch(() => {});
    await handleStartBackgroundGeneration({
      characterName: sug.characterName,
      roleDescription: sug.roleDescription,
      direction: sug.suggestedScene || sug.reason,
    });
  };

  const chapterIllustrations = currentChapter
    ? story.illustrations.filter((i) => i.chapterId === currentChapter.id)
    : [];

  // Lê apenas o POV realmente salvo no capítulo (não inventa rótulos retroativos para capítulos antigos!)
  const storedChapterPovRole = currentChapter ? getStoredChapterPovRole(currentChapter) : null;
  const storedChapterPovPerson =
    currentChapter && storedChapterPovRole
      ? currentChapter.activeVersion.povPerson ||
        resolveEffectivePovPerson(storedChapterPovRole, story.pov)
      : null;

  const currentPovSelectionSummary =
    preferredPovRole === 'auto'
      ? 'POV: IA escolhe (livre)'
      : preferredPovRole === 'protagonista_ela'
        ? `POV: ${povPlan.femaleProtagonistName} (1ª pessoa)`
        : preferredPovRole === 'protagonista_ele'
          ? `POV: ${povPlan.maleProtagonistName} (${formatPovPersonLabel(resolveMalePovPerson(story.pov))})`
          : `Extra: ${extraPovName.trim() || 'Outro personagem'}`;

  return (
    <div className="page-container reading-container" ref={chapterTopRef}>
      <StorySubNav story={story} activeTab="reading" onSelectTab={onSelectTab} />

      {/* Barra compacta e limpa de navegação de capítulos */}
      <div className="reader-toolbar">
        <div className="reader-chapter-nav">
          <button
            type="button"
            className="topbar-icon-btn"
            style={{ width: 34, height: 34 }}
            disabled={resolvedIndex <= 0}
            aria-label="Capítulo anterior"
            onClick={() => {
              if (resolvedIndex > 0) goToChapter(story.chapters[resolvedIndex - 1].id);
            }}
          >
            <ChevronLeft size={16} />
          </button>

          <select
            aria-label="Selecionar capítulo"
            className="select reader-chapter-select"
            value={currentChapter?.id || ''}
            onChange={(e) => goToChapter(e.target.value)}
          >
            {story.chapters.length === 0 ? (
              <option value="">Começar Capítulo 1</option>
            ) : (
              story.chapters.map((ch) => {
                const r = getStoredChapterPovRole(ch);
                const shortTag = r
                  ? r === 'extra' && ch.activeVersion.povCharacterName
                    ? ` (Extra: ${ch.activeVersion.povCharacterName})`
                    : ` (${formatPovRoleShort(r)})`
                  : '';
                return (
                  <option key={ch.id} value={ch.id}>
                    Cap. {ch.chapterNumber}
                    {shortTag} — {ch.activeVersion.title}
                  </option>
                );
              })
            )}
          </select>

          <button
            type="button"
            className="topbar-icon-btn"
            style={{ width: 34, height: 34 }}
            disabled={resolvedIndex < 0 || resolvedIndex >= story.chapters.length - 1}
            aria-label="Próximo capítulo"
            onClick={() => {
              if (resolvedIndex < story.chapters.length - 1) {
                goToChapter(story.chapters[resolvedIndex + 1].id);
              }
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <button
          type="button"
          className={`btn btn-sm ${showChapterTools ? 'btn-wine' : 'btn-secondary'}`}
          onClick={() => setShowChapterTools((v) => !v)}
        >
          <SlidersHorizontal size={14} />
          Opções
        </button>
      </div>

      {/* Painel recolhível de Opções do Capítulo (aparece só quando a usuária pedir!) */}
      {showChapterTools && (
        <div className="card-blush" style={{ marginBottom: 18 }}>
          <div className="grid-2" style={{ gap: 10, marginBottom: 12 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Ritmo da escrita</label>
              <select
                className="select"
                value={story.pacing}
                onChange={(e) => handleChangePacing(e.target.value as StoryPacing)}
              >
                <option value="lento_detalhado">Lento e detalhado (padrão literário)</option>
                <option value="equilibrado">Equilibrado</option>
                <option value="dinamico">Dinâmico</option>
              </select>
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>POV do protagonista (ele)</label>
              <select
                className="select"
                value={story.pov === 'primeira_pessoa' ? 'primeira_pessoa' : 'terceira_pessoa_limitada'}
                onChange={(e) => handleChangeMalePov(e.target.value as PointOfView)}
              >
                <option value="terceira_pessoa_limitada">3ª pessoa limitada (Ela em 1ª)</option>
                <option value="primeira_pessoa">1ª pessoa (Ela e Ele em 1ª)</option>
              </select>
            </div>
          </div>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 12px' }}>
            POV flexível: sem sequência fixa — você ou a IA escolhem o melhor olhar para cada cena,
            desenvolvendo ambos os protagonistas ao longo da história.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {currentChapter && (
              <>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setRewriteOpen((v) => !v);
                    setShowChapterTools(false);
                  }}
                >
                  <RefreshCw size={14} />
                  Reescrever capítulo
                </button>
                <button className="btn btn-secondary btn-sm" onClick={openManualEdit}>
                  <Edit3 size={14} />
                  Editar texto
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setShowVersionsDrawer((v) => !v);
                    setShowChapterTools(false);
                  }}
                >
                  <History size={14} />
                  Versões ({currentChapter.versionCount})
                </button>
              </>
            )}
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setManualNewOpen((v) => !v);
                setShowChapterTools(false);
              }}
            >
              <Plus size={14} />
              Escrever manualmente
            </button>
          </div>
        </div>
      )}

      {/* Reescrita com IA */}
      {rewriteOpen && currentChapter && (
        <div className="card-blush" style={{ marginBottom: 18 }}>
          <h3 style={{ margin: '0 0 8px', color: 'var(--accent-wine)', fontFamily: 'var(--font-display)' }}>
            Reescrever Capítulo {currentChapter.chapterNumber}
          </h3>
          <textarea
            className="textarea"
            placeholder="Descreva o que deseja mudar neste capítulo (a versão anterior continuará salva)..."
            value={rewriteInstruction}
            onChange={(e) => setRewriteInstruction(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary btn-sm"
              disabled={rewriting || !rewriteInstruction.trim()}
              onClick={handleRewriteAI}
            >
              <RefreshCw size={14} />
              {rewriting ? 'Reescrevendo...' : 'Reescrever com IA'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setRewriteOpen(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Edição manual */}
      {manualEditOpen && currentChapter && (
        <div className="card" style={{ marginBottom: 18 }}>
          <h3 style={{ margin: '0 0 12px', color: 'var(--accent-wine)', fontFamily: 'var(--font-display)' }}>
            Editar Capítulo {currentChapter.chapterNumber}
          </h3>
          <div className="field">
            <label>Título</label>
            <input
              className="input"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Texto</label>
            <textarea
              className="textarea"
              style={{ minHeight: 240, fontFamily: 'var(--font-reading)' }}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary btn-sm" onClick={() => handleSaveManualEdit(true)}>
              Salvar como nova versão
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => handleSaveManualEdit(false)}>
              Atualizar esta versão
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setManualEditOpen(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Histórico de Versões */}
      {showVersionsDrawer && currentChapter && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
              Versões — Capítulo {currentChapter.chapterNumber}
            </h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary btn-sm" onClick={handleApproveChapter}>
                <Check size={14} /> Aprovar
              </button>
              <button className="btn btn-danger btn-sm" onClick={handleDeleteChapter}>
                <Trash2 size={14} /> Excluir
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowVersionsDrawer(false)}>
                <X size={14} />
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(currentChapter.versions || [currentChapter.activeVersion]).map((v) => (
              <div
                key={v.id}
                className="card-blush"
                style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
              >
                <div>
                  <strong>v{v.versionNumber} — {v.title}</strong>{' '}
                  {v.isActive && <span className="badge badge-wine">Ativa</span>}
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                    {v.wordCount} palavras · {v.status}
                  </div>
                </div>
                {!v.isActive && (
                  <button className="btn btn-secondary btn-sm" onClick={() => handleRestoreVersion(v.id)}>
                    <RotateCcw size={13} /> Restaurar
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Novo capítulo manual */}
      {manualNewOpen && (
        <form className="card" style={{ marginBottom: 18 }} onSubmit={handleCreateManualChapter}>
          <h3 style={{ margin: '0 0 12px', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
            Escrever Capítulo Manualmente
          </h3>
          <div className="field">
            <label>Título</label>
            <input
              className="input"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>Conteúdo</label>
            <textarea
              className="textarea"
              style={{ minHeight: 180, fontFamily: 'var(--font-reading)' }}
              value={manualContent}
              onChange={(e) => setManualContent(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primary btn-sm">Salvar</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setManualNewOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* LEITURA LIMPA DO CAPÍTULO */}
      {currentChapter ? (
        <article className="reading-paper">
          <div className="chapter-eyebrow">Capítulo {currentChapter.chapterNumber}</div>
          <h2 className="chapter-heading">{currentChapter.activeVersion.title}</h2>
          <div className="chapter-meta-bar" style={{ flexWrap: 'wrap' }}>
            {storedChapterPovRole && (
              <span
                className={`badge ${
                  storedChapterPovRole === 'extra' ? 'badge-accent' : 'badge-wine'
                }`}
                style={{ fontSize: '0.73rem' }}
              >
                <Eye size={11} />
                {storedChapterPovRole === 'protagonista_ela'
                  ? `POV Dela${currentChapter.activeVersion.povCharacterName ? ` · ${currentChapter.activeVersion.povCharacterName}` : ''} · 1ª pessoa`
                  : storedChapterPovRole === 'protagonista_ele'
                    ? `POV Dele${currentChapter.activeVersion.povCharacterName ? ` · ${currentChapter.activeVersion.povCharacterName}` : ''} · ${
                        storedChapterPovPerson ? formatPovPersonLabel(storedChapterPovPerson) : '3ª pessoa'
                      }`
                    : `Capítulo Extra · ${currentChapter.activeVersion.povCharacterName || 'Outro olhar'}`}
              </span>
            )}
            {currentChapter.activeVersion.revisitsPreviousScene && (
              <span className="badge" style={{ fontSize: '0.72rem' }}>
                Mesmo acontecimento · outro olhar
              </span>
            )}
            <span>{currentChapter.activeVersion.wordCount} palavras</span>
            {currentChapter.activeVersion.timelineLabel && (
              <>
                <span>·</span>
                <span>{currentChapter.activeVersion.timelineLabel}</span>
              </>
            )}
          </div>

          {chapterIllustrations.length > 0 && (
            <div style={{ marginBottom: 24, textAlign: 'center' }}>
              {chapterIllustrations.map((ill) => (
                <figure key={ill.id} style={{ margin: '0 0 16px' }}>
                  <img
                    src={ill.imageUrl}
                    alt={ill.title}
                    style={{ maxWidth: '100%', maxHeight: 400, borderRadius: 14 }}
                  />
                  <figcaption style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 6 }}>
                    {ill.title}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          <div className="literary-prose">
            {currentChapter.activeVersion.content
              .split(/\n+/)
              .map((p) => p.trim())
              .filter(Boolean)
              .map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
          </div>
        </article>
      ) : !isJobActive ? (
        <div className="empty-state" style={{ marginBottom: 20 }}>
          <Sparkles size={30} style={{ color: 'var(--accent-antique)' }} />
          <h3>Pronta para começar a ler?</h3>
          <p>
            Toque em <strong>Continuar / POV</strong> na barra fixa abaixo para começar o{' '}
            <strong>Capítulo 1</strong> seguindo exatamente a sua ideia.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isJobActive}
            onClick={() => setSheetOpen(true)}
          >
            <Feather size={16} />
            Começar Capítulo 1
          </button>
        </div>
      ) : null}

      {/* STREAMING PROGRESSIVO AO VIVO (O TEXTO APARECE CONFORME A IA ESCREVE) */}
      {isJobActive && (
        <article
          ref={liveStreamRef}
          className="reading-paper live-stream-paper"
          aria-live="polite"
        >
          <div className="live-stream-header">
            <div className="live-stream-badge">
              <span className="live-pulse-dot" />
              <span>
                {liveProgress?.stageLabel ||
                  (effectiveJob?.operation.startsWith('quick_scene')
                    ? 'Escrevendo sua cena rápida ao vivo…'
                    : effectiveJob?.operation.startsWith('rewrite_chapter')
                      ? 'Reescrevendo capítulo ao vivo…'
                      : 'Preparando contexto e abrindo a cena…')}
              </span>
            </div>
            <span className="badge badge-wine" style={{ fontSize: '0.73rem' }}>
              {liveProgress?.wordCount
                ? `${liveProgress.wordCount} palavras · ${elapsedSec}s`
                : `${elapsedSec}s`}
            </span>
          </div>

          {liveProgress?.partialTitle && (
            <h2 className="chapter-heading" style={{ marginBottom: 16 }}>
              {liveProgress.partialTitle}
            </h2>
          )}

          {liveProgress?.partialText ? (
            <div className="literary-prose">
              {liveProgress.partialText
                .split(/\n+/)
                .map((p) => p.trim())
                .filter(Boolean)
                .map((paragraph, idx, arr) => (
                  <p key={idx}>
                    {paragraph}
                    {idx === arr.length - 1 && liveProgress.stage !== 'saving' && (
                      <span className="stream-caret" aria-hidden="true" />
                    )}
                  </p>
                ))}
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '18px 8px', color: 'var(--text-secondary)' }}>
              <Loader2 size={24} className="spin-icon" style={{ color: 'var(--accent-wine)', marginBottom: 8 }} />
              <p style={{ margin: '0 0 6px', fontSize: '0.92rem' }}>
                O texto vai começar a aparecer aqui em poucos segundos…
              </p>
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Se preferir, você pode sair da tela ou minimizar o app — a escrita continua no servidor e salva automaticamente.
              </p>
            </div>
          )}
        </article>
      )}

      {/* Sugestão opcional da IA de Capítulo Extra de outro personagem */}
      {currentChapter?.activeVersion.extraPovSuggestion &&
        currentChapter.activeVersion.extraPovSuggestion.status === 'pending' && (
          <div className="card-blush" style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <span className="badge badge-wine" style={{ marginBottom: 6 }}>
                  <UserPlus size={12} /> Sugestão de Capítulo Extra (opcional)
                </span>
                <h3 style={{ margin: '4px 0', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
                  POV de {currentChapter.activeVersion.extraPovSuggestion.characterName} (
                  {currentChapter.activeVersion.extraPovSuggestion.roleDescription})
                </h3>
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  {currentChapter.activeVersion.extraPovSuggestion.reason}
                </p>
                {currentChapter.activeVersion.extraPovSuggestion.suggestedScene && (
                  <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Cena sugerida: {currentChapter.activeVersion.extraPovSuggestion.suggestedScene}
                  </p>
                )}
              </div>
              <button className="btn btn-ghost btn-sm" onClick={handleDismissExtraPovSuggestion}>
                <X size={14} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button
                className="btn btn-primary btn-sm"
                disabled={isJobActive || submittingJob}
                onClick={handleAcceptExtraPovSuggestion}
              >
                <UserPlus size={14} />
                {isJobActive
                  ? 'Geração em andamento…'
                  : `Escrever Capítulo Extra (${currentChapter.activeVersion.extraPovSuggestion.characterName})`}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={handleDismissExtraPovSuggestion}>
                Agora não
              </button>
            </div>
          </div>
        )}

      {/* Sugestão opcional de ilustração */}
      {currentChapter?.activeVersion.illustrationSuggestion &&
        currentChapter.activeVersion.illustrationSuggestion.status === 'pending' && (
          <div className="card-blush" style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <span className="badge badge-accent" style={{ marginBottom: 6 }}>
                  <ImageIcon size={12} /> Ilustrar esta cena? (opcional)
                </span>
                <h3 style={{ margin: '4px 0', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
                  {currentChapter.activeVersion.illustrationSuggestion.title}
                </h3>
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  {currentChapter.activeVersion.illustrationSuggestion.sceneSummary}
                </p>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={handleDismissIllustrationSuggestion}>
                <X size={14} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={generatingIllust || uploadingIllust}
                onClick={handleAcceptIllustrationSuggestion}
              >
                <ImageIcon size={14} />
                {generatingIllust ? 'Pintando...' : 'Gerar ilustração 2D'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleCopyIllustrationPrompt}
              >
                <Copy size={14} />
                Copiar prompt
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={uploadingIllust}
                onClick={() => chapterIllustInputRef.current?.click()}
              >
                <Upload size={14} />
                {uploadingIllust ? 'Enviando...' : 'Enviar imagem'}
              </button>
              <input
                ref={chapterIllustInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleUploadChapterIllustration}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleDismissIllustrationSuggestion}>
                Agora não
              </button>
            </div>
          </div>
        )}

      {/* Escolhas interativas (quando houver no final do capítulo) */}
      {currentChapter?.activeVersion.choicePrompt && (
        <section className="choice-card">
          <div className="page-kicker">Sua Decisão</div>
          <h3 style={{ margin: '4px 0 12px', fontFamily: 'var(--font-display)', fontSize: '1.38rem', color: 'var(--accent-wine)' }}>
            {currentChapter.activeVersion.choicePrompt.question}
          </h3>

          {currentChapter.activeVersion.choicePrompt.options.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`choice-option-btn ${selectedChoiceKey === opt.key ? 'selected' : ''}`}
              onClick={() => setSelectedChoiceKey(opt.key)}
            >
              <span className="choice-letter">{opt.key}</span>
              <span>{opt.label}</span>
            </button>
          ))}

          <button
            type="button"
            className={`choice-option-btn ${selectedChoiceKey === 'D' ? 'selected' : ''}`}
            onClick={() => setSelectedChoiceKey('D')}
          >
            <span className="choice-letter">D</span>
            <span>Quero escolher outra reação livremente</span>
          </button>

          {selectedChoiceKey === 'D' && (
            <textarea
              className="textarea"
              style={{ marginTop: 8 }}
              placeholder="Escreva como gostaria que reagisse..."
              value={freeChoiceText}
              onChange={(e) => setFreeChoiceText(e.target.value)}
            />
          )}

          {selectedChoiceKey && (
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={isJobActive}
                onClick={() => setSheetOpen(true)}
              >
                <Feather size={14} /> Confirmar escolha e continuar
              </button>
            </div>
          )}
        </section>
      )}

      {/* BARRA FIXA DE ACESSO RÁPIDO (SEMPRE ACESSÍVEL SEM PRECISAR ROLAR ATÉ O FIM!) */}
      <div className="reader-quick-dock" role="region" aria-label="Controles rápidos de continuação">
        {isJobActive ? (
          <>
            <div className="reader-dock-info">
              <div className="reader-dock-title">
                <Loader2 size={15} className="spin-icon" />
                {liveProgress?.wordCount
                  ? `Escrevendo ao vivo · ${liveProgress.wordCount} palavras (${elapsedSec}s)`
                  : effectiveJob?.status === 'queued'
                    ? `Iniciando… (${elapsedSec}s)`
                    : effectiveJob?.operation.startsWith('quick_scene')
                      ? `Escrevendo cena rápida… (${elapsedSec}s)`
                      : effectiveJob?.operation.startsWith('rewrite_chapter')
                        ? `Reescrevendo capítulo… (${elapsedSec}s)`
                        : `Escrevendo Capítulo ${story.chapters.length + 1}… (${elapsedSec}s)`}
              </div>
              <div className="reader-dock-sub">
                {liveProgress?.stageLabel || 'Pode sair ou minimizar — salvamos automaticamente'}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ flexShrink: 0 }}
              onClick={() => liveStreamRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              Ver ao vivo
            </button>
          </>
        ) : isJobCompletedReady && effectiveJob?.resultChapterId ? (
          <>
            <div className="reader-dock-info">
              <div className="reader-dock-title">
                <CheckCircle2 size={15} />
                Capítulo {effectiveJob.resultChapterNumber || story.chapters.length} pronto!
              </div>
              <div className="reader-dock-sub">Salvo na sua história</div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ flexShrink: 0 }}
              onClick={() => goToChapter(effectiveJob.resultChapterId!)}
            >
              Ler agora
            </button>
          </>
        ) : isJobFailed && effectiveJob ? (
          <>
            <div className="reader-dock-info">
              <div className="reader-dock-title">
                <AlertCircle size={15} />
                Erro na geração
              </div>
              <div className="reader-dock-sub">
                {effectiveJob.errorMessage || 'Tente novamente em instantes'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={submittingJob}
                onClick={handleRetryFailedJob}
              >
                <RefreshCw size={13} /> Tentar novamente
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '7px 9px' }}
                aria-label="Abrir opções de continuação"
                onClick={() => setSheetOpen(true)}
              >
                <SlidersHorizontal size={14} />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="reader-dock-info">
              <div className="reader-dock-title">
                {story.chapters.length === 0
                  ? 'Capítulo 1 pronto para começar'
                  : `Próximo: Capítulo ${story.chapters.length + 1}`}
              </div>
              <div className="reader-dock-sub">{currentPovSelectionSummary}</div>
            </div>
            <button
              id="open-continuation-sheet-btn"
              type="button"
              className="btn btn-primary btn-sm"
              style={{ flexShrink: 0 }}
              onClick={() => setSheetOpen(true)}
            >
              <Feather size={14} />
              Continuar · POV
            </button>
          </>
        )}
      </div>

      {/* PAINEL RÁPIDO DE CONTINUAÇÃO (BOTÃO CONTINUAR + POV + INSTRUÇÕES JUNTOS!) */}
      {sheetOpen && (
        <div
          className="continuation-sheet-backdrop"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="continuation-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Continuar história"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                marginBottom: 12,
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontFamily: 'var(--font-display)',
                    fontSize: '1.42rem',
                    color: 'var(--accent-wine)',
                  }}
                >
                  {story.chapters.length === 0
                    ? 'Começar Capítulo 1'
                    : generationMode === 'quick_scene' && currentChapter
                      ? `Cena rápida — Cap. ${currentChapter.chapterNumber}`
                      : `Continuar — Capítulo ${story.chapters.length + 1}`}
                </h3>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Ela: {povPlan.femaleChapterCount} cap. · Ele: {povPlan.maleChapterCount} cap.
                  {povPlan.extraChapterCount > 0 ? ` · Extras: ${povPlan.extraChapterCount}` : ''}
                  {povPlan.missingProtagonistRole && story.chapters.length > 0
                    ? ` · ${
                        povPlan.missingProtagonistRole === 'protagonista_ela'
                          ? povPlan.femaleProtagonistName
                          : povPlan.maleProtagonistName
                      } ainda não narrou`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label="Fechar painel"
                onClick={() => setSheetOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            {/* 0. Modo de escrita: Capítulo Completo vs Cena Rápida / Flashback */}
            {story.chapters.length > 0 && (
              <div className="field" style={{ marginBottom: 10 }}>
                <label>Formato da escrita</label>
                <div className="mode-toggle-grid">
                  <button
                    type="button"
                    className={`mode-toggle-btn ${generationMode === 'full_chapter' ? 'selected' : ''}`}
                    onClick={() => setGenerationMode('full_chapter')}
                  >
                    <strong>
                      <Feather size={14} /> Capítulo completo
                    </strong>
                    <small>Novo capítulo longo com desenvolvimento completo</small>
                  </button>
                  <button
                    type="button"
                    className={`mode-toggle-btn ${generationMode === 'quick_scene' ? 'selected' : ''}`}
                    onClick={() => setGenerationMode('quick_scene')}
                  >
                    <strong>
                      <Zap size={14} /> Cena rápida / Flashback
                    </strong>
                    <small>Sonho, flashback ou trecho focado no Cap. atual (segundos)</small>
                  </button>
                </div>
              </div>
            )}

            {/* 1. Escolha flexível de POV (sem alternância obrigatória) */}
            <div className="field" style={{ marginBottom: 10 }}>
              <label>Ponto de vista (escolha livre)</label>
              <div className="pov-choice-grid">
                <button
                  type="button"
                  className={`pov-choice-btn ${preferredPovRole === 'auto' ? 'selected' : ''}`}
                  onClick={() => setPreferredPovRole('auto')}
                >
                  <strong>IA escolhe (livre)</strong>
                  <small>Melhor olhar para a cena, sem sequência fixa</small>
                </button>
                <button
                  type="button"
                  className={`pov-choice-btn ${preferredPovRole === 'protagonista_ela' ? 'selected' : ''}`}
                  onClick={() => setPreferredPovRole('protagonista_ela')}
                >
                  <strong>{povPlan.femaleProtagonistName} (Ela)</strong>
                  <small>1ª pessoa · pensamentos e emoções dela</small>
                </button>
                <button
                  type="button"
                  className={`pov-choice-btn ${preferredPovRole === 'protagonista_ele' ? 'selected' : ''}`}
                  onClick={() => setPreferredPovRole('protagonista_ele')}
                >
                  <strong>{povPlan.maleProtagonistName} (Ele)</strong>
                  <small>{formatPovPersonLabel(resolveMalePovPerson(story.pov))} · perspectiva dele</small>
                </button>
                <button
                  type="button"
                  className={`pov-choice-btn ${preferredPovRole === 'extra' ? 'selected' : ''}`}
                  onClick={() => setPreferredPovRole('extra')}
                >
                  <strong>Personagem Extra</strong>
                  <small>Amiga, irmão, antagonista ou familiar</small>
                </button>
              </div>
            </div>

            {/* Campos do personagem secundário quando Extra estiver selecionado */}
            {preferredPovRole === 'extra' && (
              <div className="card-blush" style={{ marginBottom: 12 }}>
                {secondaryCharacters.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                    {secondaryCharacters.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`btn btn-sm ${
                          extraPovName.toLowerCase() === c.name.toLowerCase()
                            ? 'btn-wine'
                            : 'btn-secondary'
                        }`}
                        onClick={() => {
                          setExtraPovName(c.name);
                          setExtraPovRoleDesc(c.role);
                        }}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="grid-2" style={{ gap: 8 }}>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Nome do personagem</label>
                    <input
                      className="input"
                      placeholder="Ex.: melhor amiga, irmão, antagonista..."
                      value={extraPovName}
                      onChange={(e) => setExtraPovName(e.target.value)}
                    />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Narração</label>
                    <select
                      className="select"
                      value={extraPovPerson}
                      onChange={(e) => setExtraPovPerson(e.target.value as ChapterPovPerson)}
                    >
                      <option value="terceira_pessoa_limitada">3ª pessoa limitada</option>
                      <option value="primeira_pessoa">1ª pessoa</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* 2. Campo de instruções adicionais */}
            <div className="field" style={{ marginBottom: 8 }}>
              <label>
                {generationMode === 'quick_scene'
                  ? 'Descreva o flashback, sonho ou cena rápida'
                  : 'Instruções adicionais (opcional)'}
              </label>
              <textarea
                className="textarea"
                style={{ minHeight: 84 }}
                placeholder={
                  generationMode === 'quick_scene'
                    ? 'Ex.: "Quero que ela tenha um flashback e um sonho ligados aos acontecimentos anteriores..."'
                    : 'Dê alguma ideia, cena, diálogo ou ajuste — ou deixe em branco para a IA continuar naturalmente...'
                }
                value={directionText}
                onChange={(e) => setDirectionText(e.target.value)}
              />
            </div>

            {/* 3. Mesmo acontecimento sob outra perspectiva */}
            {story.chapters.length > 0 && generationMode === 'full_chapter' && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 10,
                  fontSize: '0.83rem',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={revisitPreviousScene}
                  onChange={(e) => setRevisitPreviousScene(e.target.checked)}
                />
                Mostrar o mesmo acontecimento do capítulo anterior sob outra perspectiva
              </label>
            )}

            {/* Opções avançadas (tipo de comando + salto temporal) */}
            <div style={{ marginBottom: 8 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowAdvancedDirection((v) => !v)}
              >
                {showAdvancedDirection ? 'Ocultar opções avançadas' : '+ Tipo de comando ou salto temporal'}
              </button>
            </div>

            {showAdvancedDirection && (
              <div className="card-blush" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                  {(
                    [
                      ['direcao', 'Direção suave'],
                      ['acontecimento', 'Acontecimento'],
                      ['correcao', 'Correção'],
                    ] as Array<[DirectionKind, string]>
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      className={`btn btn-sm ${directionKind === kind ? 'btn-wine' : 'btn-secondary'}`}
                      onClick={() => setDirectionKind(kind)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowTimeSkip((v) => !v)}
                >
                  <Clock size={14} />
                  {showTimeSkip ? 'Cancelar salto temporal' : 'Avançar no tempo (salto temporal)'}
                </button>

                {showTimeSkip && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input
                        className="input"
                        style={{ flex: '1 1 200px' }}
                        placeholder='Ex.: "Avançar 2 meses"'
                        value={timeSkipInput}
                        onChange={(e) => {
                          setTimeSkipInput(e.target.value);
                          setTimeSkipValidation(null);
                        }}
                      />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleValidateSkip}>
                        Validar cronologia
                      </button>
                    </div>
                    {timeSkipValidation && (
                      <div style={{ marginTop: 8, fontSize: '0.83rem' }}>
                        {timeSkipValidation.warnings.map((w, i) => (
                          <div key={i} style={{ color: 'var(--accent-wine)', marginBottom: 4 }}>
                            • {w}
                          </div>
                        ))}
                        {timeSkipValidation.requiresConfirmation && (
                          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                            <input
                              type="checkbox"
                              checked={timeSkipConfirmed}
                              onChange={(e) => setTimeSkipConfirmed(e.target.checked)}
                            />
                            Confirmo este salto respeitando as etapas atuais.
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {errorBanner && (
              <div className="banner banner-error" style={{ marginBottom: 12 }}>
                <div>{errorBanner.msg}</div>
                {errorBanner.needsSetup && (
                  <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('/configuracoes')}>
                    Configurar IA
                  </button>
                )}
              </div>
            )}

            <button
              id="generate-next-chapter-btn"
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '14px 20px', fontSize: '0.95rem' }}
              disabled={
                submittingJob ||
                isJobActive ||
                (showTimeSkip && Boolean(timeSkipValidation?.requiresConfirmation) && !timeSkipConfirmed)
              }
              onClick={() => handleStartBackgroundGeneration()}
            >
              {generationMode === 'quick_scene' && story.chapters.length > 0 ? (
                <Zap size={17} />
              ) : (
                <Feather size={17} />
              )}
              {submittingJob
                ? 'Iniciando ao vivo…'
                : story.chapters.length === 0
                  ? 'Escrever Capítulo 1 (ao vivo)'
                  : generationMode === 'quick_scene' && currentChapter
                    ? `Adicionar cena rápida ao Cap. ${currentChapter.chapterNumber}`
                    : `Continuar — Capítulo ${story.chapters.length + 1}`}
            </button>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center', margin: '8px 0 0' }}>
              O texto aparece ao vivo enquanto escreve — e continua no servidor mesmo se você minimizar ou sair.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
