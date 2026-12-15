import React, { useMemo, useState } from 'react';
import { Feather, Heart, Search, Trash2, BookOpen } from 'lucide-react';
import type { Story, StoryModality, StoryStatus } from '@shared/types';

interface Props {
  stories: Story[];
  onOpenStory: (storyId: string) => void;
  onNavigate: (path: string) => void;
  onToggleFavorite: (story: Story) => void;
  onUpdateStatus: (story: Story, status: StoryStatus) => void;
  onDeleteStory: (story: Story) => void;
}

const STATUS_LABELS: Record<StoryStatus, string> = {
  em_desenvolvimento: 'Em desenvolvimento',
  em_pausa: 'Em pausa',
  concluida: 'Concluída',
  arquivada: 'Arquivada',
};

const MODALITY_LABELS: Record<StoryModality, string> = {
  existing_universe: 'Universo existente',
  real_person: 'Pessoa real (ficção)',
  original: 'História original',
};

export const LibraryPage: React.FC<Props> = ({
  stories,
  onOpenStory,
  onNavigate,
  onToggleFavorite,
  onUpdateStatus,
  onDeleteStory,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [modalityFilter, setModalityFilter] = useState<string>('todas');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'title' | 'chapters'>('recent');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stories
      .filter((s) => {
        if (onlyFavorites && !s.isFavorite) return false;
        if (statusFilter !== 'todos' && s.status !== statusFilter) return false;
        if (modalityFilter !== 'todas' && s.modality !== modalityFilter) return false;
        if (!q) return true;
        return (
          s.title.toLowerCase().includes(q) ||
          s.universeName.toLowerCase().includes(q) ||
          s.genre.toLowerCase().includes(q) ||
          s.premise.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title, 'pt-BR');
        if (sortBy === 'chapters') return b.chapterCount - a.chapterCount;
        return (b.lastReadAt || b.updatedAt).localeCompare(a.lastReadAt || a.updatedAt);
      });
  }, [stories, search, statusFilter, modalityFilter, onlyFavorites, sortBy]);

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <div className="page-kicker">Acervo Pessoal</div>
          <h1 className="page-title">Minha Biblioteca</h1>
          <p className="page-subtitle">
            Cada história possui seu próprio identificador, caderno de memória, cronologia e
            identidade visual totalmente isolados.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => onNavigate('/criar')}>
          <Feather size={16} />
          Criar Nova História
        </button>
      </header>

      <div className="card" style={{ marginBottom: 24 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <div style={{ position: 'relative', flex: '2 1 240px' }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              id="library-search-input"
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder="Pesquisar por título, universo, gênero..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            style={{ flex: '1 1 175px' }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por status"
          >
            <option value="todos">Todos os status</option>
            <option value="em_desenvolvimento">Em desenvolvimento</option>
            <option value="em_pausa">Em pausa</option>
            <option value="concluida">Concluída</option>
            <option value="arquivada">Arquivada</option>
          </select>

          <select
            className="select"
            style={{ flex: '1 1 180px' }}
            value={modalityFilter}
            onChange={(e) => setModalityFilter(e.target.value)}
            aria-label="Filtrar por modalidade"
          >
            <option value="todas">Todas modalidades</option>
            <option value="existing_universe">Universo existente</option>
            <option value="real_person">Pessoa real</option>
            <option value="original">História original</option>
          </select>

          <select
            className="select"
            style={{ flex: '1 1 165px' }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'title' | 'chapters')}
            aria-label="Ordenar histórias"
          >
            <option value="recent">Última leitura</option>
            <option value="title">Ordem alfabética</option>
            <option value="chapters">Mais capítulos</option>
          </select>

          <button
            className={`btn btn-sm ${onlyFavorites ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setOnlyFavorites((v) => !v)}
          >
            <Heart size={14} fill={onlyFavorites ? 'currentColor' : 'none'} />
            Favoritas
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <h3>Nenhuma história encontrada</h3>
          <p>
            {stories.length === 0
              ? 'Sua biblioteca ainda não possui histórias. Comece criando sua primeira narrativa.'
              : 'Ajuste os filtros ou a busca para visualizar suas histórias salvas.'}
          </p>
          {stories.length === 0 && (
            <button className="btn btn-primary" onClick={() => onNavigate('/criar')}>
              <Feather size={16} />
              Criar História
            </button>
          )}
        </div>
      ) : (
        <div className="books-grid">
          {filtered.map((story) => (
            <article key={story.id} className="book-card">
              <div className="book-cover-frame" onClick={() => onOpenStory(story.id)}>
                <button
                  className={`book-fav-btn ${story.isFavorite ? 'favorited' : ''}`}
                  aria-label="Favoritar"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(story);
                  }}
                >
                  <Heart size={16} fill={story.isFavorite ? 'currentColor' : 'none'} />
                </button>
                {story.coverUrl ? (
                  <>
                    <img src={story.coverUrl} alt={`Capa de ${story.title}`} />
                    <div className="book-cover-overlay">
                      <small>{story.universeName}</small>
                    </div>
                  </>
                ) : (
                  <div className="book-cover-typographic">
                    <h3>{story.title}</h3>
                    <span>{story.universeName || story.genre}</span>
                  </div>
                )}
              </div>

              <div className="book-card-body">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                  <span className="badge">{MODALITY_LABELS[story.modality]}</span>
                  <span className="badge badge-accent">{story.genre}</span>
                </div>

                <h3 className="book-card-title">{story.title}</h3>

                <div className="book-meta-row">
                  <span>{story.universeName || 'Universo Original'}</span>
                  <span>·</span>
                  <span>
                    {story.chapterCount} {story.chapterCount === 1 ? 'capítulo' : 'capítulos'}
                  </span>
                </div>

                {story.lastReadAt && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Última leitura: {new Date(story.lastReadAt).toLocaleDateString('pt-BR')}
                  </div>
                )}

                <div className="progress-track" title={`Progresso: ${story.progressPercent}%`}>
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.max(story.progressPercent, story.chapterCount > 0 ? 12 : 4)}%`,
                    }}
                  />
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                  <select
                    className="select"
                    style={{ padding: '6px 8px', fontSize: '0.78rem' }}
                    value={story.status}
                    onChange={(e) => onUpdateStatus(story, e.target.value as StoryStatus)}
                    aria-label={`Status de ${story.title}`}
                  >
                    {Object.entries(STATUS_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn btn-danger btn-sm"
                    title="Excluir história"
                    onClick={() => onDeleteStory(story)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <button
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%', marginTop: 6 }}
                  onClick={() => onOpenStory(story.id)}
                >
                  <BookOpen size={14} />
                  Continuar de onde parou
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
