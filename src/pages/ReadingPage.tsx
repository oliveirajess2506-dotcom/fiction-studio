import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Eye,
  Feather,
  History,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Chapter,
  ChapterPovPerson,
  DirectionKind,
  PointOfView,
  StoryDetail,
  StoryPacing,
  TimeSkipValidationResult,
} from '@shared/types';
import {
  computeNextPovPlan,
  formatPovPersonLabel,
  formatPovRoleShort,
  inferChapterPovRole,
  resolveEffectivePovPerson,
  resolveMalePovPerson,
} from '@shared/pov';
import { StorySubNav, type StoryTab } from '../components/StorySubNav';
import { api, ApiError } from '../services/api';

interface Props {
  story: StoryDetail;
  onRefresh: () => Promise<void>;
  onSelectTab: (tab: StoryTab) => void;
  onNavigate: (path: string) => void;
  onNotify: (msg: string) => void;
}

export const ReadingPage: React.FC<Props> = ({
  story,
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

  const currentIndex = story.chapters.findIndex((c) => c.id === activeChapterId);
  const resolvedIndex = currentIndex >= 0 ? currentIndex : story.chapters.length - 1;
  const currentChapter: Chapter | undefined = story.chapters[resolvedIndex];

  // Menu recolhível de ferramentas do capítulo (mantém a leitura limpa!)
  const [showChapterTools, setShowChapterTools] = useState(false);

  // Direção criativa para o próximo capítulo
  const [showAdvancedDirection, setShowAdvancedDirection] = useState(false);
  const [directionKind, setDirectionKind] = useState<DirectionKind>('direcao');
  const [directionText, setDirectionText] = useState('');
  const [selectedChoiceKey, setSelectedChoiceKey] = useState<'A' | 'B' | 'C' | 'D' | null>(null);
  const [freeChoiceText, setFreeChoiceText] = useState('');

  // Alternância obrigatória de POV + Capítulo Extra + Cena Espelhada
  const [chapterPovMode, setChapterPovMode] = useState<'obrigatorio' | 'extra'>('obrigatorio');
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

  // Geração / Reescrita / Edição manual
  const [generating, setGenerating] = useState(false);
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

  // Plano determinístico do próximo POV obrigatório (e eventual extra selecionado)
  const mandatoryPlan = computeNextPovPlan(story, story.chapters, story.characters);
  const activePlan =
    chapterPovMode === 'extra' && extraPovName.trim()
      ? computeNextPovPlan(story, story.chapters, story.characters, {
          extraPovCharacterName: extraPovName.trim(),
          extraPovPerson,
        })
      : mandatoryPlan;

  const secondaryCharacters = story.characters.filter(
    (c) => c.role !== 'protagonista' && c.role !== 'par_romantico'
  );

  const goToChapter = (chapterId: string) => {
    setActiveChapterId(chapterId);
    setSelectedChoiceKey(null);
    setFreeChoiceText('');
    setErrorBanner(null);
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
          ? 'POV do protagonista (ele) alterado para 1ª pessoa. A protagonista (ela) segue sempre em 1ª pessoa.'
          : 'POV do protagonista (ele) alterado para 3ª pessoa limitada. A protagonista (ela) segue sempre em 1ª pessoa.'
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

  const handleGenerateNextChapter = async (overrideExtra?: {
    characterName: string;
    roleDescription?: string;
    direction?: string;
  }) => {
    if (generating) return;

    const useExtraName =
      overrideExtra?.characterName?.trim() ||
      (chapterPovMode === 'extra' ? extraPovName.trim() : '');

    if (chapterPovMode === 'extra' && !useExtraName && !overrideExtra) {
      const msg = 'Digite o nome do personagem para escrever o capítulo extra.';
      setErrorBanner({ msg });
      onNotify(msg);
      return;
    }

    setGenerating(true);
    setErrorBanner(null);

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
      const res = await api.generateChapter(story.id, {
        userDirection: overrideExtra?.direction || directionText.trim() || undefined,
        directionKind,
        selectedChoiceText,
        timeSkipInstruction: showTimeSkip && timeSkipInput.trim() ? timeSkipInput.trim() : undefined,
        timeSkipConfirmed,
        extraPovCharacterName: useExtraName || undefined,
        extraPovRoleDescription:
          overrideExtra?.roleDescription ||
          (chapterPovMode === 'extra' ? extraPovRoleDesc.trim() || undefined : undefined),
        extraPovPerson: useExtraName ? extraPovPerson : undefined,
        revisitPreviousScene: revisitPreviousScene || undefined,
      });
      await onRefresh();
      setActiveChapterId(res.chapter.id);
      setDirectionText('');
      setSelectedChoiceKey(null);
      setFreeChoiceText('');
      setChapterPovMode('obrigatorio');
      setExtraPovName('');
      setExtraPovRoleDesc('');
      setRevisitPreviousScene(false);
      setShowTimeSkip(false);
      setTimeSkipInput('');
      setTimeSkipValidation(null);
      onNotify(`Capítulo ${res.chapter.chapterNumber} pronto!`);
      setTimeout(() => {
        chapterTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível gerar o próximo capítulo.';
      if (err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED') {
        setErrorBanner({ msg, needsSetup: true });
      } else {
        setErrorBanner({ msg });
      }
      onNotify(msg);
    } finally {
      setGenerating(false);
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
    if (!currentChapter || !rewriteInstruction.trim()) return;
    setRewriting(true);
    setErrorBanner(null);
    try {
      const res = await api.rewriteChapterAI(story.id, currentChapter.id, {
        instruction: rewriteInstruction.trim(),
        directionKind: 'correcao',
      });
      await onRefresh();
      setRewriteOpen(false);
      setRewriteInstruction('');
      setShowChapterTools(false);
      onNotify(`Nova versão (v${res.chapter.activeVersion.versionNumber}) criada!`);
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
    if (!currentChapter || !sug || generating) return;
    await api
      .updateChapterVersion(story.id, currentChapter.id, currentChapter.activeVersionId, {
        extraPovSuggestion: { ...sug, status: 'accepted' },
      })
      .catch(() => {});
    await handleGenerateNextChapter({
      characterName: sug.characterName,
      roleDescription: sug.roleDescription,
      direction: sug.suggestedScene || sug.reason,
    });
  };

  const chapterIllustrations = currentChapter
    ? story.illustrations.filter((i) => i.chapterId === currentChapter.id)
    : [];

  const currentChapterPovRole =
    currentChapter && resolvedIndex >= 0
      ? inferChapterPovRole(currentChapter, resolvedIndex)
      : null;
  const currentChapterPovPerson =
    currentChapter && currentChapterPovRole
      ? currentChapterPovRole === 'protagonista_ela'
        ? 'primeira_pessoa'
        : currentChapter.activeVersion.povPerson ||
          resolveEffectivePovPerson(currentChapterPovRole, story.pov)
      : null;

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
              <option value="">Começar Capítulo 1 (Ela · 1ª pessoa)</option>
            ) : (
              story.chapters.map((ch, idx) => {
                const r = inferChapterPovRole(ch, idx);
                const shortTag =
                  r === 'extra' && ch.activeVersion.povCharacterName
                    ? `Extra: ${ch.activeVersion.povCharacterName}`
                    : formatPovRoleShort(r);
                return (
                  <option key={ch.id} value={ch.id}>
                    Cap. {ch.chapterNumber} ({shortTag}) — {ch.activeVersion.title}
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
                <option value="terceira_pessoa_limitada">3ª pessoa limitada (Ela sempre em 1ª)</option>
                <option value="primeira_pessoa">1ª pessoa (Ela e Ele em 1ª)</option>
              </select>
            </div>
          </div>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 12px' }}>
            Alternância obrigatória ativa: a protagonista (ela) narra sempre em <strong>1ª pessoa</strong>;
            os capítulos dele alternam automaticamente usando a opção acima.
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
            {currentChapterPovRole && (
              <span
                className={`badge ${
                  currentChapterPovRole === 'extra' ? 'badge-accent' : 'badge-wine'
                }`}
                style={{ fontSize: '0.73rem' }}
              >
                <Eye size={11} />
                {currentChapterPovRole === 'protagonista_ela'
                  ? `POV Dela${currentChapter.activeVersion.povCharacterName ? ` · ${currentChapter.activeVersion.povCharacterName}` : ''} · 1ª pessoa`
                  : currentChapterPovRole === 'protagonista_ele'
                    ? `POV Dele${currentChapter.activeVersion.povCharacterName ? ` · ${currentChapter.activeVersion.povCharacterName}` : ''} · ${
                        currentChapterPovPerson ? formatPovPersonLabel(currentChapterPovPerson) : '3ª pessoa'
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
      ) : (
        <div className="empty-state" style={{ marginBottom: 20 }}>
          <Sparkles size={30} style={{ color: 'var(--accent-antique)' }} />
          <h3>Pronta para começar a ler?</h3>
          <p>
            Toque no botão abaixo para a escritora começar o <strong>Capítulo 1</strong> pela
            perspectiva da <strong>protagonista (ela) em 1ª pessoa</strong>, seguindo exatamente a
            sua ideia.
          </p>
        </div>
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
                disabled={generating}
                onClick={handleAcceptExtraPovSuggestion}
              >
                <UserPlus size={14} />
                {generating
                  ? 'Escrevendo capítulo extra…'
                  : `Escrever Capítulo Extra (${currentChapter.activeVersion.extraPovSuggestion.characterName})`}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={handleDismissExtraPovSuggestion}>
                Seguir sequência principal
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
                className="btn btn-primary btn-sm"
                disabled={generatingIllust}
                onClick={handleAcceptIllustrationSuggestion}
              >
                <ImageIcon size={14} />
                {generatingIllust ? 'Pintando...' : 'Gerar ilustração 2D'}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={handleDismissIllustrationSuggestion}>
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
        </section>
      )}

      {/* CONTINUAR HISTÓRIA — ALTERNÂNCIA OBRIGATÓRIA DE POV + CAPÍTULO EXTRA OPCIONAL */}
      <section className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 10,
          }}
        >
          <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.4rem', color: 'var(--accent-wine)' }}>
            {story.chapters.length === 0
              ? 'Começar Capítulo 1'
              : `Continuar — Capítulo ${story.chapters.length + 1}`}
          </h3>
          <span className="badge badge-wine" style={{ fontSize: '0.75rem' }}>
            <Eye size={12} />
            {mandatoryPlan.nextRequiredRole === 'protagonista_ela'
              ? `Próximo obrigatório: Ela (${mandatoryPlan.femaleProtagonistName} · 1ª pessoa)`
              : `Próximo obrigatório: Ele (${mandatoryPlan.maleProtagonistName} · ${formatPovPersonLabel(
                  resolveMalePovPerson(story.pov)
                )})`}
          </span>
        </div>

        {/* Alternar entre sequência obrigatória e capítulo extra complementar */}
        {story.chapters.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button
              type="button"
              className={`btn btn-sm ${chapterPovMode === 'obrigatorio' ? 'btn-wine' : 'btn-secondary'}`}
              onClick={() => setChapterPovMode('obrigatorio')}
            >
              <Eye size={13} />
              {mandatoryPlan.nextRequiredRole === 'protagonista_ela'
                ? 'POV Dela (obrigatório · 1ª pessoa)'
                : `POV Dele (obrigatório · ${formatPovPersonLabel(resolveMalePovPerson(story.pov))})`}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${chapterPovMode === 'extra' ? 'btn-wine' : 'btn-secondary'}`}
              onClick={() => setChapterPovMode('extra')}
            >
              <UserPlus size={13} />
              Capítulo Extra (outro personagem)
            </button>
          </div>
        )}

        {/* Configuração de Capítulo Extra (complementar — não substitui o obrigatório!) */}
        {story.chapters.length > 0 && chapterPovMode === 'extra' && (
          <div className="card-blush" style={{ marginBottom: 12 }}>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0 0 10px' }}>
              Capítulo complementar na perspectiva de um amigo, familiar, antagonista ou personagem
              secundário. <strong>Não substitui</strong> a alternância principal — depois voltamos
              para{' '}
              <strong>
                {mandatoryPlan.nextRequiredRole === 'protagonista_ela'
                  ? `${mandatoryPlan.femaleProtagonistName} (Ela)`
                  : `${mandatoryPlan.maleProtagonistName} (Ele)`}
              </strong>
              .
            </p>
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
                  placeholder="Ex.: Sirius, melhor amiga, antagonista..."
                  value={extraPovName}
                  onChange={(e) => setExtraPovName(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Narração do capítulo extra</label>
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

        <textarea
          className="textarea"
          style={{ minHeight: 82 }}
          placeholder="Opcional: dê alguma ideia, acontecimento ou ajuste para o próximo capítulo — ou deixe em branco para a IA continuar naturalmente..."
          value={directionText}
          onChange={(e) => setDirectionText(e.target.value)}
        />

        {/* Opção de revisitar o mesmo acontecimento sob outra perspectiva */}
        {story.chapters.length > 0 && (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginTop: 10,
              fontSize: '0.84rem',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={revisitPreviousScene}
              onChange={(e) => setRevisitPreviousScene(e.target.checked)}
            />
            Mostrar o mesmo acontecimento do capítulo anterior pelo olhar de{' '}
            <strong>{activePlan.characterName}</strong>
          </label>
        )}

        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowAdvancedDirection((v) => !v)}
          >
            {showAdvancedDirection ? 'Ocultar opções avançadas' : '+ Tipo de comando ou salto temporal'}
          </button>
        </div>

        {showAdvancedDirection && (
          <div className="card-blush" style={{ marginTop: 12 }}>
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

        {/* Erro sempre visível BEM AQUI perto do botão! */}
        {errorBanner && (
          <div className="banner banner-error" style={{ marginTop: 14, marginBottom: 0 }}>
            <div>{errorBanner.msg}</div>
            {errorBanner.needsSetup && (
              <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('/configuracoes')}>
                Configurar IA
              </button>
            )}
          </div>
        )}

        <div style={{ marginTop: 14 }}>
          <button
            id="generate-next-chapter-btn"
            className="btn btn-primary"
            style={{ width: '100%', padding: '14px 20px', fontSize: '0.95rem' }}
            disabled={
              generating ||
              (showTimeSkip && Boolean(timeSkipValidation?.requiresConfirmation) && !timeSkipConfirmed)
            }
            onClick={() => handleGenerateNextChapter()}
          >
            <Feather size={17} />
            {generating
              ? `Escrevendo Capítulo ${story.chapters.length + 1}… (pode levar ~20s)`
              : story.chapters.length === 0
                ? 'Escrever Capítulo 1 — POV Dela (1ª pessoa)'
                : chapterPovMode === 'extra'
                  ? `Escrever Capítulo Extra${extraPovName.trim() ? ` — POV de ${extraPovName.trim()}` : ''}`
                  : mandatoryPlan.nextRequiredRole === 'protagonista_ela'
                    ? `Continuar — Capítulo ${story.chapters.length + 1} (POV Dela · 1ª pessoa)`
                    : `Continuar — Capítulo ${story.chapters.length + 1} (POV Dele · ${formatPovPersonLabel(
                        resolveMalePovPerson(story.pov)
                      )})`}
          </button>
        </div>
      </section>
    </div>
  );
};
