import React, { useEffect, useState } from 'react';
import { Check, Feather, Plus } from 'lucide-react';
import type { LiteraryProfile, PointOfView, StoryPacing } from '@shared/types';
import { api } from '../services/api';
import { saveDeviceVaultSnapshot } from '../services/deviceVault';

interface Props {
  onNotify: (msg: string) => void;
}

export const LiteraryProfilePage: React.FC<Props> = ({ onNotify }) => {
  const [profile, setProfile] = useState<LiteraryProfile | null>(null);
  const [newRomance, setNewRomance] = useState('');
  const [newWriting, setNewWriting] = useState('');
  const [newAvoid, setNewAvoid] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getLiteraryProfile().then(setProfile).catch(() => {});
  }, []);

  if (!profile) {
    return (
      <div className="page-container">
        <p>Carregando seu perfil literário...</p>
      </div>
    );
  }

  const addItem = (
    key: 'romancePreferences' | 'writingPreferences' | 'avoidPatterns',
    value: string,
    clear: () => void
  ) => {
    const clean = value.trim();
    if (!clean) return;
    if (profile[key].includes(clean)) {
      clear();
      return;
    }
    setProfile({ ...profile, [key]: [...profile[key], clean] });
    clear();
  };

  const removeItem = (
    key: 'romancePreferences' | 'writingPreferences' | 'avoidPatterns',
    item: string
  ) => {
    setProfile({ ...profile, [key]: profile[key].filter((x) => x !== item) });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await api.updateLiteraryProfile({
        romancePreferences: profile.romancePreferences,
        writingPreferences: profile.writingPreferences,
        avoidPatterns: profile.avoidPatterns,
        defaultPacing: profile.defaultPacing,
        defaultPov: profile.defaultPov,
        editorialNotes: profile.editorialNotes,
      });
      setProfile(updated);
      void saveDeviceVaultSnapshot();
      onNotify('Meu Perfil Literário salvo! Será aplicado a todas as suas histórias sem misturar enredos.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar perfil literário.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <div className="page-kicker">Preferências Gerais da Autora</div>
          <h1 className="page-title">Meu Perfil Literário</h1>
          <p className="page-subtitle">
            Estas preferências orientam a escrita de todas as suas fanfics e romances originais
            automaticamente, sem jamais misturar acontecimentos entre histórias diferentes.
          </p>
        </div>
        <button className="btn btn-primary" disabled={saving} onClick={handleSave}>
          <Check size={16} />
          {saving ? 'Salvando...' : 'Salvar Perfil Literário'}
        </button>
      </header>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <section className="card">
          <h2 className="section-heading">
            <Feather size={18} /> Preferências de Romance &amp; Dinâmica Emocional
          </h2>
          <div className="tag-list" style={{ marginBottom: 14 }}>
            {profile.romancePreferences.map((item) => (
              <span key={item} className="tag-chip">
                {item}
                <button
                  type="button"
                  aria-label={`Remover ${item}`}
                  onClick={() => removeItem('romancePreferences', item)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Adicionar preferência de romance..."
              value={newRomance}
              onChange={(e) => setNewRomance(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addItem('romancePreferences', newRomance, () => setNewRomance(''));
                }
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => addItem('romancePreferences', newRomance, () => setNewRomance(''))}
            >
              <Plus size={15} /> Adicionar
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="section-heading">Preferências de Escrita Literária</h2>
          <div className="tag-list" style={{ marginBottom: 14 }}>
            {profile.writingPreferences.map((item) => (
              <span key={item} className="tag-chip">
                {item}
                <button
                  type="button"
                  onClick={() => removeItem('writingPreferences', item)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Adicionar preferência de escrita..."
              value={newWriting}
              onChange={(e) => setNewWriting(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addItem('writingPreferences', newWriting, () => setNewWriting(''));
                }
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => addItem('writingPreferences', newWriting, () => setNewWriting(''))}
            >
              <Plus size={15} /> Adicionar
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="section-heading">O Que Evitar Rigorosamente</h2>
          <div className="tag-list" style={{ marginBottom: 14 }}>
            {profile.avoidPatterns.map((item) => (
              <span key={item} className="tag-chip">
                {item}
                <button type="button" onClick={() => removeItem('avoidPatterns', item)}>
                  ×
                </button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Adicionar padrão a evitar..."
              value={newAvoid}
              onChange={(e) => setNewAvoid(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addItem('avoidPatterns', newAvoid, () => setNewAvoid(''));
                }
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => addItem('avoidPatterns', newAvoid, () => setNewAvoid(''))}
            >
              <Plus size={15} /> Adicionar
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="section-heading">Padrões Editoriais &amp; Ritmo</h2>
          <div className="grid-2">
            <div className="field">
              <label>Ritmo padrão para novas histórias</label>
              <select
                className="select"
                value={profile.defaultPacing}
                onChange={(e) =>
                  setProfile({ ...profile, defaultPacing: e.target.value as StoryPacing })
                }
              >
                <option value="lento_detalhado">Lento e detalhado (recomendado)</option>
                <option value="equilibrado">Equilibrado</option>
                <option value="dinamico">Dinâmico</option>
              </select>
            </div>
            <div className="field">
              <label>POV padrão do protagonista (ele) — ela em 1ª pessoa (sem alternância fixa)</label>
              <select
                className="select"
                value={profile.defaultPov}
                onChange={(e) =>
                  setProfile({ ...profile, defaultPov: e.target.value as PointOfView })
                }
              >
                <option value="terceira_pessoa_limitada">3ª pessoa limitada (Ela 1ª · Ele 3ª)</option>
                <option value="primeira_pessoa">1ª pessoa (Ela 1ª · Ele 1ª)</option>
                <option value="terceira_pessoa_onisciente">3ª pessoa</option>
                <option value="alternado">Flexível (Ela 1ª · Ele 3ª)</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label>Notas editoriais adicionais para a IA</label>
            <textarea
              className="textarea"
              value={profile.editorialNotes}
              onChange={(e) => setProfile({ ...profile, editorialNotes: e.target.value })}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
