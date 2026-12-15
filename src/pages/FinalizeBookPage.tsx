import React, { useState } from 'react';
import { ArrowDown, ArrowUp, BookCheck, Download, FileText } from 'lucide-react';
import type { StoryDetail } from '@shared/types';
import { StorySubNav, type StoryTab } from '../components/StorySubNav';
import { api } from '../services/api';

interface Props {
  story: StoryDetail;
  defaultAuthorName: string;
  onRefresh: () => Promise<void>;
  onSelectTab: (tab: StoryTab) => void;
  onNotify: (msg: string) => void;
}

export const FinalizeBookPage: React.FC<Props> = ({
  story,
  defaultAuthorName,
  onRefresh,
  onSelectTab,
  onNotify,
}) => {
  const [title, setTitle] = useState(story.title);
  const [subtitle, setSubtitle] = useState(story.subtitle || '');
  const [authorName, setAuthorName] = useState(story.authorName || defaultAuthorName);
  const [dedication, setDedication] = useState(story.dedication || '');
  const [selectedCover, setSelectedCover] = useState(story.coverUrl || '');
  const [orderedChapterIds, setOrderedChapterIds] = useState<string[]>(
    story.chapters.map((c) => c.id)
  );
  const [exporting, setExporting] = useState<'pdf' | 'epub' | null>(null);

  const toggleChapter = (id: string) => {
    setOrderedChapterIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const moveChapter = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= orderedChapterIds.length) return;
    const copy = [...orderedChapterIds];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    setOrderedChapterIds(copy);
  };

  const handleExport = async (format: 'pdf' | 'epub') => {
    if (orderedChapterIds.length === 0) {
      onNotify('Selecione ao menos um capítulo para exportar o livro.');
      return;
    }
    setExporting(format);
    try {
      await api.updateStory(story.id, {
        title,
        subtitle,
        authorName,
        dedication,
        coverUrl: selectedCover || undefined,
      });
      await api.downloadBook(story.id, {
        title,
        subtitle,
        authorName,
        dedication,
        coverUrl: selectedCover || undefined,
        chapterIds: orderedChapterIds,
        format,
      });
      await onRefresh();
      onNotify(`Livro exportado com sucesso em ${format.toUpperCase()} (apenas versões ativas)!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Erro ao exportar ${format.toUpperCase()}.`);
    } finally {
      setExporting(null);
    }
  };

  const orderedChapters = orderedChapterIds
    .map((id) => story.chapters.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const totalWords = orderedChapters.reduce((sum, c) => sum + c.activeVersion.wordCount, 0);

  return (
    <div className="page-container">
      <StorySubNav story={story} activeTab="finalize" onSelectTab={onSelectTab} />

      <div className="banner">
        <div>
          <strong style={{ color: 'var(--accent-wine)' }}>
            Edição Editorial Limpa (PDF &amp; EPUB para Kindle / Leitores Digitais)
          </strong>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            A exportação inclui exclusivamente a <strong>versão ativa</strong> de cada capítulo na
            ordem escolhida — sem perguntas da IA, escolhas descartadas, prompts, comentários de
            bastidores ou versões antigas.
          </div>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* Metadados do Livro */}
        <section className="card">
          <h2 className="section-heading">
            <BookCheck size={18} /> Ficha Editorial do Livro
          </h2>
          <div className="field">
            <label>Título na capa e folha de rosto</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field">
            <label>Subtítulo (opcional)</label>
            <input
              className="input"
              placeholder="Ex.: Um romance em três estações"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Nome de autora</label>
            <input
              className="input"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Dedicatória (opcional)</label>
            <textarea
              className="textarea"
              placeholder="Para quem acredita nas histórias construídas devagar..."
              value={dedication}
              onChange={(e) => setDedication(e.target.value)}
            />
          </div>

          {story.illustrations.length > 0 && (
            <div className="field">
              <label>Capa selecionada da Galeria</label>
              <select
                className="select"
                value={selectedCover}
                onChange={(e) => setSelectedCover(e.target.value)}
              >
                <option value="">Capa tipográfica editorial (sem imagem)</option>
                {story.illustrations.map((ill) => (
                  <option key={ill.id} value={ill.imageUrl}>
                    {ill.title} ({ill.type})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
              marginTop: 18,
              paddingTop: 16,
              borderTop: '1px solid var(--border-soft)',
            }}
          >
            <button
              id="export-pdf-btn"
              className="btn btn-primary"
              disabled={exporting !== null || orderedChapters.length === 0}
              onClick={() => handleExport('pdf')}
            >
              <Download size={16} />
              {exporting === 'pdf' ? 'Gerando PDF...' : 'Exportar Livro em PDF'}
            </button>
            <button
              id="export-epub-btn"
              className="btn btn-wine"
              disabled={exporting !== null || orderedChapters.length === 0}
              onClick={() => handleExport('epub')}
            >
              <FileText size={16} />
              {exporting === 'epub' ? 'Gerando EPUB...' : 'Exportar Livro em EPUB'}
            </button>
          </div>
        </section>

        {/* Ordem e Seleção dos Capítulos */}
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 className="section-heading" style={{ margin: 0 }}>
              Ordem dos Capítulos ({orderedChapters.length}/{story.chapters.length})
            </h2>
            <span className="badge">{totalWords.toLocaleString('pt-BR')} palavras</span>
          </div>

          {story.chapters.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              Escreva pelo menos um capítulo na aba Leitura para finalizar o livro.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {orderedChapters.map((ch, idx) => (
                <div
                  key={ch.id}
                  className="card-blush"
                  style={{
                    padding: '10px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked
                      onChange={() => toggleChapter(ch.id)}
                    />
                    <div>
                      <strong style={{ color: 'var(--accent-wine)', fontSize: '0.9rem' }}>
                        Cap. {idx + 1} — {ch.activeVersion.title}
                      </strong>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        Versão ativa v{ch.activeVersion.versionNumber} · {ch.activeVersion.wordCount}{' '}
                        palavras · {ch.activeVersion.status}
                      </div>
                    </div>
                  </label>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={idx === 0}
                      onClick={() => moveChapter(idx, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={idx === orderedChapters.length - 1}
                      onClick={() => moveChapter(idx, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                  </div>
                </div>
              ))}

              {story.chapters
                .filter((c) => !orderedChapterIds.includes(c.id))
                .map((ch) => (
                  <div
                    key={ch.id}
                    className="card"
                    style={{ padding: '10px 14px', opacity: 0.65 }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={false}
                        onChange={() => toggleChapter(ch.id)}
                      />
                      <span>
                        (Excluído) Cap. {ch.chapterNumber} — {ch.activeVersion.title}
                      </span>
                    </label>
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
