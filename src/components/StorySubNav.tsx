import React from 'react';
import { BookOpen, BookMarked, Users, Image as ImageIcon, FileOutput } from 'lucide-react';
import type { Story } from '@shared/types';

export type StoryTab = 'reading' | 'notebook' | 'characters' | 'gallery' | 'finalize';

interface Props {
  story: Story;
  activeTab: StoryTab;
  onSelectTab: (tab: StoryTab) => void;
}

const MODALITY_LABELS: Record<Story['modality'], string> = {
  existing_universe: 'Universo Existente',
  real_person: 'Ficção com Pessoa Real',
  original: 'História Original',
};

export const StorySubNav: React.FC<Props> = ({ story, activeTab, onSelectTab }) => {
  const tabs: Array<{ id: StoryTab; label: string; icon: React.ReactNode }> = [
    { id: 'reading', label: 'Leitura', icon: <BookOpen size={15} /> },
    { id: 'notebook', label: 'Caderno da História', icon: <BookMarked size={15} /> },
    { id: 'characters', label: 'Personagens', icon: <Users size={15} /> },
    { id: 'gallery', label: 'Galeria', icon: <ImageIcon size={15} /> },
    { id: 'finalize', label: 'Finalizar Livro', icon: <FileOutput size={15} /> },
  ];

  return (
    <div style={{ marginBottom: 22 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div>
          <div className="page-kicker">
            {MODALITY_LABELS[story.modality]} · {story.universeName || 'Universo Original'}
          </div>
          <h1 className="page-title" style={{ fontSize: 'clamp(1.55rem, 2.8vw, 2.1rem)' }}>
            {story.title}
          </h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {story.isFictionDisclaimer && (
            <span className="badge badge-lock">Obra de Ficção</span>
          )}
          <span className="badge">{story.currentStoryDate || 'Dia 1'}</span>
          <span className="badge badge-accent">
            {story.chapterCount} {story.chapterCount === 1 ? 'capítulo' : 'capítulos'}
          </span>
        </div>
      </div>

      <div className="story-tabs-strip" role="tablist" aria-label="Áreas da história">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => onSelectTab(tab.id)}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
};
