import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Lesson, VocabularyItem } from '@unlock2026/shared';
import { useProgressStore } from '@/stores/progressStore';
import { SFX } from '@/utils/sounds';
import { getDisplayAnswer } from '@/utils/matchAnswer';

interface Props { lesson: Lesson; onFinish: () => void; }

interface Block {
  id: number;
  word: VocabularyItem;
  y: number;       // pixel position (top)
  x: number;       // pixel position (left) — random within arena
  speed: number;   // px per frame (matching HTML version)
}

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

// ─── CONSTANTS (matching HTML version) ──────────────────────
const ANSWER_ZONE_OFFSET = 220;  // pixels above floor
const FLOOR_MARGIN = 60;         // same as HTML
const BLOCK_BOX_SIZE = 55;       // px — same as HTML .block-box
const BLOCK_TOTAL_HEIGHT = 90;   // box + hint + gap
const FEEDBACK_DELAY_CORRECT = 800;   // ms before removing correct block
const FEEDBACK_DELAY_WRONG = 1200;    // ms before re-enabling options

// ─── WAVE CONFIGURATION ──────────────────────────────
interface WaveConfig {
  wave: number;
  wordsPerWave: number;
  baseSpeed: number;
  maxBlocks: number;
  spawnInterval: number;
}

const WAVE_CONFIGS: WaveConfig[] = [
  { wave: 1, wordsPerWave: 5, baseSpeed: 0.30, maxBlocks: 3, spawnInterval: 1500 },
  { wave: 2, wordsPerWave: 6, baseSpeed: 0.45, maxBlocks: 4, spawnInterval: 1200 },
  { wave: 3, wordsPerWave: 7, baseSpeed: 0.60, maxBlocks: 5, spawnInterval: 1000 },
  { wave: 4, wordsPerWave: 8, baseSpeed: 0.75, maxBlocks: 6, spawnInterval: 800 },
  { wave: 5, wordsPerWave: 10, baseSpeed: 0.90, maxBlocks: 7, spawnInterval: 600 },
];

function getWaveConfig(waveNum: number): WaveConfig {
  if (waveNum <= WAVE_CONFIGS.length) {
    return WAVE_CONFIGS[waveNum - 1];
  }
  // Endless mode: cap at wave 5 difficulty
  return WAVE_CONFIGS[WAVE_CONFIGS.length - 1];
}

export function WordDropGame({ lesson, onFinish }: Props) {
  const navigate = useNavigate();
  const store = useProgressStore();
  const vocab = useMemo(() => lesson.vocabulary || [], [lesson.id]);
  const [gameKey, setGameKey] = useState(0);
  const words = useMemo(
    () => shuffle(vocab), // Use full vocabulary for endless wave mode
    [vocab, gameKey]
  );

  // Debug: Log vocabulary on mount and when it changes
  useEffect(() => {
    console.log('📚 [WordDrop] Lesson:', lesson.id, 'Vocab length:', vocab.length);
    if (vocab.length === 0) {
      console.error('❌ [WordDrop] No vocabulary loaded! Check lesson data.');
    }
  }, [lesson.id, vocab.length]);

  // ─── Game state ─────────────────────────────
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(5);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [victory, setVictory] = useState(false);
  const [paused, setPaused] = useState(false);
  const [shake, setShake] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [recordBeat, setRecordBeat] = useState(false);
  const [xpGained, setXpGained] = useState(0);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<number | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [answering, setAnswering] = useState(false); // lock during feedback animation
  const [feedbackBlockId, setFeedbackBlockId] = useState<number | null>(null);
  const [feedbackResult, setFeedbackResult] = useState<'correct' | 'wrong' | null>(null);
  const [showDebug, setShowDebug] = useState(false);

  // ─── Wave state ─────────────────────────────
  const [wave, setWave] = useState(1);
  const [wordsThisWave, setWordsThisWave] = useState(0);
  const [showWaveComplete, setShowWaveComplete] = useState(false);
  const [waveStats, setWaveStats] = useState({ correct: 0, wrong: 0, score: 0 });

  // ─── Difficulty state (HTML-matching) ───────
  const [diff, setDiff] = useState(0);
  const baseSpeedRef = useRef(0.30);
  const speedMultiplierRef = useRef(0.70);
  const spawnIntervalRef = useRef(1500);  // Increased spawn rate
  const maxBlocksRef = useRef(3);         // More blocks on screen

  // ─── Refs ───────────────────────────────────
  const startTimeRef = useRef(Date.now());
  const blockIdRef = useRef(0);
  const spawnTimerRef = useRef(0);
  const lastSpawnTimeRef = useRef(Date.now());
  const wordIndexRef = useRef(0);
  const gameLoopRef = useRef<number | null>(null);
  const arenaRef = useRef<HTMLDivElement>(null);
  const gameStartedRef = useRef(false);
  const waveRef = useRef(1);
  const spawnedThisWaveRef = useRef(0);

  // Refs that shadow state for use in game loop (avoid stale closures)
  const correctRef = useRef(0);
  const wrongRef = useRef(0);
  const scoreRef = useRef(0);
  const livesRef = useRef(5);
  const comboRef = useRef(0);
  const gameOverRef = useRef(false);

  useEffect(() => { correctRef.current = correct; }, [correct]);
  useEffect(() => { wrongRef.current = wrong; }, [wrong]);
  useEffect(() => { scoreRef.current = score; }, [score]);
  useEffect(() => { livesRef.current = lives; }, [lives]);
  useEffect(() => { comboRef.current = combo; }, [combo]);
  useEffect(() => { gameOverRef.current = gameOver; }, [gameOver]);
  useEffect(() => { waveRef.current = wave; }, [wave]);

  // ─── Tutorial ───────────────────────────────
  useEffect(() => {
    if (!store.hasTutorialSeen('word-drop')) setShowTutorial(true);
  }, []);

  // ─── Arena dimensions ───────────────────────
  const getArenaDimensions = useCallback(() => {
    if (!arenaRef.current) return { height: 450, width: 400 };
    return {
      height: arenaRef.current.offsetHeight,
      width: arenaRef.current.offsetWidth,
    };
  }, []);

  // ─── Apply wave configuration ────────────────────
  useEffect(() => {
    const config = getWaveConfig(wave);
    baseSpeedRef.current = config.baseSpeed;
    speedMultiplierRef.current = 0.70 + (wave - 1) * 0.15; // 0.70 → 1.30
    spawnIntervalRef.current = config.spawnInterval;
    maxBlocksRef.current = config.maxBlocks;
    setDiff((wave - 1) * 0.2); // Visual difficulty indicator
  }, [wave]);

  // ─── Spawn first block ──────────────────────
  useEffect(() => {
    console.log('🎮 [SPAWN_FIRST_BLOCK] Checking conditions:', { gameStarted: gameStartedRef.current, gameOver, paused, showTutorial, wordsLen: words.length });
    if (gameStartedRef.current || gameOver || paused || showTutorial || words.length === 0) return;

    console.log('🎮 [SPAWN_FIRST_BLOCK] Spawning first block!');
    gameStartedRef.current = true;

    if (words[0]) {
      const arena = getArenaDimensions();
      const x = Math.random() * (arena.width - 70);
      setBlocks([{
        id: blockIdRef.current++,
        word: words[0],
        y: -80,
        x,
        speed: baseSpeedRef.current + Math.random() * 0.05,
      }]);
      wordIndexRef.current = 1;
      lastSpawnTimeRef.current = Date.now();
      console.log('🎮 [SPAWN_FIRST_BLOCK] Set gameStartedRef=true, wordIndex=1, lastSpawnTime=' + lastSpawnTimeRef.current);
    }
  }, [words, gameOver, paused, showTutorial, getArenaDimensions]);

  // ─── MAIN GAME LOOP (requestAnimationFrame — matching HTML gameLoop) ────
  useEffect(() => {
    console.log('🎮 [GAME_LOOP_EFFECT] Setting up game loop. gameStarted:', gameStartedRef.current, 'gameOver:', gameOver, 'paused:', paused, 'tutorial:', showTutorial, 'words.length:', words.length);
    if (!gameStartedRef.current || gameOver || paused || showTutorial) {
      console.log('🎮 [GAME_LOOP_EFFECT] Early return - conditions not met');
      return;
    }

    let frameCount = 0;
    const gameLoop = () => {
      frameCount++;
      if (frameCount % 60 === 0) console.log('🎮 [GAME_LOOP] Frame', frameCount, 'wordIndex:', wordIndexRef.current, 'words.length:', words.length);
      if (gameOverRef.current) return;

      const arena = getArenaDimensions();
      const floorY = arena.height - FLOOR_MARGIN;
      const now = Date.now();

      setBlocks(prevBlocks => {
        // Update positions: block.y += block.speed * speedMultiplier (same as HTML)
        let updated = prevBlocks.map(b => ({
          ...b,
          y: b.y + b.speed * speedMultiplierRef.current,
        }));

        // Check floor hits
        const surviving: Block[] = [];
        let floorHitCount = 0;
        for (const b of updated) {
          if (b.y > floorY) {
            floorHitCount++;
          } else {
            surviving.push(b);
          }
        }
        updated = surviving;

        // Handle floor hit side effects (outside setBlocks pattern)
        if (floorHitCount > 0) {
          // We'll handle this via a ref+timeout to avoid setState in setState
          setTimeout(() => {
            setLives(l => {
              const nl = l - 1;
              if (nl <= 0) setGameOver(true);
              return nl;
            });
            setCombo(0);
            setWrong(w => w + floorHitCount);
            // Floor hits count as resolved words for wave progress
            setWordsThisWave(w => w + floorHitCount);
          }, 0);
        }

        // Spawn new blocks using timestamp (more reliable than counter)
        const timeSinceLastSpawn = now - lastSpawnTimeRef.current;
        const waveConfig = getWaveConfig(waveRef.current);
        const canSpawn = words.length > 0 && timeSinceLastSpawn >= spawnIntervalRef.current && updated.length < maxBlocksRef.current && spawnedThisWaveRef.current < waveConfig.wordsPerWave;

        if (frameCount % 60 === 0 || canSpawn) {
          console.log(`🎮 [SPAWN_CHECK] timeSince=${Math.round(timeSinceLastSpawn)}ms (need ${Math.round(spawnIntervalRef.current)}ms), blocks=${updated.length}/${Math.round(maxBlocksRef.current)}, spawned=${spawnedThisWaveRef.current}/${waveConfig.wordsPerWave}, canSpawn=${canSpawn}`);
        }

        if (canSpawn) {
          const word = words[wordIndexRef.current % words.length];
          const x = Math.random() * (arena.width - 70);
          updated.push({
            id: blockIdRef.current++,
            word,
            y: -80,
            x,
            speed: baseSpeedRef.current + Math.random() * (0.05 + diff * 0.20),
          });
          wordIndexRef.current++;
          spawnedThisWaveRef.current++;
          lastSpawnTimeRef.current = now;
          console.log(`🎮 [SPAWN_SUCCESS] Spawned block "${word.en}". spawned=${spawnedThisWaveRef.current}/${waveConfig.wordsPerWave}`);
        }

        return updated;
      });

      gameLoopRef.current = requestAnimationFrame(gameLoop);
    };

    gameLoopRef.current = requestAnimationFrame(gameLoop);
    console.log('🎮 [GAME_LOOP_EFFECT] Game loop started. Dependencies: gameOver=' + gameOver + ', paused=' + paused + ', showTutorial=' + showTutorial + ', words.length=' + words.length + ', diff=' + diff);
    return () => {
      console.log('🎮 [GAME_LOOP_EFFECT] Cleanup triggered - cancelling old game loop');
      if (gameLoopRef.current !== null) {
        cancelAnimationFrame(gameLoopRef.current);
        gameLoopRef.current = null;
      }
    };
  }, [gameOver, paused, showTutorial, words, getArenaDimensions, diff]);

  // ─── Wave completion detection ──────────────────
  useEffect(() => {
    if (gameOver || showWaveComplete) return;

    const config = getWaveConfig(wave);
    if (wordsThisWave >= config.wordsPerWave && blocks.length === 0) {
      setShowWaveComplete(true);
      SFX.victory();

      // After 2.5 seconds, start next wave
      setTimeout(() => {
        setWave(w => w + 1);
        setWordsThisWave(0);
        spawnedThisWaveRef.current = 0;
        setWaveStats({
          correct: correctRef.current,
          wrong: wrongRef.current,
          score: scoreRef.current,
        });
        setShowWaveComplete(false);
      }, 2500);
    }
  }, [wordsThisWave, blocks.length, gameOver, showWaveComplete, wave]);

  // ─── Auto-select block (matches HTML selectOldestBlock) ──
  useEffect(() => {
    if (blocks.length === 0 || answering) {
      if (blocks.length === 0) {
        setSelectedBlockId(null);
        setOptions([]);
      }
      return;
    }

    const arena = getArenaDimensions();
    const floorY = arena.height - FLOOR_MARGIN;
    const answerZone = floorY - ANSWER_ZONE_OFFSET;

    // Prefer blocks in answer zone; else pick lowest block
    const eligible = blocks.filter(b => b.y >= answerZone);
    let pick: Block | null = null;

    if (eligible.length > 0) {
      pick = eligible.reduce((a, b) => (a.y > b.y ? a : b));
    } else {
      pick = blocks.reduce((a, b) => (a.y > b.y ? a : b));
    }

    if (pick && selectedBlockId !== pick.id) {
      setSelectedBlockId(pick.id);
      // Generate 3 options (1 correct + 2 wrong, shuffled) — deduplicated
      const correctAns = getDisplayAnswer(pick.word.en);
      const uniqueWrong = [...new Set(
        vocab
          .map(v => getDisplayAnswer(v.en))
          .filter(ans => ans !== correctAns)
      )];
      const shuffledWrong = shuffle(uniqueWrong).slice(0, 2);
      // Fallback if vocab too small for 2 unique wrong options
      const fallbacks = ['I don\'t know', 'None of these', 'Not sure'];
      while (shuffledWrong.length < 2) {
        const fb = fallbacks[shuffledWrong.length];
        if (fb && !shuffledWrong.includes(fb)) shuffledWrong.push(fb);
        else break;
      }
      setOptions(shuffle([correctAns, ...shuffledWrong]));
    }
  }, [blocks, vocab, selectedBlockId, answering, getArenaDimensions]);

  // ─── Handle answer (matches HTML checkAnswer behavior) ──
  const handleAnswer = useCallback((answer: string) => {
    if (selectedBlockId === null || blocks.length === 0 || answering) return;
    const block = blocks.find(b => b.id === selectedBlockId);
    if (!block) return;

    const correctAnswer = getDisplayAnswer(block.word.en);
    const isCorrect = answer === correctAnswer;

    setAnswering(true);
    setFeedbackBlockId(selectedBlockId);
    setFeedbackResult(isCorrect ? 'correct' : 'wrong');

    if (isCorrect) {
      SFX.correct();
      const newCombo = comboRef.current + 1;
      const pts = 10 + comboRef.current * 5;
      setScore(s => s + pts);
      setCombo(newCombo);
      setMaxCombo(m => Math.max(m, newCombo));
      setCorrect(c => c + 1);
      setWordsThisWave(w => w + 1);
      if (newCombo > 0 && newCombo % 5 === 0) SFX.combo();
      if (newCombo % 10 === 0 && newCombo > 0) {
        setLives(l => Math.min(l + 1, 7));
      }
      store.trackWord({
        en: block.word.en, pt: block.word.pt,
        emoji: block.word.emoji || '📝', correct: true,
        responseTime: 0, context: 'word-drop',
        lessonId: lesson.id, lessonTitle: lesson.title,
        lessonOrder: lesson.order, module: lesson.module,
      });

      // HTML delays 800ms, then removes block and selects next
      setTimeout(() => {
        setBlocks(b => b.filter(bl => bl.id !== selectedBlockId));
        setSelectedBlockId(null);
        setAnswering(false);
        setFeedbackBlockId(null);
        setFeedbackResult(null);
      }, FEEDBACK_DELAY_CORRECT);

    } else {
      SFX.wrong();
      setShake(true);
      setTimeout(() => setShake(false), 500);
      setLives(l => {
        const nl = l - 1;
        if (nl <= 0) {
          setGameOver(true);
          SFX.gameover();
        }
        return nl;
      });
      setCombo(0);
      setWrong(w => w + 1);
      store.trackWord({
        en: block.word.en, pt: block.word.pt,
        emoji: block.word.emoji || '📝', correct: false,
        responseTime: 0, context: 'word-drop',
        lessonId: lesson.id, lessonTitle: lesson.title,
        lessonOrder: lesson.order, module: lesson.module,
      });

      // HTML delays 1200ms, then re-enables options (doesn't remove block!)
      setTimeout(() => {
        setAnswering(false);
        setFeedbackBlockId(null);
        setFeedbackResult(null);
      }, FEEDBACK_DELAY_WRONG);
    }
  }, [selectedBlockId, blocks, answering, store, lesson]);

  // ─── Reset ──────────────────────────────────
  const resetGame = useCallback(() => {
    setScore(0); setLives(5); setCombo(0); setMaxCombo(0);
    setCorrect(0); setWrong(0); setGameOver(false); setVictory(false);
    setBlocks([]); setSelectedBlockId(null); setOptions([]);
    setDiff(0); setAnswering(false);
    setFeedbackBlockId(null); setFeedbackResult(null);
    setWave(1); setWordsThisWave(0); setShowWaveComplete(false);
    setWaveStats({ correct: 0, wrong: 0, score: 0 });
    blockIdRef.current = 0; spawnTimerRef.current = 0;
    lastSpawnTimeRef.current = Date.now();
    wordIndexRef.current = 0; gameStartedRef.current = false;
    waveRef.current = 1; spawnedThisWaveRef.current = 0;
    startTimeRef.current = Date.now();
    correctRef.current = 0; wrongRef.current = 0;
    scoreRef.current = 0; livesRef.current = 5;
    comboRef.current = 0; gameOverRef.current = false;
    baseSpeedRef.current = 0.30; speedMultiplierRef.current = 0.70;
    spawnIntervalRef.current = 1500; maxBlocksRef.current = 3;
    setGameKey(k => k + 1);
  }, []);

  const bestScore = store.getBestScore(lesson.id, 'word-drop');

  // ─── Tutorial screen ────────────────────────
  if (showTutorial) {
    return (
      <div className="game-modal">
        <div className="game-modal-box">
          <div className="game-modal-icon">🎮</div>
          <div className="game-modal-title">COMO JOGAR</div>
          <div style={{ textAlign: 'left', padding: '0 10px', lineHeight: 1.8, fontSize: '0.9rem' }}>
            <p>1️⃣ Palavras caem do céu! 🎯</p>
            <p>2️⃣ A palavra mais perto do chão fica em destaque</p>
            <p>3️⃣ Escolha a tradução certa antes que chegue no chão!</p>
          </div>
          <button
            className="game-modal-btn primary"
            onClick={() => { setShowTutorial(false); store.markTutorialSeen('word-drop'); }}
          >
            COMEÇAR! 🚀
          </button>
        </div>
      </div>
    );
  }

  // ─── Wave Complete screen ────────────────────
  if (showWaveComplete) {
    const config = getWaveConfig(wave);
    const waveCorrect = correct - waveStats.correct;
    const waveWrong = wrong - waveStats.wrong;
    const waveScore = score - waveStats.score;
    const waveAcc = waveCorrect + waveWrong > 0
      ? Math.round((waveCorrect / (waveCorrect + waveWrong)) * 100)
      : 0;

    return (
      <div className="game-modal">
        <div className="game-modal-box">
          <div className="game-modal-icon">🎉</div>
          <div className="game-modal-title">WAVE {wave} COMPLETE!</div>
          <div className="game-modal-stats">
            <div className="game-modal-stat">
              <span className="k">Words</span>
              <span className="v">{config.wordsPerWave}/{config.wordsPerWave}</span>
            </div>
            <div className="game-modal-stat">
              <span className="k">Wave Score</span>
              <span className="v">{waveScore}</span>
            </div>
            <div className="game-modal-stat">
              <span className="k">Accuracy</span>
              <span className="v">{waveAcc}%</span>
            </div>
            <div className="game-modal-stat">
              <span className="k">Combo</span>
              <span className="v">{maxCombo}x</span>
            </div>
          </div>
          <div style={{ fontSize: '1.2rem', marginTop: '15px', color: '#FFD700', fontWeight: 'bold' }}>
            🚀 WAVE {wave + 1} STARTING...
          </div>
        </div>
      </div>
    );
  }

  // ─── Game Over screen ───────────────────────
  if (gameOver) {
    const total = correct + wrong;
    const acc = total > 0 ? Math.round((correct / total) * 100) : 0;
    return (
      <div className="game-modal">
        <div className="game-modal-box">
          {recordBeat && <div className="game-record-alert">🏆 NOVO RECORDE!</div>}
          <div className="game-modal-icon">{victory ? '🏆' : '💀'}</div>
          <div className="game-modal-title">{victory ? 'PARABÉNS!' : 'GAME OVER!'}</div>
          <div className="game-modal-stats">
            {([
              ['Score', score],
              ['Acertos', `${correct}/${total}`],
              ['Precisão', `${acc}%`],
              ['Max Combo', `${maxCombo}x`],
            ] as [string, string | number][]).map(([k, v]) => (
              <div className="game-modal-stat" key={k}>
                <span className="k">{k}</span><span className="v">{v}</span>
              </div>
            ))}
          </div>
          <div className="game-xp-gained">+{xpGained} XP ⚡</div>
          <button className="game-modal-btn primary" onClick={resetGame}>🔄 Jogar de Novo</button>
          <button className="game-modal-btn secondary" onClick={() => navigate(`/game/select/${lesson.id}`)}>🎯 Outros Jogos</button>
          <button className="game-modal-btn secondary" onClick={() => navigate('/')}>📚 Menu</button>
        </div>
      </div>
    );
  }

  // ─── Render ─────────────────────────────────
  const recordPct = bestScore > 0 ? Math.min((score / bestScore) * 100, 100) : 0;

  return (
    <div className="game-page">
      <button className="game-pause-btn" onClick={() => setPaused(!paused)}>
        {paused ? '▶️' : '⏸️'}
      </button>

      <button
        className="game-pause-btn"
        style={{ right: '50px' }}
        onClick={() => setShowDebug(!showDebug)}
      >
        🐛
      </button>

      {showDebug && (
        <div style={{
          position: 'fixed', top: '60px', right: '10px', width: '320px',
          background: 'rgba(0,0,0,0.95)', border: '2px solid #CC4444',
          padding: '12px', borderRadius: '8px', fontSize: '11px',
          color: '#0F0', fontFamily: 'monospace', zIndex: 1000,
          maxHeight: '90vh', overflowY: 'auto'
        }}>
          <div style={{ marginBottom: '8px', borderBottom: '1px solid #0F0', paddingBottom: '8px' }}>
            <strong>⚙️ WORD DROP DEBUG</strong>
          </div>

          {/* ─── WAVE INFO ─── */}
          <div style={{ marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid #0F0' }}>
            <div style={{ marginBottom: '4px', color: '#FFF', fontWeight: 'bold' }}>📊 WAVE INFO</div>
            <div style={{ marginBottom: '3px' }}>
              Current Wave: <strong>#{wave}</strong>
            </div>
            <div style={{ marginBottom: '3px' }}>
              Words this wave: <strong>{wordsThisWave}/{getWaveConfig(wave).wordsPerWave}</strong>
            </div>
            <div style={{ marginBottom: '3px' }}>
              Total words spawned: <strong>{wordIndexRef.current}/{words.length}</strong>
            </div>
            <div style={{ marginBottom: '3px' }}>
              Total progress: <strong>{Math.round((wordIndexRef.current / words.length) * 100)}%</strong>
            </div>
            <div style={{ marginBottom: '3px', background: 'rgba(0,255,0,0.2)', padding: '2px 4px', borderRadius: '3px' }}>
              Blocks on screen: <strong>{blocks.length}/{Math.round(maxBlocksRef.current)}</strong>
            </div>
            <div style={{ marginBottom: '3px' }}>
              Spawn timer: <strong>{Math.round(spawnTimerRef.current)}ms</strong> / <strong>{Math.round(spawnIntervalRef.current)}ms</strong>
            </div>
            <div style={{
              width: '100%', height: '6px', background: 'rgba(0,0,0,0.5)',
              borderRadius: '2px', marginTop: '4px', overflow: 'hidden'
            }}>
              <div style={{
                height: '100%', width: `${Math.min((spawnTimerRef.current / spawnIntervalRef.current) * 100, 100)}%`,
                background: '#0F0', transition: 'width 0.1s'
              }} />
            </div>
          </div>

          {/* ─── GAME STATE ─── */}
          <div style={{ marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid #0F0' }}>
            <div style={{ marginBottom: '4px', color: '#FFF', fontWeight: 'bold' }}>🎮 GAME STATE</div>
            <div style={{ marginBottom: '3px' }}>
              Base speed: <strong>{baseSpeedRef.current.toFixed(3)}</strong>
            </div>
            <div style={{ marginBottom: '3px' }}>
              Speed mult: <strong>{speedMultiplierRef.current.toFixed(3)}</strong>
            </div>
            <div style={{ marginBottom: '3px' }}>
              Difficulty: <strong>{(diff * 100).toFixed(1)}%</strong>
            </div>
          </div>

          {/* ─── SPAWN SETTINGS ─── */}
          <div style={{ marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid #0F0' }}>
            <div style={{ marginBottom: '6px', color: '#FFF', fontWeight: 'bold' }}>⚡ SPAWN SETTINGS</div>

            <div style={{ marginBottom: '8px' }}>
              <div style={{ marginBottom: '2px', color: '#FF0' }}>Spawn Interval: {Math.round(spawnIntervalRef.current)}ms</div>
              <input
                type="range"
                min="500"
                max="5000"
                step="100"
                value={Math.round(spawnIntervalRef.current)}
                onChange={(e) => {
                  spawnIntervalRef.current = parseInt(e.target.value);
                  // Force re-render
                  setDiff(d => d);
                }}
                style={{ width: '100%', cursor: 'pointer' }}
              />
              <div style={{ fontSize: '9px', color: '#888' }}>Lower = faster spawning</div>
            </div>

            <div style={{ marginBottom: '8px' }}>
              <div style={{ marginBottom: '2px', color: '#FF0' }}>Max Blocks: {Math.round(maxBlocksRef.current)}</div>
              <input
                type="range"
                min="1"
                max="10"
                step="1"
                value={Math.round(maxBlocksRef.current)}
                onChange={(e) => {
                  maxBlocksRef.current = parseInt(e.target.value);
                  setDiff(d => d);
                }}
                style={{ width: '100%', cursor: 'pointer' }}
              />
              <div style={{ fontSize: '9px', color: '#888' }}>Max blocks on screen</div>
            </div>

            <div style={{ marginBottom: '8px' }}>
              <div style={{ marginBottom: '2px', color: '#FF0' }}>Base Speed: {baseSpeedRef.current.toFixed(3)}</div>
              <input
                type="range"
                min="0.1"
                max="2"
                step="0.1"
                value={baseSpeedRef.current}
                onChange={(e) => {
                  baseSpeedRef.current = parseFloat(e.target.value);
                  setDiff(d => d);
                }}
                style={{ width: '100%', cursor: 'pointer' }}
              />
              <div style={{ fontSize: '9px', color: '#888' }}>Px per frame</div>
            </div>
          </div>

          {/* ─── CONTROLS ─── */}
          <div>
            <div style={{ marginBottom: '6px', color: '#FFF', fontWeight: 'bold' }}>🎛️ CONTROLS</div>
            <button
              onClick={() => {
                if (spawnedThisWaveRef.current < getWaveConfig(wave).wordsPerWave && blocks.length < maxBlocksRef.current) {
                  const arena = getArenaDimensions();
                  const word = words[wordIndexRef.current % words.length];
                  const x = Math.random() * (arena.width - 70);
                  setBlocks(b => [...b, {
                    id: blockIdRef.current++,
                    word,
                    y: -80,
                    x,
                    speed: baseSpeedRef.current + Math.random() * 0.05,
                  }]);
                  wordIndexRef.current++;
                  spawnedThisWaveRef.current++;
                  spawnTimerRef.current = 0;
                }
              }}
              style={{
                width: '100%', padding: '6px', marginBottom: '4px',
                background: '#0F0', color: '#000', border: 'none',
                borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold',
                fontSize: '11px'
              }}
            >
              📦 Spawn Block Now
            </button>

            <button
              onClick={() => {
                spawnTimerRef.current = spawnIntervalRef.current;
                setDiff(d => d);
              }}
              style={{
                width: '100%', padding: '6px', marginBottom: '4px',
                background: '#FF0', color: '#000', border: 'none',
                borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold',
                fontSize: '11px'
              }}
            >
              ⚡ Force Spawn Ready
            </button>

            <button
              onClick={() => {
                setBlocks([]);
                setSelectedBlockId(null);
                setOptions([]);
              }}
              style={{
                width: '100%', padding: '6px',
                background: '#F00', color: '#FFF', border: 'none',
                borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold',
                fontSize: '11px'
              }}
            >
              🗑️ Clear All Blocks
            </button>
          </div>
        </div>
      )}

      {paused && (
        <div className="game-modal">
          <div className="game-modal-box">
            <div className="game-modal-icon">⏸️</div>
            <div className="game-modal-title">PAUSADO</div>
            <div className="game-modal-stats">
              <div className="game-modal-stat">
                <span className="k">Score</span><span className="v">{score}</span>
              </div>
              <div className="game-modal-stat">
                <span className="k">Vidas</span><span className="v">{'❤️'.repeat(Math.max(lives, 0))}</span>
              </div>
              <div className="game-modal-stat">
                <span className="k">Combo</span><span className="v">{combo}x</span>
              </div>
            </div>
            <button className="game-modal-btn primary" onClick={() => setPaused(false)}>▶️ Continuar</button>
            <button className="game-modal-btn secondary" onClick={() => navigate('/')}>📚 Sair</button>
          </div>
        </div>
      )}

      <div className="game-title-bar"><h1>🔴 WORD DROP - WAVE {wave}</h1></div>

      <div className="game-hud">
        {[
          { l: 'WAVE', v: `${wave}` },
          { l: 'SCORE', v: score.toString() },
          { l: 'VIDAS', v: '❤️'.repeat(Math.max(lives, 0)) },
          { l: 'COMBO', v: `${combo}x` },
          { l: 'PROGRESSO', v: `${wordsThisWave}/${getWaveConfig(wave).wordsPerWave}` },
        ].map(h => (
          <div className="hud-item" key={h.l}>
            <div className="hud-label">{h.l}</div>
            <div className="hud-value">{h.v}</div>
          </div>
        ))}
      </div>

      {bestScore > 0 && (
        <div className="game-record-bar">
          <div className="game-record-fill" style={{ width: `${recordPct}%` }} />
          <div className="game-record-text">Recorde: {bestScore}</div>
        </div>
      )}

      {/* ARENA — matching HTML's 450px height */}
      <div className={`word-drop-arena ${shake ? 'shake' : ''}`} ref={arenaRef}>
        {blocks.map(block => {
          const isSelected = selectedBlockId === block.id;
          const isFeedback = feedbackBlockId === block.id;
          let blockClass = 'wd-block';
          if (isSelected) blockClass += ' selected';
          if (isFeedback && feedbackResult === 'correct') blockClass += ' fb-correct';
          if (isFeedback && feedbackResult === 'wrong') blockClass += ' fb-wrong';

          return (
            <div
              key={block.id}
              className={blockClass}
              style={{
                left: `${block.x}px`,
                top: `${block.y}px`,
              }}
            >
              {isSelected && <div className="wd-active-badge">👆 ATIVO</div>}
              {isSelected && <div className="wd-aura" />}
              <div className="wd-box">{block.word.emoji || '📦'}</div>
              <div className="wd-hint">{block.word.pt.toUpperCase()}</div>
            </div>
          );
        })}
      </div>

      {/* Current word prompt */}
      <div className="game-prompt-box">
        <div className="game-prompt-label">🇧🇷 Traduza para inglês:</div>
        <div className="game-prompt-text">
          {selectedBlockId !== null && blocks.find(b => b.id === selectedBlockId)
            ? blocks.find(b => b.id === selectedBlockId)!.word.pt
            : 'Selecione um bloco...'}
        </div>
      </div>

      {/* Options */}
      <div className="game-options">
        {options.map((opt, i) => {
          const correctAnswer = selectedBlockId !== null
            ? getDisplayAnswer(blocks.find(b => b.id === selectedBlockId)?.word.en || '')
            : '';
          let btnClass = 'game-opt-btn';
          if (answering && feedbackResult === 'correct' && opt === correctAnswer) {
            btnClass += ' correct';
          }
          if (answering && feedbackResult === 'wrong' && opt !== correctAnswer) {
            // Mark clicked wrong button (we don't track which was clicked, so mark all non-correct as potentially wrong)
          }
          return (
            <button
              key={`${selectedBlockId}-${i}`}
              className={btnClass}
              onClick={() => handleAnswer(opt)}
              disabled={answering || selectedBlockId === null}
            >
              <span className="opt-key">{i + 1}</span>{opt}
            </button>
          );
        })}
      </div>

      {/* Progress bar */}
      <div style={{
        width: '100%', height: '6px', background: 'rgba(0,0,0,0.5)',
        border: '1px solid #CC4444', borderRadius: '3px', marginTop: '10px', overflow: 'hidden',
      }}>
        <div style={{
          height: '100%', width: `${words.length > 0 ? (correct / words.length) * 100 : 0}%`,
          background: 'linear-gradient(90deg, var(--cyan), var(--green))',
          transition: 'width 0.3s',
        }} />
      </div>
    </div>
  );
}
