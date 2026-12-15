import React, { useState } from 'react';
import {
  Check,
  Clock,
  Edit3,
  Feather,
  History,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Chapter,
  DirectionKind,
  StoryDetail,
  StoryPacing,
  TimeSkipValidationResult,
} from '@shared/types';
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
  const currentChapter: Chapter | undefined =
    story.chapters.find((c) => c.id === activeChapterId) ||
    story.chapters[story.chapters.length - 1];

  // Direção criativa para o próximo capítulo
  const [directionKind, setDirectionKind] = useState<DirectionKind>('direcao');
  const [directionText, setDirectionText] = useState('');
  const [selectedChoiceKey, setSelectedChoiceKey] = useState<'A' | 'B' | 'C' | 'D' | null>(null);
  const [freeChoiceText, setFreeChoiceText] = useState('');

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

  const handleChangePacing = async (pacing: StoryPacing) => {
    try {
      await api.updateStory(story.id, { pacing });
      await onRefresh();
      onNotify('Ritmo narrativo atualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar ritmo.');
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

  const handleGenerateNextChapter = async () => {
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
        userDirection: directionText.trim() || undefined,
        directionKind,
        selectedChoiceText,
        timeSkipInstruction: showTimeSkip && timeSkipInput.trim() ? timeSkipInput.trim() : undefined,
        timeSkipConfirmed,
      });
      await onRefresh();
      setActiveChapterId(res.chapter.id);
      setDirectionText('');
      setSelectedChoiceKey(null);
      setFreeChoiceText('');
      setShowTimeSkip(false);
      setTimeSkipInput('');
      setTimeSkipValidation(null);
      onNotify(
        `Capítulo ${res.chapter.chapterNumber} escrito com ${res.model} (${res.tokensUsed} tokens).`
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED') {
        setErrorBanner({ msg: err.message, needsSetup: true });
      } else {
        setErrorBanner({
          msg: err instanceof Error ? err.message : 'Erro ao gerar próximo capítulo.',
        });
      }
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
      onNotify(
        `Nova versão (v${res.chapter.activeVersion.versionNumber}) criada e ativada. A versão anterior foi preservada.`
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED') {
        setErrorBanner({ msg: err.message, needsSetup: true });
      } else {
        setErrorBanner({ msg: err instanceof Error ? err.message : 'Erro ao reescrever capítulo.' });
      }
    } finally {
      setRewriting(false);
    }
  };

  const openManualEdit = () => {
    if (!currentChapter) return;
    setEditTitle(currentChapter.activeVersion.title);
    setEditContent(currentChapter.activeVersion.content);
    setManualEditOpen(true);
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
      onNotify(asNewVersion ? 'Nova versão manual criada e ativada.' : 'Capítulo atualizado.');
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
    onNotify('Capítulo marcado como aprovado para edição final.');
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!currentChapter) return;
    await api.activateChapterVersion(story.id, currentChapter.id, versionId);
    await onRefresh();
    onNotify('Versão restaurada como ativa e continuidade sincronizada.');
  };

  const handleDeleteChapter = async () => {
    if (!currentChapter) return;
    if (
      !window.confirm(
        `Deseja realmente excluir o Capítulo ${currentChapter.chapterNumber} ("${currentChapter.activeVersion.title}")? Os demais capítulos serão preservados.`
      )
    ) {
      return;
    }
    await api.deleteChapter(story.id, currentChapter.id);
    await onRefresh();
    setActiveChapterId('');
    onNotify('Capítulo excluído com segurança.');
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
      onNotify('Ilustração da cena gerada e salva na Galeria!');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'IMAGE_PROVIDER_NOT_CONFIGURED') {
        setErrorBanner({ msg: err.message, needsSetup: true });
      } else {
        onNotify(err instanceof Error ? err.message : 'Erro ao gerar ilustração.');
      }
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

  const chapterIllustrations = currentChapter
    ? story.illustrations.filter((i) => i.chapterId === currentChapter.id)
    : [];

  return (
    <div className="page-container reading-container">
      <StorySubNav story={story} activeTab="reading" onSelectTab={onSelectTab} />

      {/* Barra superior de controle literário */}
      <div
        className="card"
        style={{
          padding: '14px 18px',
          marginBottom: 20,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 10,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label="Selecionar capítulo"
            className="select"
            style={{ width: 'auto', minWidth: 200 }}
            value={currentChapter?.id || ''}
            onChange={(e) => setActiveChapterId(e.target.value)}
          >
            {story.chapters.length === 0 ? (
              <option value="">Nenhum capítulo escrito ainda</option>
            ) : (
              story.chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Cap. {ch.chapterNumber} — {ch.activeVersion.title} (v{ch.activeVersion.versionNumber})
                </option>
              ))
            )}
          </select>

          <select
            aria-label="Ritmo narrativo"
            className="select"
            style={{ width: 'auto' }}
            value={story.pacing}
            onChange={(e) => handleChangePacing(e.target.value as StoryPacing)}
          >
            <option value="lento_detalhado">Ritmo: Lento e detalhado</option>
            <option value="equilibrado">Ritmo: Equilibrado</option>
            <option value="dinamico">Ritmo: Dinâmico</option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {currentChapter && (
            <>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setRewriteOpen((v) => !v)}
              >
                <RefreshCw size={14} />
                Reescrever
              </button>
              <button className="btn btn-ghost btn-sm" onClick={openManualEdit}>
                <Edit3 size={14} />
                Editar
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setShowVersionsDrawer((v) => !v)}
              >
                <History size={14} />
                Versões ({currentChapter.versionCount})
              </button>
            </>
          )}
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setManualNewOpen((v) => !v)}
          >
            <Plus size={14} />
            Escrever manualmente
          </button>
        </div>
      </div>

      {errorBanner && (
        <div className="banner banner-error">
          <div>{errorBanner.msg}</div>
          {errorBanner.needsSetup && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate('/configuracoes')}
            >
              Configurar API
            </button>
          )}
        </div>
      )}

      {/* Modal/Drawer de Reescrita com IA */}
      {rewriteOpen && currentChapter && (
        <div className="card-blush" style={{ marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 8px', color: 'var(--accent-wine)', fontFamily: 'var(--font-display)' }}>
            Reescrever Capítulo {currentChapter.chapterNumber} (cria nova versão e preserva histórico)
          </h3>
          <textarea
            className="textarea"
            placeholder='Ex.: "Quero que Ana fique mais reservada nessa conversa, sem criar um conflito brusco, e dê mais espaço para a cena com a amiga."'
            value={rewriteInstruction}
            onChange={(e) => setRewriteInstruction(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button
              className="btn btn-primary btn-sm"
              disabled={rewriting || !rewriteInstruction.trim()}
              onClick={handleRewriteAI}
            >
              <RefreshCw size={14} />
              {rewriting ? 'Reescrevendo capítulo...' : 'Gerar nova versão com IA'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setRewriteOpen(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Edição manual do capítulo atual */}
      {manualEditOpen && currentChapter && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 12px', color: 'var(--accent-wine)', fontFamily: 'var(--font-display)' }}>
            Editar Capítulo {currentChapter.chapterNumber}
          </h3>
          <div className="field">
            <label>Título do capítulo</label>
            <input
              className="input"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Texto literário</label>
            <textarea
              className="textarea"
              style={{ minHeight: 260, fontFamily: 'var(--font-reading)' }}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => handleSaveManualEdit(true)}
            >
              Salvar como nova versão (v{currentChapter.versionCount + 1})
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => handleSaveManualEdit(false)}
            >
              Atualizar versão ativa
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setManualEditOpen(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Painel de Histórico de Versões */}
      {showVersionsDrawer && currentChapter && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
              Histórico de Versões — Capítulo {currentChapter.chapterNumber}
            </h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary btn-sm" onClick={handleApproveChapter}>
                <Check size={14} />
                Aprovar ativa
              </button>
              <button className="btn btn-danger btn-sm" onClick={handleDeleteChapter}>
                <Trash2 size={14} />
                Excluir capítulo
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {(currentChapter.versions || [currentChapter.activeVersion]).map((v) => (
              <div
                key={v.id}
                className="card-blush"
                style={{
                  padding: 12,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong>
                    Versão {v.versionNumber} — {v.title}
                  </strong>{' '}
                  {v.isActive && <span className="badge badge-wine">Versão ativa</span>}
                  <span className="badge" style={{ marginLeft: 6 }}>
                    {v.status} · {v.wordCount} palavras
                  </span>
                  {v.rewriteInstruction && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                      Nota: {v.rewriteInstruction}
                    </div>
                  )}
                </div>
                {!v.isActive && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRestoreVersion(v.id)}
                  >
                    <RotateCcw size={14} />
                    Restaurar esta versão
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Criar capítulo manual */}
      {manualNewOpen && (
        <form className="card" style={{ marginBottom: 20 }} onSubmit={handleCreateManualChapter}>
          <h3 style={{ margin: '0 0 12px', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
            Adicionar Capítulo Manualmente
          </h3>
          <div className="field">
            <label>Título</label>
            <input
              className="input"
              placeholder="Ex.: O Café na Rua das Flores"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>Conteúdo do capítulo</label>
            <textarea
              className="textarea"
              style={{ minHeight: 200, fontFamily: 'var(--font-reading)' }}
              placeholder="Escreva ou cole o texto do capítulo..."
              value={manualContent}
              onChange={(e) => setManualContent(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primary btn-sm">
              Salvar Capítulo
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setManualNewOpen(false)}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* Área Literária do Capítulo */}
      {currentChapter ? (
        <article className="reading-paper">
          <div className="chapter-eyebrow">Capítulo {currentChapter.chapterNumber}</div>
          <h2 className="chapter-heading">{currentChapter.activeVersion.title}</h2>
          <div className="chapter-meta-bar">
            <span>{currentChapter.activeVersion.wordCount} palavras</span>
            <span>·</span>
            <span>Versão {currentChapter.activeVersion.versionNumber}</span>
            <span>·</span>
            <span>Status: {currentChapter.activeVersion.status}</span>
            {currentChapter.activeVersion.timelineLabel && (
              <>
                <span>·</span>
                <span>{currentChapter.activeVersion.timelineLabel}</span>
              </>
            )}
          </div>

          {chapterIllustrations.length > 0 && (
            <div style={{ marginBottom: 28, textAlign: 'center' }}>
              {chapterIllustrations.map((ill) => (
                <figure key={ill.id} style={{ margin: '0 0 18px' }}>
                  <img
                    src={ill.imageUrl}
                    alt={ill.title}
                    style={{
                      maxWidth: '100%',
                      maxHeight: 420,
                      borderRadius: 14,
                      border: '1px solid var(--border-soft)',
                    }}
                  />
                  <figcaption style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 6 }}>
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
        <div className="empty-state" style={{ marginBottom: 24 }}>
          <Sparkles size={32} style={{ color: 'var(--accent-antique)' }} />
          <h3>O primeiro capítulo aguarda sua direção</h3>
          <p>
            Clique em &ldquo;Escrever Capítulo 1 com IA&rdquo; abaixo para que a escritora literária
            comece a narrativa respeitando seu Perfil Literário, os Limites de Conteúdo e o Caderno
            desta história.
          </p>
        </div>
      )}

      {/* Sugestão opcional de Ilustração */}
      {currentChapter?.activeVersion.illustrationSuggestion &&
        currentChapter.activeVersion.illustrationSuggestion.status === 'pending' && (
          <div className="card-blush" style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <span className="badge badge-accent" style={{ marginBottom: 6 }}>
                  <ImageIcon size={12} /> Sugestão opcional de ilustração 2D
                </span>
                <h3 style={{ margin: '4px 0', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
                  {currentChapter.activeVersion.illustrationSuggestion.title}
                </h3>
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  {currentChapter.activeVersion.illustrationSuggestion.sceneSummary}
                </p>
              </div>
              <button
                className="btn btn-ghost btn-sm"
                title="Dispensar"
                onClick={handleDismissIllustrationSuggestion}
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button
                className="btn btn-primary btn-sm"
                disabled={generatingIllust}
                onClick={handleAcceptIllustrationSuggestion}
              >
                <ImageIcon size={14} />
                {generatingIllust ? 'Pintando ilustração...' : 'Aceitar e gerar ilustração'}
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={handleDismissIllustrationSuggestion}
              >
                Recusar e continuar leitura
              </button>
            </div>
          </div>
        )}

      {/* Escolhas Interativas do Capítulo */}
      {currentChapter?.activeVersion.choicePrompt && (
        <section className="choice-card">
          <div className="page-kicker">Decisão Narrativa</div>
          <h3 style={{ margin: '4px 0 14px', fontFamily: 'var(--font-display)', fontSize: '1.45rem', color: 'var(--accent-wine)' }}>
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
            <span>Quero escolher outra reação ou escrever livremente</span>
          </button>

          {selectedChoiceKey === 'D' && (
            <textarea
              className="textarea"
              style={{ marginTop: 8 }}
              placeholder="Descreva livremente como você gostaria que a cena reagisse..."
              value={freeChoiceText}
              onChange={(e) => setFreeChoiceText(e.target.value)}
            />
          )}
        </section>
      )}

      {/* Direção Criativa da Usuária para o Próximo Capítulo */}
      <section className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.4rem', color: 'var(--accent-wine)' }}>
            Direção Criativa — Próximo Capítulo ({story.chapters.length + 1})
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowTimeSkip((v) => !v)}
          >
            <Clock size={14} />
            {showTimeSkip ? 'Cancelar salto temporal' : 'Solicitar salto temporal'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {(
            [
              ['direcao', 'Direção narrativa'],
              ['acontecimento', 'Acontecimento específico'],
              ['correcao', 'Ajuste / Correção'],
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

        <textarea
          className="textarea"
          placeholder={
            directionKind === 'direcao'
              ? 'Opcional: dê uma direção suave sobre o rumo da história (ex.: "Quero que Ana fique um pouco afastada da profecia, sem perder quem ela é") ou deixe em branco para a IA conduzir naturalmente.'
              : directionKind === 'acontecimento'
                ? 'Descreva um acontecimento específico que deseja ver desenvolvido gradualmente no próximo capítulo...'
                : 'Indique algo que precisa ser ajustado na continuidade sem reiniciar a história...'
          }
          value={directionText}
          onChange={(e) => setDirectionText(e.target.value)}
        />

        {showTimeSkip && (
          <div className="card-blush" style={{ marginTop: 12 }}>
            <strong style={{ color: 'var(--accent-wine)', fontSize: '0.88rem' }}>
              Controle de Cronologia — Validar Salto Temporal
            </strong>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '4px 0 10px' }}>
              Data atual na história: <strong>{story.currentStoryDate}</strong>. A plataforma
              verifica automaticamente projetos, obras e prazos em andamento antes de saltar no tempo.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                placeholder='Ex.: "Avançar 3 meses, obra chegando à fase final"'
                value={timeSkipInput}
                onChange={(e) => {
                  setTimeSkipInput(e.target.value);
                  setTimeSkipValidation(null);
                }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleValidateSkip}
              >
                Verificar cronologia
              </button>
            </div>

            {timeSkipValidation && (
              <div style={{ marginTop: 10, fontSize: '0.84rem' }}>
                {timeSkipValidation.warnings.map((w, i) => (
                  <div key={i} style={{ color: 'var(--accent-wine)', marginBottom: 4 }}>
                    • {w}
                  </div>
                ))}
                {timeSkipValidation.affectedProjects.map((p) => (
                  <div key={p.projectId} style={{ color: 'var(--text-secondary)', marginBottom: 4 }}>
                    <strong>{p.projectTitle}:</strong> {p.assessment}
                  </div>
                ))}
                {timeSkipValidation.requiresConfirmation && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <input
                      type="checkbox"
                      checked={timeSkipConfirmed}
                      onChange={(e) => setTimeSkipConfirmed(e.target.checked)}
                    />
                    Confirmo este avanço respeitando as etapas pendentes acima.
                  </label>
                )}
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
          <button
            id="generate-next-chapter-btn"
            className="btn btn-primary"
            disabled={
              generating ||
              (showTimeSkip && Boolean(timeSkipValidation?.requiresConfirmation) && !timeSkipConfirmed)
            }
            onClick={handleGenerateNextChapter}
          >
            <Feather size={16} />
            {generating
              ? `Escrevendo Capítulo ${story.chapters.length + 1}...`
              : `Escrever Capítulo ${story.chapters.length + 1} com IA`}
          </button>
        </div>
      </section>
    </div>
  );
};
