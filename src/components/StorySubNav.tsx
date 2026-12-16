import React from 'react';
import { BookOpen, BookMarked, Users, Image as ImageIcon, FileOutput } from 'lucide-react';
import type { Story } from '@shared/types';

export type StoryTab = 'reading' | 'notebook' | 'characters' | 'gallery' | 'finalize';

interface Props {
  story: Story;
  activeTab: StoryTab;
  onSelectTab: (tab: StoryTab) => void;
}

export const StorySubNav: React.FC<Props> = ({ story, activeTab, onSelectTab }) => {
  const tabs: Array<{ id: StoryTab; label: string; icon: React.ReactNode }> = [
    { id: 'reading', label: 'Leitura', icon: <BookOpen size={15} /> },
    { id: 'notebook', label: 'Caderno', icon: <BookMarked size={15} /> },
    { id: 'characters', label: 'Personagens', icon: <Users size={15} /> },
    { id: 'gallery', label: 'Galeria', icon: <ImageIcon size={15} /> },
    { id: 'finalize', label: 'Exportar Livro', icon: <FileOutput size={15} /> },
  ];

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ marginBottom: 10 }}>
        <div className="page-kicker">
          {story.universeName || 'Universo Original'}
          {story.isFictionDisclaimer ? ' · Ficção' : ''}
        </div>
        <h1 className="page-title" style={{ fontSize: 'clamp(1.55rem, 3.8vw, 2.05rem)' }}>
          {story.title}
        </h1>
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
