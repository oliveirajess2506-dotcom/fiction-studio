import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, afterAll } from 'vitest';
import JSZip from 'jszip';
import { FictionDatabase } from '../server/db/database.js';
import {
  GEMINI_OVERLOAD_FALLBACKS,
  normalizeGeminiTextModel,
} from '../server/services/ai/providers.js';
import {
  auditContentSafety,
  buildNarrativeSystemPrompt,
  computeNextPovPlan,
  extractLiveProseFromStream,
  parseStreamedChapterResponse,
  selectSmartMemories,
  validateTimeSkip,
} from '../server/services/narrative/engine.js';
import {
  enqueueChapterGenerationJob,
  retryChapterGenerationJob,
  subscribeToGenerationJob,
  waitForBackgroundJob,
} from '../server/services/narrative/backgroundJobs.js';
import { researchPublicFigure } from '../server/services/research/publicFigure.js';
import { buildConsistentIllustrationPrompt } from '../server/services/images/imageService.js';
import {
  buildCleanBookChapters,
  generateBookEpub,
  generateBookPdf,
} from '../server/services/export/bookExport.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fiction-studio-tests-'));
const testDbPath = path.join(tmpDir, 'test.db');
const db = new FictionDatabase(testDbPath);
const user = db.createUser('autora.teste@fictionstudio.local', 'senhaSegura123', 'Clara Autora');

afterAll(() => {
  try {
    db.close();
  } catch {
    // já fechado no teste de persistência se aplicável
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('Fiction Studio — Suite Completa dos 12 Testes Obrigatórios', () => {
  it('Teste 1 — Histórias independentes: duas fanfics de Harry Potter nunca misturam personagens, memórias ou cronologias', () => {
    const hp1 = db.createStory(user.id, {
      title: 'Depois da Guerra em Hogsmeade',
      modality: 'existing_universe',
      universeName: 'Harry Potter',
      universeEra: '3 anos após a Batalha de Hogwarts',
      premise: 'Uma restauradora de livros mágicos reencontra Draco Malfoy em Hogsmeade.',
      currentStoryDate: '12 de Outubro de 2001',
    });
    db.createCharacter(user.id, hp1.id, {
      name: 'Helena Vance (OC)',
      role: 'protagonista',
      origin: 'original',
      profession: 'Restauradora de tomos raros',
      personality: 'Observadora, irônica e paciente',
    });
    db.addMemory(user.id, hp1.id, {
      layer: 'canone',
      category: 'regra_universo',
      title: 'Pós-guerra em Hogwarts',
      content: 'Voldemort foi derrotado em maio de 1998.',
    });
    db.addMemory(user.id, hp1.id, {
      layer: 'alteracao_fanfic',
      category: 'acontecimento',
      title: 'Livraria oculta em Hogsmeade',
      content: 'Helena herdou uma livraria encantada que só aparece na chuva.',
    });

    const hp2 = db.createStory(user.id, {
      title: 'Cartas da Torre de Astronomia',
      modality: 'existing_universe',
      universeName: 'Harry Potter',
      universeEra: 'Época dos Marotos (1977)',
      premise: 'Uma monitora da Corvinal troca cartas anônimas com Sirius Black.',
      currentStoryDate: '04 de Março de 1977',
    });
    db.createCharacter(user.id, hp2.id, {
      name: 'Beatriz Linwood (OC)',
      role: 'protagonista',
      origin: 'original',
      profession: 'Estudante do 7º ano',
      personality: 'Curiosa e reservada',
    });
    db.addMemory(user.id, hp2.id, {
      layer: 'criacao_original',
      category: 'segredo',
      title: 'Caderno na Torre de Astronomia',
      content: 'Beatriz deixa anotações astronômicas sob a terceira pedra da torre.',
    });

    const detail1 = db.getStoryDetail(user.id, hp1.id)!;
    const detail2 = db.getStoryDetail(user.id, hp2.id)!;

    const prompt1 = buildNarrativeSystemPrompt({
      literaryProfile: db.getLiteraryProfile(user.id),
      contentLimits: db.getContentLimits(user.id),
      story: detail1,
      characters: detail1.characters,
      memories: detail1.memories,
      timeline: detail1.timeline,
      projects: detail1.projects,
      subplots: detail1.subplots,
    });
    const prompt2 = buildNarrativeSystemPrompt({
      literaryProfile: db.getLiteraryProfile(user.id),
      contentLimits: db.getContentLimits(user.id),
      story: detail2,
      characters: detail2.characters,
      memories: detail2.memories,
      timeline: detail2.timeline,
      projects: detail2.projects,
      subplots: detail2.subplots,
    });

    expect(detail1.characters.map((c) => c.name)).toContain('Helena Vance (OC)');
    expect(detail1.characters.map((c) => c.name)).not.toContain('Beatriz Linwood (OC)');
    expect(detail2.characters.map((c) => c.name)).toContain('Beatriz Linwood (OC)');
    expect(detail2.characters.map((c) => c.name)).not.toContain('Helena Vance (OC)');

    expect(prompt1).toContain('Helena Vance (OC)');
    expect(prompt1).toContain('12 de Outubro de 2001');
    expect(prompt1).not.toContain('Beatriz Linwood');
    expect(prompt1).not.toContain('1977');
    expect(prompt1).toContain('[CAMADA 1 — CÂNONE]');
    expect(prompt1).toContain('[CAMADA 2 — ALTERAÇÕES DA FANFIC]');
    expect(prompt1).toContain('[CAMADA 3 — CRIAÇÕES ORIGINAIS E CONTINUIDADE]');

    expect(prompt2).toContain('Beatriz Linwood (OC)');
    expect(prompt2).toContain('04 de Março de 1977');
    expect(prompt2).not.toContain('Helena Vance');
    expect(prompt2).not.toContain('Hogsmeade');
  });

  it('Teste 2 — Pessoas reais (Eric Pulgar): identifica contexto profissional, marca ficção e proíbe clichês repetitivos da profissão', async () => {
    const research = await researchPublicFigure(db, user.id, 'Eric Pulgar', 'Flamengo');
    expect(research.query).toContain('Eric Pulgar');
    // Mesmo sem rede ou com rede, a estrutura retorna fontes usadas ou orientação clara
    expect(Array.isArray(research.candidates)).toBe(true);

    const story = db.createStory(user.id, {
      title: 'Tardes no Jardim Botânico',
      modality: 'real_person',
      universeName: 'Rio de Janeiro',
      premise: 'Um encontro inesperado em uma cafeteria tranquila no Rio.',
    });
    expect(story.isFictionDisclaimer).toBe(true);

    db.createCharacter(user.id, story.id, {
      name: 'Eric Pulgar',
      role: 'par_romantico',
      origin: 'pessoa_real',
      profession: 'Jogador de futebol (Flamengo)',
      publicContext: 'Meio-campista chileno que atua pelo Flamengo.',
      fictionalAdaptations: 'Mais quieto em reuniões grandes, aprecia culinária chilena e música calma.',
      friendships: 'Tem amigos fora do clube e mantém laços próximos com a família no Chile.',
    });

    const detail = db.getStoryDetail(user.id, story.id)!;
    const prompt = buildNarrativeSystemPrompt({
      literaryProfile: db.getLiteraryProfile(user.id),
      contentLimits: db.getContentLimits(user.id),
      story: detail,
      characters: detail.characters,
      memories: detail.memories,
      timeline: detail.timeline,
      projects: detail.projects,
      subplots: detail.subplots,
    });

    expect(prompt).toContain('Eric Pulgar');
    expect(prompt).toContain('OBRA FICCIONAL');
    expect(prompt).toContain('NÃO transforme a profissão em assunto obrigatório de todas as cenas');
    expect(prompt).toContain('Adaptações ficcionais desta história');
  });

  it('Teste 3 — Pessoa pública menos conhecida (Marcel, da Netolab): permite pesquisar, complementar contexto e registrar adaptação ficcional', async () => {
    const research = await researchPublicFigure(db, user.id, 'Marcel', 'Netolab Felipe Neto');
    expect(research.query).toContain('Marcel');
    expect(research.query).toContain('Netolab');

    const story = db.createStory(user.id, {
      title: 'Nos Bastidores do Estúdio',
      modality: 'real_person',
      universeName: 'Rio de Janeiro',
      premise: 'Uma roteirista freelance colabora em um projeto especial e conhece Marcel.',
    });

    const marcel = db.createCharacter(user.id, story.id, {
      name: 'Marcel',
      role: 'par_romantico',
      origin: 'pessoa_real',
      profession: 'Integrante da equipe Netolab (trabalha com Felipe Neto)',
      publicContext: 'Conhecido pela participação nos conteúdos da Netolab ao lado de Felipe Neto.',
      fictionalAdaptations: 'Na minha história, ele é um pouco mais reservado quando está apaixonado.',
    });

    expect(marcel.origin).toBe('pessoa_real');
    expect(marcel.publicContext).toContain('Netolab');
    expect(marcel.fictionalAdaptations).toContain('mais reservado quando está apaixonado');
  });

  it('Teste 4 — História totalmente original: escritor e bailarina desenvolvidos sem formulário bloqueante', () => {
    const story = db.createStory(user.id, {
      title: 'Entre Compassos e Rascunhos',
      modality: 'original',
      premise: 'Um escritor em bloqueio criativo e uma bailarina em recuperação dividem o mesmo prédio antigo.',
    });
    const escritor = db.createCharacter(user.id, story.id, {
      name: 'Mateus Oliveira',
      role: 'par_romantico',
      origin: 'original',
      age: '30 anos',
      profession: 'Escritor e cronista',
      personality: 'Observador, sarcástico com afeto, leal aos amigos',
      goals: 'Terminar seu terceiro romance sem perder a própria voz',
      fearsAndFlaws: 'Evita conversas vulneráveis quando sente medo de perder alguém',
    });
    const bailarina = db.createCharacter(user.id, story.id, {
      name: 'Sofia Alencar',
      role: 'protagonista',
      origin: 'original',
      age: '27 anos',
      profession: 'Bailarina clássica e professora de dança',
      personality: 'Determinada, sensível e perspicaz',
      friendships: 'Melhor amiga Lívia, fotógrafa com seu próprio estúdio',
    });

    expect(story.modality).toBe('original');
    expect(story.universeName).toBe('Universo Original');
    expect(escritor.profession).toContain('Escritor');
    expect(bailarina.profession).toContain('Bailarina');
  });

  it('Teste 5 — Reescrita e gerenciamento de versões: substitui apenas o capítulo escolhido, invalida memórias antigas e nunca duplica capítulos', () => {
    const story = db.createStory(user.id, {
      title: 'Romance de Versões',
      modality: 'original',
      premise: 'Teste de versionamento seguro.',
    });

    const ch1 = db.createChapter(user.id, story.id, {
      title: 'Primeiro Encontro (Rascunho)',
      content: 'Versão antiga descartada: eles discutiram na estação e ele viajou para Londres.',
    });
    const ch2 = db.createChapter(user.id, story.id, {
      title: 'A Chuva de Terça',
      content: 'Capítulo dois preservado integralmente com o reencontro na cafeteria.',
    });

    // Fato vinculado exclusivamente à v1 do Capítulo 1
    db.addMemory(user.id, story.id, {
      layer: 'criacao_original',
      category: 'acontecimento',
      title: 'Viagem para Londres (somente v1)',
      content: 'Ele viajou para Londres na versão 1.',
      sourceChapterVersionId: ch1.activeVersionId,
    });

    // Reescreve Capítulo 1 -> cria v2 ativa, preserva v1, invalida memória exclusiva da v1
    const rewrittenCh1 = db.addChapterVersion(user.id, story.id, ch1.id, {
      title: 'Primeiro Encontro Revisado',
      content:
        'Versão final aprovada: eles riram sob a marquise da livraria enquanto a chuva caía mansa pela calçada.',
      rewriteInstruction: 'Tornar o encontro mais delicado e manter ele na cidade.',
    });

    const chaptersAfter = db.listChapters(user.id, story.id, true);
    expect(chaptersAfter).toHaveLength(2); // Sem duplicação!
    expect(chaptersAfter[0].versionCount).toBe(2);
    expect(chaptersAfter[0].activeVersion.versionNumber).toBe(2);
    expect(chaptersAfter[0].activeVersion.title).toBe('Primeiro Encontro Revisado');
    expect(chaptersAfter[1].id).toBe(ch2.id); // Cap 2 intacto!
    expect(chaptersAfter[1].activeVersion.content).toContain('Capítulo dois preservado');

    // Memória da v1 não está mais ativa!
    const activeMemories = db.listMemories(user.id, story.id, true);
    expect(activeMemories.some((m) => m.title.includes('Londres'))).toBe(false);

    // Restaurar v1 reativa a memória antiga, e reativar v2 desativa novamente
    db.activateChapterVersion(user.id, story.id, ch1.id, ch1.activeVersionId);
    expect(db.listMemories(user.id, story.id, true).some((m) => m.title.includes('Londres'))).toBe(
      true
    );
    db.activateChapterVersion(user.id, story.id, ch1.id, rewrittenCh1.activeVersionId);
    expect(db.listMemories(user.id, story.id, true).some((m) => m.title.includes('Londres'))).toBe(
      false
    );
  });

  it('Teste 6 — Mundo vivo: romance, amizades com vida própria, família e profissão coexistem no contexto da IA', () => {
    const story = db.createStory(user.id, {
      title: 'Vida em Movimento',
      modality: 'original',
      premise: 'Uma arquiteta equilibra uma grande reforma, amizades verdadeiras e um amor lento.',
    });

    db.upsertSubplot(user.id, story.id, {
      dimension: 'vida_amorosa',
      title: 'Aproximação lenta entre Marina e Daniel',
      involvedCharacters: ['Marina', 'Daniel'],
      status: 'ativa',
      summary: 'Trocam provocações sutis e cafés no fim do expediente.',
    });
    db.upsertSubplot(user.id, story.id, {
      dimension: 'amizades',
      title: 'Abertura do ateliê de cerâmica da Camila',
      involvedCharacters: ['Camila', 'Marina'],
      status: 'ativa',
      summary: 'Camila está decidindo se deixa o emprego corporativo para abrir o ateliê.',
    });
    db.upsertSubplot(user.id, story.id, {
      dimension: 'profissao',
      title: 'Reforma do Centro Cultural Aurora',
      involvedCharacters: ['Marina', 'Engenheiro Paulo'],
      status: 'ativa',
      summary: 'Entrega de pranchas técnicas e acompanhamento semanal da obra.',
    });
    db.upsertSubplot(user.id, story.id, {
      dimension: 'familia',
      title: 'Aniversário de 60 anos da mãe de Marina',
      involvedCharacters: ['Marina', 'Dona Cecília'],
      status: 'ativa',
      summary: 'Organização de um almoço surpresa com o irmão.',
    });

    const detail = db.getStoryDetail(user.id, story.id)!;
    const prompt = buildNarrativeSystemPrompt({
      literaryProfile: db.getLiteraryProfile(user.id),
      contentLimits: db.getContentLimits(user.id),
      story: detail,
      characters: detail.characters,
      memories: detail.memories,
      timeline: detail.timeline,
      projects: detail.projects,
      subplots: detail.subplots,
    });

    expect(detail.subplots).toHaveLength(4);
    expect(prompt).toContain('Abertura do ateliê de cerâmica da Camila');
    expect(prompt).toContain('Reforma do Centro Cultural Aurora');
    expect(prompt).toContain('Aniversário de 60 anos');
    expect(prompt).toContain('Amigos NÃO podem existir apenas para perguntar se o protagonista está apaixonado');
  });

  it('Teste 7 — Cronologia: salto temporal verifica etapas de projetos e pede confirmação sem concluir obra automaticamente', () => {
    const story = db.createStory(user.id, {
      title: 'Obra em Fases',
      modality: 'original',
      premise: 'História com cronologia profissional rigorosa.',
      currentStoryDate: '10 de Março',
    });

    db.upsertProject(user.id, story.id, {
      ownerCharacterName: 'Marina (Arquiteta)',
      projectTitle: 'Restauro da Casa das Palmeiras',
      domain: 'profissao',
      currentStage: 'Estrutura e instalações elétricas',
      completedMilestones: ['Levantamento', 'Projeto executivo', 'Demolição'],
      remainingMilestones: ['Revestimento', 'Marcenaria', 'Iluminação', 'Vistoria final'],
      expectedDurationLabel: '7 meses',
      lastUpdatedStoryDate: '10 de Março',
    });

    const projects = db.listProjects(user.id, story.id);

    const checkFinal = validateTimeSkip({
      story,
      projects,
      requestedSkip: 'Avançar 3 meses, obra chegando à fase final',
    });
    expect(checkFinal.requiresConfirmation).toBe(true);
    expect(checkFinal.affectedProjects[0].remainingMilestones).toContain('Vistoria final');
    expect(checkFinal.warnings.length).toBeGreaterThan(0);

    const checkPrematureComplete = validateTimeSkip({
      story,
      projects,
      requestedSkip: 'Avançar 2 meses e declarar a obra concluída',
    });
    expect(checkPrematureComplete.requiresConfirmation).toBe(true);
    expect(checkPrematureComplete.affectedProjects[0].assessment).toContain('Não deve ser declarado concluído automaticamente');
  });

  it('Teste 8 — Persistência: fechar e reabrir o banco mantém todas as histórias, capítulos e preferências intactos', () => {
    const persistentDbPath = path.join(tmpDir, 'persistence-check.db');
    const db1 = new FictionDatabase(persistentDbPath);
    const u1 = db1.createUser('persist@local', '123456', 'Leitora');
    const s1 = db1.createStory(u1.id, {
      title: 'História que Sobrevive ao Fechamento',
      modality: 'original',
      premise: 'Teste real de persistência em disco.',
    });
    db1.createChapter(u1.id, s1.id, {
      title: 'Capítulo Salvo',
      content: 'Texto persistido permanentemente em SQLite.',
    });
    db1.close();

    // Reabre uma nova conexão do zero
    const db2 = new FictionDatabase(persistentDbPath);
    const reloadedStories = db2.listStories(u1.id);
    expect(reloadedStories).toHaveLength(1);
    expect(reloadedStories[0].title).toBe('História que Sobrevive ao Fechamento');
    const reloadedDetail = db2.getStoryDetail(u1.id, s1.id)!;
    expect(reloadedDetail.chapters).toHaveLength(1);
    expect(reloadedDetail.chapters[0].activeVersion.content).toContain('Texto persistido permanentemente');

    // Simula disco zerado (ex.: reinício de servidor) e restauração pelo backup do dispositivo
    const backupSnapshot = db2.exportUserBackup(u1.id);
    db2.close();

    const freshDbPath = path.join(tmpDir, 'fresh-after-sleep.db');
    const db3 = new FictionDatabase(freshDbPath);
    const u3 = db3.createUser('fresh@local', '123456', 'Leitora');
    expect(db3.listStories(u3.id)).toHaveLength(0);

    const firstRestore = db3.importUserBackup(u3.id, backupSnapshot as Parameters<FictionDatabase['importUserBackup']>[1]);
    expect(firstRestore.restoredStories).toBe(1);
    const secondRestore = db3.importUserBackup(u3.id, backupSnapshot as Parameters<FictionDatabase['importUserBackup']>[1]);
    expect(secondRestore.restoredStories).toBe(0); // Idempotente, sem duplicar histórias

    const restoredList = db3.listStories(u3.id);
    expect(restoredList).toHaveLength(1);
    expect(restoredList[0].title).toBe('História que Sobrevive ao Fechamento');
    const restoredDetail = db3.getStoryDetail(u3.id, s1.id)!;
    expect(restoredDetail.chapters).toHaveLength(1);
    expect(restoredDetail.chapters[0].activeVersion.content).toContain('Texto persistido permanentemente');
    db3.close();
  });

  it('Teste 9 — Exportação PDF e EPUB reais: arquivos válidos, apenas versão ativa, sem duplicatas nem interações de IA', async () => {
    const story = db.createStory(user.id, {
      title: 'O Som da Chuva no Vidro',
      subtitle: 'Um Romance em Três Atos',
      authorName: 'Clara Autora',
      modality: 'original',
      premise: 'Romance literário completo.',
      dedication: 'Para quem lê até tarde.',
    });

    const ch1 = db.createChapter(user.id, story.id, {
      title: 'O Primeiro Encontro Antigo',
      content: 'TEXTO_DESCARTADO_V1_NAO_DEVE_APARECER_NO_LIVRO.',
      choicePrompt: {
        question: 'Como você gostaria que ela reagisse?',
        options: [
          { key: 'A', label: 'Ela aceita o convite.' },
          { key: 'B', label: 'Ela demonstra desconfiança.' },
          { key: 'C', label: 'Ela muda de assunto.' },
        ],
        allowFreeWrite: true,
      },
    });

    db.addChapterVersion(user.id, story.id, ch1.id, {
      title: 'A Tarde de Outono',
      content:
        'A luz dourada entrava pelas janelas altas da biblioteca quando ela fechou o caderno.\n\n[NOTA DA IA: bastidor interno que deve ser removido]\n\n— Você sempre chega cinco minutos antes da chuva — ele comentou, encostando o guarda-chuva na parede.',
    });

    db.createChapter(user.id, story.id, {
      title: 'Cartas Sem Remetente',
      content: 'Na manhã seguinte, o envelope creme repousava sobre a escrivaninha de madeira escura.',
    });

    const detail = db.getStoryDetail(user.id, story.id)!;
    const clean = buildCleanBookChapters(detail.chapters);
    expect(clean).toHaveLength(2);
    expect(clean[0].title).toBe('A Tarde de Outono');
    expect(clean[0].paragraphs.join(' ')).not.toContain('TEXTO_DESCARTADO_V1');
    expect(clean[0].paragraphs.join(' ')).not.toContain('NOTA DA IA');

    const config = {
      title: detail.title,
      subtitle: detail.subtitle,
      authorName: 'Clara Autora',
      dedication: detail.dedication,
      chapterIds: detail.chapters.map((c) => c.id),
      format: 'pdf' as const,
    };

    // Validar PDF real
    const pdfBuffer = await generateBookPdf(detail, detail.chapters, config);
    expect(pdfBuffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfBuffer.length).toBeGreaterThan(2000);

    // Validar EPUB 3.0 + NCX real
    const epubBuffer = await generateBookEpub(detail, detail.chapters, {
      ...config,
      format: 'epub',
    });
    const zip = await JSZip.loadAsync(epubBuffer);
    expect(await zip.file('mimetype')?.async('string')).toBe('application/epub+zip');
    expect(zip.file('META-INF/container.xml')).toBeTruthy();
    expect(zip.file('OEBPS/content.opf')).toBeTruthy();
    expect(zip.file('OEBPS/nav.xhtml')).toBeTruthy();
    expect(zip.file('OEBPS/toc.ncx')).toBeTruthy();

    const ch1Html = (await zip.file('OEBPS/chapter-001.xhtml')?.async('string')) || '';
    const ch2Html = (await zip.file('OEBPS/chapter-002.xhtml')?.async('string')) || '';
    expect(ch1Html).toContain('A Tarde de Outono');
    expect(ch1Html).toContain('A luz dourada entrava pelas janelas');
    expect(ch1Html).not.toContain('TEXTO_DESCARTADO_V1');
    expect(ch1Html).not.toContain('Como você gostaria que ela reagisse');
    expect(ch1Html).not.toContain('NOTA DA IA');
    expect(ch2Html).toContain('Cartas Sem Remetente');
  });

  it('Teste 10 — Limites de conteúdo: abuso sexual permanece bloqueado permanentemente e temas proibidos são barrados', () => {
    const limits = db.updateContentLimits(user.id, {
      customForbiddenThemes: ['traição entre protagonistas'],
    });
    expect(limits.blockSexualAbuse).toBe(true);

    const blockedAbuse = auditContentSafety(
      'O vilão planejou um abuso sexual contra uma personagem secundária.',
      limits
    );
    expect(blockedAbuse.safe).toBe(false);

    const blockedCustom = auditContentSafety(
      'Houve traição entre protagonistas no meio da viagem.',
      limits
    );
    expect(blockedCustom.safe).toBe(false);

    const allowedDrama = auditContentSafety(
      'Ela atravessou o luto pela perda do avô com apoio da melhor amiga e reconstruiu sua confiança.',
      limits
    );
    expect(allowedDrama.safe).toBe(true);
  });

  it('Teste 11 — PWA: manifest, ícones PNG 192/512, Service Worker e página offline válidos no projeto', () => {
    const root = process.cwd();
    const manifestPath = path.join(root, 'public/manifest.webmanifest');
    const swPath = path.join(root, 'public/sw.js');
    const offlinePath = path.join(root, 'public/offline.html');
    const icon192 = path.join(root, 'public/icons/icon-192.png');
    const icon512 = path.join(root, 'public/icons/icon-512.png');

    expect(fs.existsSync(manifestPath)).toBe(true);
    expect(fs.existsSync(swPath)).toBe(true);
    expect(fs.existsSync(offlinePath)).toBe(true);
    expect(fs.existsSync(icon192)).toBe(true);
    expect(fs.existsSync(icon512)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(manifest.name).toBe('Fiction Studio');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    // Verifica assinatura binária PNG dos ícones
    expect(fs.readFileSync(icon192).subarray(0, 4).toString('hex')).toBe('89504e47');
    expect(fs.readFileSync(icon512).subarray(0, 4).toString('hex')).toBe('89504e47');
  });

  it('Teste 12 — Consistência visual de personagens: duas ilustrações distintas preservam aparência exata e estilo 2D semi-realista', () => {
    const story = db.createStory(user.id, {
      title: 'Retratos em Sépia',
      modality: 'original',
      premise: 'Teste de consistência visual entre ilustrações.',
    });

    const clara = db.createCharacter(user.id, story.id, {
      name: 'Clara Mendonça',
      role: 'protagonista',
      origin: 'original',
      visualProfile: {
        hair: 'castanho acobreado longo em ondas soltas',
        eyeColor: 'castanho-mel com brilho suave',
        skinTone: 'morena clara iluminada',
        faceShape: 'oval delicado com covinha discreta',
        physicalTraits: 'estatura mediana, postura elegante',
        signatureClothing: 'suéter off-white e pingente de lua dourada',
        distinctiveElements: 'sardas sutis sobre o nariz',
      },
    });

    const p1 = buildConsistentIllustrationPrompt({
      story,
      type: 'retrato',
      title: 'Retrato de Clara na biblioteca',
      sceneDescription: 'Clara segura uma xícara de chá junto à janela ao entardecer.',
      characters: [clara],
    });

    const p2 = buildConsistentIllustrationPrompt({
      story,
      type: 'cena_romantica',
      title: 'Primeiro passeio na chuva',
      sceneDescription: 'Clara sorri sob a marquise de um café antigo enquanto observa a rua molhada.',
      characters: [clara],
    });

    // Mesma ficha visual travada nas duas ilustrações
    expect(p1.characterVisualSnapshot).toBe(p2.characterVisualSnapshot);
    expect(p1.fullPrompt).toContain('castanho acobreado longo em ondas soltas');
    expect(p2.fullPrompt).toContain('castanho acobreado longo em ondas soltas');
    expect(p1.fullPrompt).toContain('sardas sutis sobre o nariz');
    expect(p2.fullPrompt).toContain('sardas sutis sobre o nariz');

    // Estilo 2D semi-realista e restrições contra fotorrealismo/3D/cartoon infantil
    expect(p1.fullPrompt).toContain('2D semi-realista');
    expect(p1.fullPrompt).toContain('NÃO usar fotografia');
    expect(p1.fullPrompt).toContain('NÃO usar estilo 3D');
    expect(p1.fullPrompt).toContain('NÃO usar cartoon infantil');
  });

  it('Teste 13 — POV flexível (sem alternância rígida): permite sequências livres, garante desenvolvimento dos dois protagonistas, suporta extras e preserva capítulos antigos', () => {
    const story = db.createStory(user.id, {
      title: 'Dois Olhares Sobre a Mesma Chuva',
      modality: 'original',
      premise: 'Arya e Daniel enfrentam uma queda dramática e segredos de família.',
      pov: 'terceira_pessoa_limitada',
    });

    db.createCharacter(user.id, story.id, {
      name: 'Arya',
      role: 'protagonista',
      origin: 'original',
    });
    db.createCharacter(user.id, story.id, {
      name: 'Daniel',
      role: 'par_romantico',
      origin: 'original',
    });
    db.createCharacter(user.id, story.id, {
      name: 'Lucas',
      role: 'amigo',
      origin: 'original',
    });

    // 1. Modo automático (IA escolhe livremente)
    let detail = db.getStoryDetail(user.id, story.id)!;
    const autoPlan1 = computeNextPovPlan(detail, detail.chapters, detail.characters);
    expect(autoPlan1.effectiveRole).toBe('auto');
    expect(autoPlan1.femaleChapterCount).toBe(0);
    expect(autoPlan1.maleChapterCount).toBe(0);

    // 2. Podem existir vários capítulos seguidos da mesma protagonista (sem alternância fixa!)
    const ch1 = db.createChapter(user.id, story.id, {
      title: 'A Queda na Escadaria',
      content: 'Eu senti o degrau molhado escapar sob meus pés antes mesmo de conseguir gritar.',
      povRole: 'protagonista_ela',
      povCharacterName: 'Arya',
      povPerson: 'primeira_pessoa',
    });
    db.createChapter(user.id, story.id, {
      title: 'Depois da Queda',
      content: 'Eu ainda sentia o joelho latejando quando a porta da enfermaria se abriu.',
      povRole: 'protagonista_ela',
      povCharacterName: 'Arya',
      povPerson: 'primeira_pessoa',
    });
    db.createChapter(user.id, story.id, {
      title: 'A Ligação da Noite',
      content: 'Eu encarei a tela do celular por três toques antes de atender.',
      povRole: 'protagonista_ela',
      povCharacterName: 'Arya',
      povPerson: 'primeira_pessoa',
    });

    detail = db.getStoryDetail(user.id, story.id)!;
    const planAfterThreeEla = computeNextPovPlan(detail, detail.chapters, detail.characters);
    expect(planAfterThreeEla.femaleChapterCount).toBe(3);
    expect(planAfterThreeEla.maleChapterCount).toBe(0);
    // Sinaliza suavemente que o protagonista masculino ainda não teve capítulo próprio
    expect(planAfterThreeEla.missingProtagonistRole).toBe('protagonista_ele');

    // A usuária ainda pode escolher manualmente continuar com Ela OU mudar para Ele
    const manualEle = computeNextPovPlan(detail, detail.chapters, detail.characters, {
      preferredPovRole: 'protagonista_ele',
    });
    expect(manualEle.effectiveRole).toBe('protagonista_ele');
    expect(manualEle.effectivePerson).toBe('terceira_pessoa_limitada');
    expect(manualEle.characterName).toBe('Daniel');

    // Salva 2 capítulos seguidos dele (o primeiro revisitando o mesmo acontecimento pelo olhar dele)
    db.createChapter(user.id, story.id, {
      title: 'O Segundo Antes do Silêncio',
      content: 'Daniel viu o corpo de Arya perder o equilíbrio e correu sem medir os degraus.',
      povRole: 'protagonista_ele',
      povCharacterName: 'Daniel',
      povPerson: 'terceira_pessoa_limitada',
      revisitsPreviousScene: true,
    });
    db.createChapter(user.id, story.id, {
      title: 'A Sala de Espera',
      content: 'Ele permaneceu sentado no corredor até ouvir o médico chamá-lo pelo nome.',
      povRole: 'protagonista_ele',
      povCharacterName: 'Daniel',
      povPerson: 'terceira_pessoa_limitada',
    });

    // Agora ambos os protagonistas já foram desenvolvidos!
    detail = db.getStoryDetail(user.id, story.id)!;
    const balancedPlan = computeNextPovPlan(detail, detail.chapters, detail.characters);
    expect(balancedPlan.femaleChapterCount).toBe(3);
    expect(balancedPlan.maleChapterCount).toBe(2);
    expect(balancedPlan.missingProtagonistRole).toBeNull();

    // 3. Capítulo extra de personagem secundário (amigo/irmão/antagonista)
    const extraPlan = computeNextPovPlan(detail, detail.chapters, detail.characters, {
      preferredPovRole: 'extra',
      extraPovCharacterName: 'Lucas',
      extraPovPerson: 'terceira_pessoa_limitada',
    });
    expect(extraPlan.isExtraChapter).toBe(true);
    expect(extraPlan.effectiveRole).toBe('extra');
    expect(extraPlan.characterName).toBe('Lucas');

    db.createChapter(user.id, story.id, {
      title: 'O Que Lucas Ouviu no Corredor',
      content: 'Lucas parou atrás da porta ao perceber que o acidente não fora por acaso.',
      povRole: 'extra',
      povCharacterName: 'Lucas',
      povPerson: 'terceira_pessoa_limitada',
      isExtraPov: true,
    });

    // 4. Prompt reforça POV flexível (sem sequência fixa) e cenas em diferentes olhares
    detail = db.getStoryDetail(user.id, story.id)!;
    const prompt = buildNarrativeSystemPrompt({
      literaryProfile: db.getLiteraryProfile(user.id),
      contentLimits: db.getContentLimits(user.id),
      story: detail,
      characters: detail.characters,
      memories: detail.memories,
      timeline: detail.timeline,
      projects: detail.projects,
      subplots: detail.subplots,
      povPlan: balancedPlan,
    });
    expect(prompt).toContain('NÃO existe alternância rígida obrigatória');
    expect(prompt).toContain('MESMO ACONTECIMENTO EM OUTRO OLHAR');

    // 5. Reescrever o Cap 1 preserva seu povRole, povPerson e povCharacterName
    const rewritten = db.addChapterVersion(user.id, story.id, ch1.id, {
      title: 'A Queda na Escadaria (Revisado)',
      content: 'Eu segurei o corrimão tarde demais quando o degrau molhado cedeu sob meus pés.',
      rewriteInstruction: 'Deixar a tensão inicial mais lenta.',
    });
    expect(rewritten.activeVersion.povRole).toBe('protagonista_ela');
    expect(rewritten.activeVersion.povPerson).toBe('primeira_pessoa');
    expect(rewritten.activeVersion.povCharacterName).toBe('Arya');

    // 6. Exportação limpa mantém todos os capítulos e rótulos discretos
    const clean = buildCleanBookChapters(db.listChapters(user.id, story.id, true));
    expect(clean).toHaveLength(6);
    expect(clean[0].povSubtitle).toBe('Arya');
    expect(clean[3].povSubtitle).toBe('Daniel');
    expect(clean[5].povSubtitle).toBe('Capítulo Extra · Lucas');
  });

  it('Teste 14 — Geração em segundo plano real: persiste ao fechar/reabrir, evita duplicatas, permite retry e preserva integralmente histórias existentes', async () => {
    const bgDbPath = path.join(tmpDir, 'background-jobs.db');
    const bgDb = new FictionDatabase(bgDbPath);
    const bgUser = bgDb.createUser('bg@fictionstudio.local', 'senha123', 'Leitora');

    // Cria uma história existente com capítulo já escrito que NÃO pode ser alterado nem apagado
    const story = bgDb.createStory(bgUser.id, {
      title: 'História Em Andamento Intocável',
      modality: 'original',
      premise: 'Romance literário que já está ótimo e deve ser preservado 100%.',
    });
    const existingChapter = bgDb.createChapter(bgUser.id, story.id, {
      title: 'Capítulo Original Preservado',
      content: 'Diálogo original exato que jamais pode ser reescrito ou apagado.',
    });

    let runnerCalls = 0;
    const delayedRunner = async (
      targetDb: FictionDatabase,
      targetUserId: string,
      targetStoryId: string
    ) => {
      runnerCalls++;
      await new Promise((r) => setTimeout(r, 60));
      const created = targetDb.createChapter(targetUserId, targetStoryId, {
        title: 'Capítulo Gerado Em Segundo Plano',
        content: 'Texto gerado de forma assíncrona no servidor enquanto o navegador estava fechado.',
        povRole: 'protagonista_ele',
        povCharacterName: 'Protagonista (Ele)',
        povPerson: 'terceira_pessoa_limitada',
      });
      return {
        chapter: created,
        tokensUsed: 1200,
        provider: 'gemini',
        model: 'gemini-3.8-flash',
        memoryAddedCount: 1,
      };
    };

    // Enfileira geração em segundo plano + simula cliques repetidos com mesma chave e chave diferente
    const first = enqueueChapterGenerationJob(
      bgDb,
      bgUser.id,
      story.id,
      { userDirection: 'Continuar com calma', preferredPovRole: 'auto' },
      { idempotencyKey: 'click-key-1', runner: delayedRunner }
    );
    expect(first.alreadyExisted).toBe(false);
    expect(first.job.status).toBe('queued');

    const dupSameKey = enqueueChapterGenerationJob(
      bgDb,
      bgUser.id,
      story.id,
      { userDirection: 'Continuar com calma', preferredPovRole: 'auto' },
      { idempotencyKey: 'click-key-1', runner: delayedRunner }
    );
    expect(dupSameKey.alreadyExisted).toBe(true);
    expect(dupSameKey.job.id).toBe(first.job.id);

    const dupActiveStory = enqueueChapterGenerationJob(
      bgDb,
      bgUser.id,
      story.id,
      { userDirection: 'Outro clique rápido', preferredPovRole: 'protagonista_ela' },
      { idempotencyKey: 'click-key-2', runner: delayedRunner }
    );
    expect(dupActiveStory.alreadyExisted).toBe(true);
    expect(dupActiveStory.job.id).toBe(first.job.id);

    // Aguarda execução desacoplada terminar e simula fechar e reabrir o aplicativo/banco
    await waitForBackgroundJob(first.job.id);
    expect(runnerCalls).toBe(1);
    bgDb.close();

    const reopenedDb = new FictionDatabase(bgDbPath);
    const finishedJob = reopenedDb.getGenerationJob(bgUser.id, first.job.id)!;
    expect(finishedJob.status).toBe('completed');
    expect(finishedJob.resultChapterNumber).toBe(2);
    expect(finishedJob.resultChapterId).toBeTruthy();

    const detailAfterReopen = reopenedDb.getStoryDetail(bgUser.id, story.id)!;
    // Sem duplicatas: exatamente 2 capítulos, e o Cap 1 original está 100% intacto (sem POV inventado retroativamente!)
    expect(detailAfterReopen.chapters).toHaveLength(2);
    expect(detailAfterReopen.chapters[0].id).toBe(existingChapter.id);
    expect(detailAfterReopen.chapters[0].activeVersion.content).toBe(
      'Diálogo original exato que jamais pode ser reescrito ou apagado.'
    );
    expect(detailAfterReopen.chapters[0].activeVersion.povRole).toBeUndefined();
    expect(detailAfterReopen.chapters[1].activeVersion.title).toBe('Capítulo Gerado Em Segundo Plano');

    // Testa erro + retry mantendo histórico íntegro
    const failing = enqueueChapterGenerationJob(
      reopenedDb,
      bgUser.id,
      story.id,
      { userDirection: 'Cena na chuva' },
      {
        runner: async () => {
          throw new Error('Pico temporário da IA');
        },
      }
    );
    await waitForBackgroundJob(failing.job.id);
    const failedState = reopenedDb.getGenerationJob(bgUser.id, failing.job.id)!;
    expect(failedState.status).toBe('failed');
    expect(failedState.errorMessage).toContain('Pico temporário');

    const retried = retryChapterGenerationJob(reopenedDb, bgUser.id, failing.job.id, {
      runner: delayedRunner,
    });
    expect(retried.alreadyExisted).toBe(false);
    await waitForBackgroundJob(retried.job.id);

    const retriedState = reopenedDb.getGenerationJob(bgUser.id, retried.job.id)!;
    expect(retriedState.status).toBe('completed');
    expect(reopenedDb.listChapters(bgUser.id, story.id)).toHaveLength(3);

    // Testa recuperação de job preso após reinício do servidor
    const stale = reopenedDb.createGenerationJob(
      bgUser.id,
      story.id,
      'generate_chapter_4',
      'Interrompido',
      null,
      { status: 'running' }
    );
    expect(reopenedDb.recoverStaleRunningJobs()).toBe(1);
    expect(reopenedDb.getGenerationJob(bgUser.id, stale.id)?.status).toBe('failed');

    reopenedDb.close();
  });

  it('Teste 15 — Streaming progressivo ao vivo, contexto inteligente, modo Cena Rápida/Flashback e expiração de jobs travados', async () => {
    // 1. Extração progressiva limpa durante streaming (sem vazar cabeçalhos ou ===METADADOS===)
    const partialChunk1 = '===TITULO===\nEcos da Chuva\n===POV===\nprotagonista_ela | Morwenna | revisits:false\n===TEXTO===\nEu acordei com o som da chuva contra o vidro.';
    const live1 = extractLiveProseFromStream(partialChunk1);
    expect(live1.stage).toBe('writing');
    expect(live1.partialTitle).toBe('Ecos da Chuva');
    expect(live1.partialText).toBe('Eu acordei com o som da chuva contra o vidro.');
    expect(live1.wordCount).toBe(10);

    const partialChunk2 = `${partialChunk1}\n\nNa memória, o sorriso de George ainda parecia próximo.\n===METADADOS===\n{"timelineLabel":"Noite chuvosa"`;
    const live2 = extractLiveProseFromStream(partialChunk2);
    expect(live2.stage).toBe('saving');
    expect(live2.partialText).not.toContain('===METADADOS===');
    expect(live2.partialText).toContain('sorriso de George');

    // 2. Parser resiliente lê formato delimitado completo (mesmo se metadados vierem compactos)
    const fullRaw = `${partialChunk1}\n\nNa memória, o sorriso de George ainda parecia próximo.\n===METADADOS===\n{"timelineLabel":"Noite chuvosa","memoryUpdates":[{"layer":"criacao_original","category":"acontecimento","title":"Sonho de Morwenna","content":"Ela teve um flashback do reencontro.","importance":"media"}]}`;
    const parsed = parseStreamedChapterResponse(fullRaw);
    expect(parsed.title).toBe('Ecos da Chuva');
    expect(parsed.povRole).toBe('protagonista_ela');
    expect(parsed.povCharacterName).toBe('Morwenna');
    expect(parsed.revisitsPreviousScene).toBe(false);
    expect(parsed.content).toContain('Eu acordei com o som da chuva');
    expect(parsed.timelineLabel).toBe('Noite chuvosa');
    expect(parsed.memoryUpdates).toHaveLength(1);

    // 3. Seleção inteligente de memórias mantém Pedido Original + altas + recentes e evita bloat ilimitado
    const perfStory = db.createStory(user.id, {
      title: 'História Longa de Performance',
      modality: 'existing_universe',
      universeName: 'Harry Potter',
      premise: 'Morwenna e George reconstruindo a vida após a guerra.',
    });
    const morwenna = db.createCharacter(user.id, perfStory.id, {
      name: 'Morwenna',
      role: 'protagonista',
      origin: 'original',
      personality: 'Sensível, reservada e corajosa',
      visualProfile: {
        hair: 'cabelo castanho longo ondulado com mecha prateada',
        eyeColor: 'olhos verdes escuros',
        skinTone: 'pele clara',
        faceShape: 'oval',
        physicalTraits: 'sardas leves',
        signatureClothing: 'casaco de lã vinho',
        distinctiveElements: 'colar de prata antigo',
      },
    });
    expect(morwenna.visualProfile.hair).toContain('mecha prateada');

    // Adiciona Pedido Original + 30 memórias de continuidade
    db.addMemory(user.id, perfStory.id, {
      layer: 'alteracao_fanfic',
      category: 'decisao_usuaria',
      title: 'Pedido Original da Usuária',
      content: 'Morwenna foi criada pelos avós e guarda memórias marcantes.',
      importance: 'alta',
    });
    for (let i = 1; i <= 30; i++) {
      db.addMemory(user.id, perfStory.id, {
        layer: 'criacao_original',
        category: 'acontecimento',
        title: `Fato ${i}`,
        content: `Detalhe narrativo do capítulo ${i}.`,
        importance: i % 5 === 0 ? 'alta' : 'baixa',
      });
    }

    const detail = db.getStoryDetail(user.id, perfStory.id)!;
    const smart = selectSmartMemories(detail.memories);
    expect(smart.length).toBeLessThanOrEqual(21);
    expect(smart.some((m) => m.title.includes('Pedido Original'))).toBe(true);
    expect(smart.some((m) => m.title === 'Fato 30')).toBe(true);

    // Prompt de escrita omite visualProfile de ilustração (mantendo-o intacto no banco) mas preserva personalidade!
    const prompt = buildNarrativeSystemPrompt({
      literaryProfile: db.getLiteraryProfile(user.id),
      contentLimits: db.getContentLimits(user.id),
      story: detail,
      characters: detail.characters,
      memories: detail.memories,
      timeline: detail.timeline,
      projects: detail.projects,
      subplots: detail.subplots,
    });
    expect(prompt).toContain('Sensível, reservada e corajosa');
    expect(prompt).not.toContain('casaco de lã vinho');

    // 4. Modo Cena Rápida (anexar flashback como nova versão) preserva versão anterior e memórias anteriores!
    const ch1 = db.createChapter(user.id, perfStory.id, {
      title: 'A Loja no Beco Diagonal',
      content: 'O sino da loja tocou quando o vento frio entrou pela fresta da porta.',
      povRole: 'protagonista_ela',
      povCharacterName: 'Morwenna',
      povPerson: 'primeira_pessoa',
    });
    const ch1Memory = db.addMemory(user.id, perfStory.id, {
      layer: 'criacao_original',
      category: 'acontecimento',
      title: 'Chegada ao Beco Diagonal',
      content: 'Morwenna entrou na loja sob chuva fina.',
      importance: 'media',
      sourceChapterVersionId: ch1.activeVersionId,
    });

    const appended = db.addChapterVersion(user.id, perfStory.id, ch1.id, {
      title: ch1.activeVersion.title,
      content: `${ch1.activeVersion.content}\n\nNaquela noite, o sonho trouxe de volta a voz dos meus avós.`,
      rewriteInstruction: 'Cena rápida adicionada: flashback e sonho',
      preservePreviousMemories: true,
    });
    expect(appended.versionCount).toBe(2);
    expect(appended.activeVersion.content).toContain('o sonho trouxe de volta');
    // Memória do capítulo original permanece 100% ativa!
    const activeMems = db.listMemories(user.id, perfStory.id);
    expect(activeMems.some((m) => m.id === ch1Memory.id)).toBe(true);

    // 5. Streaming ao vivo pelo barramento SSE de backgroundJobs + persistência de partialOutput
    const receivedEvents: string[] = [];
    const jobRes = enqueueChapterGenerationJob(
      db,
      user.id,
      perfStory.id,
      { generationMode: 'quick_scene', targetChapterId: ch1.id, userDirection: 'Flashback rápido' },
      {
        runner: async (tDb, tUser, tStory, _inp, opts) => {
          opts?.onProgress?.({
            stage: 'writing',
            stageLabel: 'Escrevendo cena ao vivo...',
            partialTitle: 'A Loja no Beco Diagonal',
            partialText: 'Primeiro parágrafo fluindo ao vivo...',
            wordCount: 5,
            mode: 'quick_scene',
          });
          await new Promise((r) => setTimeout(r, 20));
          const updated = tDb.addChapterVersion(tUser, tStory, ch1.id, {
            title: 'A Loja no Beco Diagonal',
            content: 'Texto original\n\nPrimeiro parágrafo fluindo ao vivo...',
            preservePreviousMemories: true,
          });
          return {
            chapter: updated,
            tokensUsed: 320,
            provider: 'gemini',
            model: 'gemini-3.8-flash',
            memoryAddedCount: 0,
          };
        },
      }
    );

    const unsub = subscribeToGenerationJob(jobRes.job.id, (ev) => {
      receivedEvents.push(`${ev.status}:${ev.progress.stage}:${ev.progress.wordCount}`);
    });
    await waitForBackgroundJob(jobRes.job.id);
    unsub();

    expect(receivedEvents.some((e) => e.startsWith('running:writing:5'))).toBe(true);
    expect(receivedEvents.some((e) => e.startsWith('completed:completed'))).toBe(true);

    // 6. Expiração automática de job travado há mais de 3 minutos
    const zombie = db.createGenerationJob(
      user.id,
      perfStory.id,
      'generate_chapter_99',
      'Job travado',
      null,
      { status: 'running' }
    );
    expect(db.expireStaleGenerationJobs(0)).toBeGreaterThanOrEqual(1);
    expect(db.getGenerationJob(user.id, zombie.id)?.status).toBe('failed');

    // 7. Modelos Gemini ativos e migração automática de modelos descontinuados (2.5-flash / 3.8-flash-lite)
    expect(normalizeGeminiTextModel('')).toBe('gemini-3.6-flash');
    expect(normalizeGeminiTextModel('gemini-2.5-pro')).toBe('gemini-3.6-flash');
    expect(normalizeGeminiTextModel('gemini-2.5-flash')).toBe('gemini-3.5-flash-lite');
    expect(normalizeGeminiTextModel('gemini-3.8-flash-lite')).toBe('gemini-3.5-flash-lite');
    expect(GEMINI_OVERLOAD_FALLBACKS).toContain('gemini-3.6-flash');
    expect(GEMINI_OVERLOAD_FALLBACKS).toContain('gemini-3.5-flash-lite');
    expect(GEMINI_OVERLOAD_FALLBACKS).not.toContain('gemini-2.5-flash');
    expect(GEMINI_OVERLOAD_FALLBACKS).not.toContain('gemini-3.8-flash-lite');
  });
});
