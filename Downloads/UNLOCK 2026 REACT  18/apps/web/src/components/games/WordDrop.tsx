import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Lesson, VocabularyItem } from '@unlock2026/shared';
import { useProgressStore } from '@/stores/progressStore';
import { SFX } from '@/utils/sounds';
import { getDisplayAnswer, matchAnswer } from '@/utils/matchAnswer';

interface Props { lesson: Lesson; onFinish: () => void; }

interface Block {
  id: number;
  word: VocabularyItem;
  y: number;
  x: number;
  speed: number;
}

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

const ANSWER_ZONE_OFFSET = 220;
const FLOOR_MARGIN = 60;
const FEEDBACK_DELAY_CORRECT = 800;
const FEEDBACK_DELAY_WRONG = 1200;

export function WordDropGame({ lesson, onFinish }: Props) {
  const navigate = useNavigate();
  const store = useProgressStore();
  const vocab = useMemo(() => shuffle(lesson.vocabulary || []), [lesson.id]);

  // Game State
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(5);
  const [combo, setCombo] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<number | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [answering, setAnswering] = useState(false);
  const [feedbackBlockId, setFeedbackBlockId] = useState<number | null>(null);
  const [feedbackResult, setFeedbackResult] = useState<'correct' | 'wrong' | null>(null);
  const [gameStarted, setGameStarted] = useState(false);
  const [selectedOptionIndex, setSelectedOptionIndex] = useState<number | null>(null);

  // Refs
  const arenaRef = useRef<HTMLDivElement>(null);
  const gameLoopRef = useRef<number | null>(null);
  const blockIdRef = useRef(0);
  const wordIndexRef = useRef(0);
  const lastSpawnRef = useRef(0);
  const blocksRef = useRef<Block[]>([]);

  const getArenaDimensions = useCallback(() => {
    if (!arenaRef.current) return { height: 450, width: 400 };
    return {
      height: arenaRef.current.offsetHeight,
      width: arenaRef.current.offsetWidth,
    };
  }, []);

  // Keep blocksRef in sync with blocks state
  useEffect(() => {
    blocksRef.current = blocks;
  }, [blocks]);

  // Auto-select block
  useEffect(() => {
    if (blocks.length === 0 || answering) {
      setSelectedBlockId(null);
      setOptions([]);
      return;
    }

    console.log('🎯 Auto-select effect running. Blocks:', blocks.length);

    const arena = getArenaDimensions();
    const floorY = arena.height - FLOOR_MARGIN;
    const answerZone = floorY - ANSWER_ZONE_OFFSET;

    console.log('📍 Arena:', arena, 'FloorY:', floorY, 'AnswerZone:', answerZone);
    console.log('📦 Block positions:', blocks.map(b => ({ id: b.id, y: b.y, word: b.word.pt })));

    const eligible = blocks.filter(b => b.y >= answerZone);
    let pick: Block | null = null;

    if (eligible.length > 0) {
      pick = eligible.reduce((a, b) => (a.y > b.y ? a : b));
      console.log('✅ Selected from eligible blocks:', pick.word.pt);
    } else if (blocks.length > 0) {
      pick = blocks.reduce((a, b) => (a.y > b.y ? a : b));
      console.log('🟡 Selected from all blocks:', pick.word.pt);
    }

    if (pick && pick.id !== selectedBlockId) {
      setSelectedBlockId(pick.id);
      const correct = getDisplayAnswer(pick.word.en);
      const wrongOptions = vocab
        .filter(w => w.en !== pick.word.en)
        .map(w => getDisplayAnswer(w.en))
        .filter((opt, idx, arr) => arr.indexOf(opt) === idx);

      const selected = shuffle(wrongOptions).slice(0, 2);
      const allOptions = shuffle([correct, ...selected]);
      console.log('🔤 Options:', allOptions);
      setOptions(allOptions);
    }
  }, [blocks, answering, vocab, getArenaDimensions]);

  // Keyboard Controls

  const handleAnswer = useCallback((answerText: string) => {
    if (selectedBlockId === null || blocks.length === 0 || answering) return;

    const block = blocks.find(b => b.id === selectedBlockId);
    if (!block) return;

    // Capture the block ID immediately to avoid stale closure in setTimeout
    const blockIdToRemove = selectedBlockId;

    const result = matchAnswer(answerText, block.word.en);
    const isCorrect = result.isCorrect;

    setAnswering(true);
    setFeedbackBlockId(selectedBlockId);
    setFeedbackResult(isCorrect ? 'correct' : 'wrong');

    if (isCorrect) {
      SFX.correct();

      const newCombo = combo + 1;
      const pts = 10 + combo * 5;

      setScore(s => s + pts);
      setCombo(newCombo);
      setCorrect(c => c + 1);

      if (newCombo > 0 && newCombo % 5 === 0) SFX.combo();
      if (newCombo % 10 === 0 && newCombo > 0) {
        setLives(l => Math.min(l + 1, 7));
      }

      store.trackWord({
        en: block.word.en,
        pt: block.word.pt,
        emoji: block.word.emoji || '📝',
        correct: true,
        responseTime: 0,
        context: 'word-drop',
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        lessonOrder: lesson.order,
        module: lesson.module,
      });

      setTimeout(() => {
        setBlocks(b => b.filter(bl => bl.id !== blockIdToRemove));
        setSelectedBlockId(null);
        setAnswering(false);
        setFeedbackBlockId(null);
        setFeedbackResult(null);
      }, FEEDBACK_DELAY_CORRECT);

    } else {
      SFX.wrong();
      setCombo(0);
      setWrong(w => w + 1);
      setLives(l => Math.max(0, l - 1));

      store.trackWord({
        en: block.word.en,
        pt: block.word.pt,
        emoji: block.word.emoji || '📝',
        correct: false,
        responseTime: 0,
        context: 'word-drop',
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        lessonOrder: lesson.order,
        module: lesson.module,
      });

      setTimeout(() => {
        setAnswering(false);
        setFeedbackBlockId(null);
        setFeedbackResult(null);
      }, FEEDBACK_DELAY_WRONG);
    }
  }, [selectedBlockId, blocks, answering, store, lesson, combo]);

  useEffect(() => {
    // Always attach the listener, but guard inside the handler
    const handleKeyPress = (e: KeyboardEvent) => {
      // Only process keyboard if game is active and not currently answering
      if (!gameStarted || gameOver || answering || options.length === 0) {
        return;
      }

      const key = e.key;

      // Number keys: 1, 2, 3 select and submit
      if (key === '1' || key === '2' || key === '3') {
        const index = parseInt(key) - 1;
        if (index < options.length) {
          e.preventDefault();
          handleAnswer(options[index]);
        }
      }

      // Arrow keys: cycle through options
      if (key === 'ArrowLeft' || key === 'ArrowUp') {
        e.preventDefault();
        // Move left (or wrap to right if at first)
        const current = selectedOptionIndex ?? -1;
        const prev = current <= 0 ? options.length - 1 : current - 1;
        setSelectedOptionIndex(prev);
      } else if (key === 'ArrowRight' || key === 'ArrowDown') {
        e.preventDefault();
        // Move right (or wrap to left if at last)
        const current = selectedOptionIndex ?? -1;
        const next = (current + 1) % options.length;
        setSelectedOptionIndex(next);
      }

      // Space or Enter: confirm selected option
      if ((key === ' ' || key === 'Enter') && selectedOptionIndex !== null && selectedOptionIndex < options.length) {
        e.preventDefault();
        handleAnswer(options[selectedOptionIndex]);
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [gameStarted, gameOver, answering, options, selectedOptionIndex, handleAnswer]);


  // Game Loop
  useEffect(() => {
    if (gameOver || !gameStarted) {
      return;
    }

    console.log('🟢 Game loop starting');
    let frameCount = 0;

    const gameLoop = () => {
      frameCount++;
      const now = Date.now();
      const arena = getArenaDimensions();
      const floorY = arena.height - FLOOR_MARGIN;

      // Read current blocks from ref (avoids stale closures)
      const currentBlocks = blocksRef.current;

      // --- All logic computed OUTSIDE the updater ---

      // Apply gravity
      let updated = currentBlocks.map(b => ({
        ...b,
        y: b.y + b.speed,
      }));

      // Remove blocks at floor (track how many fell for lives)
      let fellCount = 0;
      updated = updated.filter(b => {
        if (b.y >= floorY) {
          fellCount++;
          return false;
        }
        return true;
      });

      // Side effect: reduce lives for fallen blocks (OUTSIDE updater)
      if (fellCount > 0) {
        setLives(l => Math.max(0, l - fellCount));
      }

      // Difficulty scaling: speed up every 5 combos
      const difficultyLevel = Math.floor(combo / 5);
      const speedMultiplier = 1 + (difficultyLevel * 0.25); // +25% speed per difficulty level

      // Spawn logic: first 3 blocks in 5 seconds, then every 10 seconds
      if (lastSpawnRef.current === 0) {
        lastSpawnRef.current = now;
      }

      const timeSinceLastSpawn = now - lastSpawnRef.current;
      const totalBlocksSpawned = blockIdRef.current;

      let shouldSpawn = false;
      if (totalBlocksSpawned < 3) {
        // First 3 blocks: spawn every ~1667ms (5 seconds / 3), scaled by difficulty
        shouldSpawn = timeSinceLastSpawn >= (1667 / speedMultiplier);
      } else {
        // After 3 blocks: spawn every 10 seconds, scaled by difficulty
        shouldSpawn = timeSinceLastSpawn >= (10000 / speedMultiplier);
      }

      if (shouldSpawn && vocab.length > 0) {
        const word = vocab[wordIndexRef.current % vocab.length];
        wordIndexRef.current++;

        const x = Math.random() * (arena.width - 70);
        updated = [...updated, {
          id: blockIdRef.current++,
          word,
          y: -80,
          x,
          speed: (0.30 + Math.random() * 0.1) * speedMultiplier,
        }];
        lastSpawnRef.current = now;
      }

      // Pure state update — just set the computed result
      setBlocks(updated);

      gameLoopRef.current = requestAnimationFrame(gameLoop);
    };

    gameLoopRef.current = requestAnimationFrame(gameLoop);
    console.log('🎬 Game loop RAF scheduled');
    return () => {
      console.log(`⛔ Cleaning up game loop after ${frameCount} frames`);
      if (gameLoopRef.current !== null) {
        cancelAnimationFrame(gameLoopRef.current);
      }
    };
  }, [gameOver, gameStarted, vocab, getArenaDimensions]);

  // Game Over
  useEffect(() => {
    if (lives <= 0) {
      setGameOver(true);
    }
  }, [lives]);

  // Handle Answer


  const startGame = useCallback(() => {
    console.log('🎮 START clicked');
    console.log('Arena ref:', arenaRef.current);
    console.log('Arena dimensions:', getArenaDimensions());
    console.log('Vocab:', vocab.length, 'words');
    setGameStarted(true);
  }, [getArenaDimensions, vocab]);

  const goBack = useCallback(() => {
    navigate(-1);
  }, [navigate]);

  const restartGame = useCallback(() => {
    // Reset all game state
    setScore(0);
    setLives(5);
    setCombo(0);
    setCorrect(0);
    setWrong(0);
    setGameOver(false);
    setBlocks([]);
    setSelectedBlockId(null);
    setOptions([]);
    setAnswering(false);
    setFeedbackBlockId(null);
    setFeedbackResult(null);
    setGameStarted(false);
    setSelectedOptionIndex(null);

    // Reset refs
    blockIdRef.current = 0;
    wordIndexRef.current = 0;
    lastSpawnRef.current = 0;
    blocksRef.current = [];
  }, []);

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #0a1628 0%, #1a2a4a 50%, #0a1628 100%)',
      color: '#E8E8E8',
      fontFamily: 'Inter, sans-serif',
      padding: '20px',
    }}>
      <div style={{ maxWidth: '600px', margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <h1 style={{
            fontFamily: 'Orbitron, sans-serif',
            fontSize: '2rem',
            color: '#FFD700',
            textShadow: '0 0 30px rgba(255,215,0,0.5)',
            margin: 0,
          }}>
            🎮 WORD DROP
          </h1>
          <p style={{ fontSize: '0.9rem', color: '#8899aa', margin: '5px 0 0 0' }}>
            {lesson.title}
          </p>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '15px',
          marginBottom: '15px',
          padding: '12px',
          background: 'rgba(20,40,80,0.95)',
          border: '2px solid #CC4444',
          borderRadius: '8px',
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '0.65rem', color: '#00BFFF', textTransform: 'uppercase' }}>Score</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#FFD700' }}>{score}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '0.65rem', color: '#00BFFF', textTransform: 'uppercase' }}>Lives</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#FFD700' }}>
              {Array(Math.max(0, lives)).fill('❤️').join('')}
            </div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '0.65rem', color: '#00BFFF', textTransform: 'uppercase' }}>Combo</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#FFD700' }}>{combo}</div>
          </div>
        </div>

        <div style={{
          width: '100%',
          height: '8px',
          background: 'rgba(0,0,0,0.5)',
          border: '2px solid #CC4444',
          borderRadius: '4px',
          overflow: 'hidden',
          marginBottom: '15px',
        }}>
          <div
            style={{
              height: '100%',
              background: 'linear-gradient(90deg, #00BFFF, #00FF88)',
              width: `${correct > 0 ? Math.min(100, (correct / 30) * 100) : 0}%`,
              transition: 'width 0.3s',
            }}
          />
        </div>

        <div
          ref={arenaRef}
          style={{
            position: 'relative',
            width: '100%',
            height: '450px',
            border: '3px solid #CC4444',
            background: 'linear-gradient(180deg, rgba(10,22,40,0.6), rgba(20,40,80,0.4))',
            overflow: 'hidden',
            marginBottom: '20px',
            borderRadius: '10px',
          }}
        >
          {blocks.map(block => (
            <div
              key={block.id}
              style={{
                position: 'absolute',
                top: block.y,
                left: block.x,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <div
                style={{
                  width: '55px',
                  height: '55px',
                  background: 'linear-gradient(180deg, rgba(20,40,80,0.95), rgba(10,22,40,0.98))',
                  border: selectedBlockId === block.id ? '3px solid #FFD700' : '2px solid #00BFFF',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.3rem',
                  cursor: 'pointer',
                  boxShadow: selectedBlockId === block.id ? '0 0 20px rgba(255,215,0,0.8)' : 'none',
                  transition: 'all 0.2s',
                }}
              >
                {block.word.emoji || '📝'}
              </div>
              <div
                style={{
                  fontSize: '0.85rem',
                  color: '#FFD700',
                  background: 'rgba(10,22,40,0.95)',
                  border: '2px solid #FFD700',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  maxWidth: '140px',
                  textAlign: 'center',
                  fontWeight: 700,
                  fontFamily: 'Orbitron, sans-serif',
                }}
              >
                {block.word.pt}
              </div>
            </div>
          ))}
        </div>

        {selectedBlockId !== null && blocks.find(b => b.id === selectedBlockId) && (
          <div
            style={{
              background: 'rgba(20,40,80,0.95)',
              border: '2px solid #FFD700',
              borderRadius: '8px',
              padding: '15px',
              marginBottom: '15px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: '0.75rem', color: '#00BFFF', textTransform: 'uppercase', marginBottom: '8px' }}>
              📝 Tradução
            </div>
            <div
              style={{
                fontSize: '1.1rem',
                fontWeight: 700,
                color: '#FFD700',
                fontFamily: 'Orbitron, sans-serif',
                wordBreak: 'break-word',
              }}
            >
              {blocks.find(b => b.id === selectedBlockId)?.word.pt}
            </div>
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '8px',
            marginBottom: '15px',
          }}
        >
          {options.map((opt, i) => {
            const isSelected = selectedOptionIndex === i;
            return (
              <button
                key={i}
                disabled={answering}
                onClick={() => handleAnswer(opt)}
                style={{
                  padding: '12px 8px',
                  background: feedbackBlockId !== null && feedbackResult ?
                    (feedbackResult === 'correct' ? 'rgba(0,255,136,0.3)' : 'rgba(255,68,68,0.3)') :
                    isSelected ? 'rgba(0,255,136,0.2)' : 'linear-gradient(180deg, rgba(20,40,80,0.95), rgba(10,22,40,0.98))',
                  border: feedbackBlockId !== null && feedbackResult ?
                    (feedbackResult === 'correct' ? '2px solid #00FF88' : '2px solid #FF4444') :
                    isSelected ? '3px solid #00FF88' : '2px solid #00BFFF',
                  color: feedbackBlockId !== null && feedbackResult ?
                    (feedbackResult === 'correct' ? '#00FF88' : '#FF4444') :
                    isSelected ? '#00FF88' : '#E8E8E8',
                  fontFamily: 'Orbitron, sans-serif',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  cursor: answering ? 'not-allowed' : 'pointer',
                  borderRadius: '8px',
                  transition: 'all 0.2s',
                  opacity: answering ? 0.6 : 1,
                  boxShadow: isSelected ? '0 0 15px rgba(0,255,136,0.6)' : 'none',
                  transform: isSelected ? 'scale(1.05)' : 'scale(1)',
                }}
              >
                {opt}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={startGame}
            disabled={gameStarted}
            style={{
              flex: 1,
              padding: '12px',
              background: gameStarted ? 'rgba(100,100,100,0.5)' : 'linear-gradient(180deg, #FFE566, #FFD700)',
              color: '#000',
              fontFamily: 'Orbitron, sans-serif',
              fontWeight: 700,
              border: 'none',
              cursor: gameStarted ? 'not-allowed' : 'pointer',
              borderRadius: '8px',
              transition: 'all 0.2s',
            }}
          >
            {gameStarted ? '▶️ PLAYING' : 'INICIAR'}
          </button>
          <button
            onClick={goBack}
            style={{
              flex: 1,
              padding: '12px',
              background: 'linear-gradient(180deg, #9B6DFF, #6B4DBB)',
              color: '#fff',
              fontFamily: 'Orbitron, sans-serif',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              borderRadius: '8px',
              transition: 'all 0.2s',
            }}
          >
            MENU
          </button>
        </div>

        {gameOver && (
          <div
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(0,0,0,0.9)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
            }}
          >
            <div
              style={{
                background: 'linear-gradient(180deg, #1a2a4a, #0a1628)',
                border: '4px solid #FFD700',
                padding: '30px',
                maxWidth: '350px',
                textAlign: 'center',
                borderRadius: '15px',
              }}
            >
              <div style={{ fontSize: '3rem', marginBottom: '15px' }}>💀</div>
              <h2 style={{
                fontFamily: 'Orbitron, sans-serif',
                fontSize: '1.5rem',
                fontWeight: 900,
                color: '#FFD700',
                margin: '0 0 15px 0',
              }}>
                GAME OVER
              </h2>
              <div style={{
                background: 'rgba(0,0,0,0.4)',
                padding: '15px',
                marginBottom: '15px',
                borderRadius: '8px',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0' }}>
                  <span style={{ color: '#00BFFF' }}>Score</span>
                  <span style={{ color: '#FFD700', fontWeight: 700 }}>{score}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0' }}>
                  <span style={{ color: '#00BFFF' }}>Acertos</span>
                  <span style={{ color: '#FFD700', fontWeight: 700 }}>{correct}</span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  onClick={restartGame}
                  style={{
                    flex: 1,
                    padding: '12px',
                    background: 'linear-gradient(180deg, #00FF88, #00CC66)',
                    color: '#000',
                    fontFamily: 'Orbitron, sans-serif',
                    fontWeight: 700,
                    border: 'none',
                    cursor: 'pointer',
                    borderRadius: '8px',
                    transition: 'all 0.2s',
                  }}
                >
                  🔄 TENTAR NOVAMENTE
                </button>
                <button
                  onClick={() => navigate('/')}
                  style={{
                    flex: 1,
                    padding: '12px',
                    background: 'linear-gradient(180deg, #FFE566, #FFD700)',
                    color: '#000',
                    fontFamily: 'Orbitron, sans-serif',
                    fontWeight: 700,
                    border: 'none',
                    cursor: 'pointer',
                    borderRadius: '8px',
                    transition: 'all 0.2s',
                  }}
                >
                  MENU
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
