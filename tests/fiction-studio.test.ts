import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, afterAll } from 'vitest';
import JSZip from 'jszip';
import { FictionDatabase } from '../server/db/database.js';
import {
  auditContentSafety,
  buildNarrativeSystemPrompt,
  computeNextPovPlan,
  validateTimeSkip,
} from '../server/services/narrative/engine.js';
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

  it('Teste 13 — Alternância obrigatória de POV: Ela sempre em 1ª pessoa, Ele em 1ª ou 3ª, capítulos extras não quebram a sequência e reescrita preserva POV', () => {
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

    // 1. Cap 1: obrigatoriamente Protagonista (Ela) em 1ª pessoa (mesmo com story.pov = terceira_pessoa_limitada!)
    let detail = db.getStoryDetail(user.id, story.id)!;
    const plan1 = computeNextPovPlan(detail, detail.chapters, detail.characters);
    expect(plan1.nextRequiredRole).toBe('protagonista_ela');
    expect(plan1.effectiveRole).toBe('protagonista_ela');
    expect(plan1.effectivePerson).toBe('primeira_pessoa');
    expect(plan1.characterName).toBe('Arya');

    const ch1 = db.createChapter(user.id, story.id, {
      title: 'A Queda na Escadaria',
      content: 'Eu senti o degrau molhado escapar sob meus pés antes mesmo de conseguir gritar.',
      povRole: plan1.effectiveRole,
      povCharacterName: plan1.characterName,
      povPerson: plan1.effectivePerson,
    });

    // 2. Cap 2: obrigatoriamente Protagonista (Ele) em 3ª pessoa limitada (respeitando story.pov)
    detail = db.getStoryDetail(user.id, story.id)!;
    const plan2 = computeNextPovPlan(detail, detail.chapters, detail.characters);
    expect(plan2.nextRequiredRole).toBe('protagonista_ele');
    expect(plan2.effectiveRole).toBe('protagonista_ele');
    expect(plan2.effectivePerson).toBe('terceira_pessoa_limitada');
    expect(plan2.characterName).toBe('Daniel');

    // Trocar configuração de POV para 1ª pessoa altera o POV dele para 1ª pessoa (mantendo Ela em 1ª)
    db.updateStory(user.id, story.id, { pov: 'primeira_pessoa' });
    detail = db.getStoryDetail(user.id, story.id)!;
    const plan2FirstPerson = computeNextPovPlan(detail, detail.chapters, detail.characters);
    expect(plan2FirstPerson.effectiveRole).toBe('protagonista_ele');
    expect(plan2FirstPerson.effectivePerson).toBe('primeira_pessoa');

    // Volta para 3ª pessoa limitada e salva Cap 2 revisitando o mesmo acontecimento pelo olhar dele
    db.updateStory(user.id, story.id, { pov: 'terceira_pessoa_limitada' });
    db.createChapter(user.id, story.id, {
      title: 'O Segundo Antes do Silêncio',
      content: 'Daniel viu o corpo de Arya perder o equilíbrio e correu sem medir os degraus.',
      povRole: 'protagonista_ele',
      povCharacterName: 'Daniel',
      povPerson: 'terceira_pessoa_limitada',
      revisitsPreviousScene: true,
    });

    // 3. Próximo obrigatório agora é Ela — mas inserimos um Capítulo Extra do amigo Lucas!
    detail = db.getStoryDetail(user.id, story.id)!;
    const extraPlan = computeNextPovPlan(detail, detail.chapters, detail.characters, {
      extraPovCharacterName: 'Lucas',
      extraPovPerson: 'terceira_pessoa_limitada',
    });
    expect(extraPlan.isExtraChapter).toBe(true);
    expect(extraPlan.effectiveRole).toBe('extra');
    expect(extraPlan.nextRequiredRole).toBe('protagonista_ela');

    db.createChapter(user.id, story.id, {
      title: 'O Que Lucas Ouviu no Corredor',
      content: 'Lucas parou atrás da porta ao perceber que o acidente não fora por acaso.',
      povRole: 'extra',
      povCharacterName: 'Lucas',
      povPerson: 'terceira_pessoa_limitada',
      isExtraPov: true,
    });

    // 4. Após o capítulo extra, o próximo capítulo obrigatório CONTINUA sendo Ela (nunca substituído!)
    detail = db.getStoryDetail(user.id, story.id)!;
    const planAfterExtra = computeNextPovPlan(detail, detail.chapters, detail.characters);
    expect(planAfterExtra.nextRequiredRole).toBe('protagonista_ela');
    expect(planAfterExtra.effectiveRole).toBe('protagonista_ela');
    expect(planAfterExtra.effectivePerson).toBe('primeira_pessoa');
    expect(planAfterExtra.characterName).toBe('Arya');

    // 5. Verifica prompt do motor narrativo com regras de POV e cenas espelhadas
    const prompt = buildNarrativeSystemPrompt({
      literaryProfile: db.getLiteraryProfile(user.id),
      contentLimits: db.getContentLimits(user.id),
      story: detail,
      characters: detail.characters,
      memories: detail.memories,
      timeline: detail.timeline,
      projects: detail.projects,
      subplots: detail.subplots,
      povPlan: planAfterExtra,
    });
    expect(prompt).toContain('ALTERNÂNCIA DE PONTOS DE VISTA');
    expect(prompt).toContain('PRIMEIRA PESSOA ("eu")');
    expect(prompt).toContain('MESMO ACONTECIMENTO EM OUTRO OLHAR');

    // 6. Reescrever o Cap 1 preserva seu povRole, povPerson e povCharacterName
    const rewritten = db.addChapterVersion(user.id, story.id, ch1.id, {
      title: 'A Queda na Escadaria (Revisado)',
      content: 'Eu segurei o corrimão tarde demais quando o degrau molhado cedeu sob meus pés.',
      rewriteInstruction: 'Deixar a tensão inicial mais lenta.',
    });
    expect(rewritten.activeVersion.povRole).toBe('protagonista_ela');
    expect(rewritten.activeVersion.povPerson).toBe('primeira_pessoa');
    expect(rewritten.activeVersion.povCharacterName).toBe('Arya');

    // 7. Exportação limpa inclui subtítulo de POV sem vazar sugestões de IA
    const clean = buildCleanBookChapters(db.listChapters(user.id, story.id, true));
    expect(clean[0].povSubtitle).toBe('Arya');
    expect(clean[1].povSubtitle).toBe('Daniel');
    expect(clean[2].povSubtitle).toBe('Capítulo Extra · Lucas');
  });
});
