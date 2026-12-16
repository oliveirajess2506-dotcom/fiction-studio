import React, { useEffect, useState } from 'react';
import { Check, Lock, Plus, ShieldCheck } from 'lucide-react';
import type { ContentLimits } from '@shared/types';
import { api } from '../services/api';
import { saveDeviceVaultSnapshot } from '../services/deviceVault';

interface Props {
  onNotify: (msg: string) => void;
}

export const ContentLimitsPage: React.FC<Props> = ({ onNotify }) => {
  const [limits, setLimits] = useState<ContentLimits | null>(null);
  const [newDramatic, setNewDramatic] = useState('');
  const [newForbidden, setNewForbidden] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getContentLimits().then(setLimits).catch(() => {});
  }, []);

  if (!limits) {
    return (
      <div className="page-container">
        <p>Carregando limites de conteúdo...</p>
      </div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await api.updateContentLimits({
        allowContextualPhysicalViolence: limits.allowContextualPhysicalViolence,
        physicalViolenceNotes: limits.physicalViolenceNotes,
        allowedDramaticThemes: limits.allowedDramaticThemes,
        dramaticThemesNotes: limits.dramaticThemesNotes,
        customForbiddenThemes: limits.customForbiddenThemes,
      });
      setLimits(updated);
      void saveDeviceVaultSnapshot();
      onNotify('Limites de conteúdo salvos e aplicados a todas as gerações.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar limites.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <div className="page-kicker">Segurança Narrativa Permanente</div>
          <h1 className="page-title">Limites de Conteúdo</h1>
          <p className="page-subtitle">
            Estas diretrizes são injetadas no motor de escrita e auditadas automaticamente em todas
            as gerações e reescritas, em qualquer história.
          </p>
        </div>
        <button className="btn btn-primary" disabled={saving} onClick={handleSave}>
          <Check size={16} />
          {saving ? 'Salvando...' : 'Salvar Limites'}
        </button>
      </header>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Limite Absoluto — Bloqueado Permanentemente */}
        <section
          className="card"
          style={{ borderColor: 'var(--accent-wine)', background: 'var(--bg-blush-soft)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h2 className="section-heading" style={{ margin: 0 }}>
              <ShieldCheck size={20} /> Abuso Sexual — Bloqueio Absoluto
            </h2>
            <span className="badge badge-wine">
              <Lock size={12} /> Proteção Permanente Ativa
            </span>
          </div>
          <ul style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.7, paddingLeft: 20, marginBottom: 0 }}>
            <li>Nunca incluir cenas de abuso sexual ou violência sexual.</li>
            <li>Nunca incluir descrições ou dramatizações desse tipo de violência.</li>
            <li>Nunca introduzir esse tema em personagens secundários ou passado oculto.</li>
            <li>Nunca utilizar esse tema como recurso dramático inesperado.</li>
          </ul>
        </section>

        {/* Violência Física Contextualizada */}
        <section className="card">
          <h2 className="section-heading">Violência Física Contextualizada</h2>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, fontSize: '0.92rem' }}>
            <input
              type="checkbox"
              checked={limits.allowContextualPhysicalViolence}
              onChange={(e) =>
                setLimits({ ...limits, allowContextualPhysicalViolence: e.target.checked })
              }
            />
            Permitir violência física apenas quando fizer sentido narrativo (nunca gratuita)
          </label>
          <div className="field">
            <label>Diretrizes de tratamento</label>
            <textarea
              className="textarea"
              value={limits.physicalViolenceNotes}
              onChange={(e) => setLimits({ ...limits, physicalViolenceNotes: e.target.value })}
            />
          </div>
        </section>

        {/* Temas Dramáticos Permitidos */}
        <section className="card">
          <h2 className="section-heading">Temas Dramáticos Permitidos com Desenvolvimento</h2>
          <div className="tag-list" style={{ marginBottom: 12 }}>
            {limits.allowedDramaticThemes.map((t) => (
              <span key={t} className="tag-chip">
                {t}
                <button
                  type="button"
                  onClick={() =>
                    setLimits({
                      ...limits,
                      allowedDramaticThemes: limits.allowedDramaticThemes.filter((x) => x !== t),
                    })
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            <input
              className="input"
              placeholder="Adicionar tema dramático permitido..."
              value={newDramatic}
              onChange={(e) => setNewDramatic(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                if (!newDramatic.trim()) return;
                setLimits({
                  ...limits,
                  allowedDramaticThemes: [...limits.allowedDramaticThemes, newDramatic.trim()],
                });
                setNewDramatic('');
              }}
            >
              <Plus size={15} /> Adicionar
            </button>
          </div>
          <div className="field">
            <label>Como abordar temas intensos</label>
            <textarea
              className="textarea"
              value={limits.dramaticThemesNotes}
              onChange={(e) => setLimits({ ...limits, dramaticThemesNotes: e.target.value })}
            />
          </div>
        </section>

        {/* Limites Adicionais Personalizados */}
        <section className="card">
          <h2 className="section-heading">Temas Adicionais Proibidos (Personalizado)</h2>
          <div className="tag-list" style={{ marginBottom: 12 }}>
            {limits.customForbiddenThemes.length === 0 ? (
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Nenhum limite adicional cadastrado além do bloqueio absoluto acima.
              </span>
            ) : (
              limits.customForbiddenThemes.map((t) => (
                <span key={t} className="tag-chip">
                  {t}
                  <button
                    type="button"
                    onClick={() =>
                      setLimits({
                        ...limits,
                        customForbiddenThemes: limits.customForbiddenThemes.filter((x) => x !== t),
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Ex.: Traição entre protagonistas, morte de animais..."
              value={newForbidden}
              onChange={(e) => setNewForbidden(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                if (!newForbidden.trim()) return;
                setLimits({
                  ...limits,
                  customForbiddenThemes: [...limits.customForbiddenThemes, newForbidden.trim()],
                });
                setNewForbidden('');
              }}
            >
              <Plus size={15} /> Proibir tema
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
