import React from 'react';
import {
  BookOpen,
  Feather,
  Library,
  Sparkles,
  Settings,
  AlertCircle,
  Heart,
  Clock,
} from 'lucide-react';
import type { AIProviderStatus, Story, User } from '@shared/types';

interface Props {
  user: User;
  stories: Story[];
  providerStatus: AIProviderStatus | null;
  onOpenStory: (storyId: string) => void;
  onNavigate: (path: string) => void;
  onToggleFavorite: (story: Story) => void;
}

const STATUS_LABEL: Record<Story['status'], string> = {
  em_desenvolvimento: 'Em desenvolvimento',
  em_pausa: 'Em pausa',
  concluida: 'Concluída',
  arquivada: 'Arquivada',
};

export const HomePage: React.FC<Props> = ({
  user,
  stories,
  providerStatus,
  onOpenStory,
  onNavigate,
  onToggleFavorite,
}) => {
  const recentStories = stories.filter((s) => s.status !== 'arquivada');
  const heroStory = recentStories[0];
  const anyAIReady = providerStatus
    ? Object.values(providerStatus.configuredProviders).some((p) => p.configured)
    : false;

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <div className="page-kicker">Biblioteca particular</div>
          <h1 className="page-title">Olá, {user.displayName}</h1>
          <div className="editorial-divider" />
          <p className="page-subtitle">
            Seu refúgio literário para criar, desenvolver e ler romances e fanfics com memória
            independente e acabamento editorial.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            id="home-create-story-btn"
            className="btn btn-primary"
            onClick={() => onNavigate('/criar')}
          >
            <Feather size={16} />
            Nova História
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => onNavigate('/biblioteca')}
          >
            <Library size={16} />
            Minha Biblioteca
          </button>
        </div>
      </header>

      {providerStatus && !anyAIReady && (
        <div className="banner banner-warning">
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <AlertCircle size={20} style={{ color: 'var(--accent-soft-red)', flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong style={{ color: 'var(--accent-wine)', display: 'block', marginBottom: 3 }}>
                Conecte seu provedor de IA para ativar a escrita literária real
              </strong>
              <span style={{ color: 'var(--text-secondary)' }}>
                O Fiction Studio nunca usa textos simulados. Você já pode organizar sua biblioteca,
                cadernos, personagens e exportar livros; para gerar capítulos com IA, adicione uma
                chave do Gemini, OpenAI, Anthropic ou provedor compatível nas Configurações.
              </span>
            </div>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => onNavigate('/configuracoes')}
          >
            <Settings size={14} />
            Configurar IA
          </button>
        </div>
      )}

      {heroStory ? (
        <section className="hero-continue" aria-label="Continuar leitura">
          <div
            className="hero-book-thumb"
            onClick={() => onOpenStory(heroStory.id)}
            style={{ cursor: 'pointer' }}
          >
            {heroStory.coverUrl ? (
              <img src={heroStory.coverUrl} alt={`Capa de ${heroStory.title}`} />
            ) : (
              <div className="book-cover-typographic" style={{ width: '100%' }}>
                <h3>{heroStory.title}</h3>
                <span>{heroStory.universeName || heroStory.genre}</span>
              </div>
            )}
          </div>

          <div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <span className="badge badge-accent">Continuar de onde parou</span>
              <span className="badge">{STATUS_LABEL[heroStory.status]}</span>
              <span className="badge">{heroStory.genre}</span>
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 'clamp(1.6rem, 3vw, 2.2rem)',
                color: 'var(--accent-wine)',
                margin: '0 0 8px',
              }}
            >
              {heroStory.title}
            </h2>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 14px', maxWidth: '60ch' }}>
              {heroStory.premise || 'Pronta para continuar o desenvolvimento literário.'}
            </p>
            <div
              style={{
                display: 'flex',
                gap: 16,
                flexWrap: 'wrap',
                fontSize: '0.84rem',
                color: 'var(--text-muted)',
                marginBottom: 18,
              }}
            >
              <span>
                <BookOpen size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
                {heroStory.chapterCount} {heroStory.chapterCount === 1 ? 'capítulo' : 'capítulos'}
              </span>
              <span>
                <Clock size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
                Cronologia: {heroStory.currentStoryDate}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                className="btn btn-primary"
                onClick={() => onOpenStory(heroStory.id)}
              >
                <BookOpen size={16} />
                Abrir Leitura
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => onNavigate(`/historia/${heroStory.id}/caderno`)}
              >
                Caderno da História
              </button>
              <button
                className="btn btn-ghost"
                onClick={() => onNavigate(`/historia/${heroStory.id}/finalizar`)}
              >
                Finalizar Livro
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="empty-state" style={{ marginBottom: 28 }}>
          <img
            src="/icons/icon-192.png"
            alt="Fiction Studio"
            className="empty-state-emblem"
          />
          <h3>Sua estante particular aguarda a primeira história</h3>
          <p>
            Comece com uma ideia simples — uma fanfic em um universo que você ama, uma ficção com
            uma personalidade pública ou um romance totalmente original.
          </p>
          <button
            className="btn btn-primary"
            onClick={() => onNavigate('/criar')}
          >
            <Feather size={16} />
            Criar minha primeira história
          </button>
        </section>
      )}

      {recentStories.length > 0 && (
        <section>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 16,
            }}
          >
            <h2 className="section-heading" style={{ margin: 0 }}>
              Histórias Recentes
            </h2>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('/biblioteca')}>
              Ver toda a biblioteca ({stories.length})
            </button>
          </div>

          <div className="books-grid">
            {recentStories.slice(0, 6).map((story) => (
              <article key={story.id} className="book-card">
                <div className="book-cover-frame" onClick={() => onOpenStory(story.id)}>
                  <button
                    className={`book-fav-btn ${story.isFavorite ? 'favorited' : ''}`}
                    aria-label={story.isFavorite ? 'Remover dos favoritos' : 'Favoritar história'}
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
                        <small>{story.universeName || story.genre}</small>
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
                  <h3 className="book-card-title">{story.title}</h3>
                  <div className="book-meta-row">
                    <span>{story.genre}</span>
                    <span>·</span>
                    <span>
                      {story.chapterCount} {story.chapterCount === 1 ? 'cap.' : 'caps.'}
                    </span>
                    <span>·</span>
                    <span>{STATUS_LABEL[story.status]}</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.max(story.progressPercent, story.chapterCount > 0 ? 15 : 4)}%`,
                      }}
                    />
                  </div>
                  <div style={{ marginTop: 'auto', paddingTop: 8 }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ width: '100%' }}
                      onClick={() => onOpenStory(story.id)}
                    >
                      Continuar leitura
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
