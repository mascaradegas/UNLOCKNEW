import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Lesson } from '@unlock2026/shared';
import { useProgressStore } from '@/stores/progressStore';
import { SFX } from '@/utils/sounds';
import { getDisplayAnswer } from '@/utils/matchAnswer';

interface Props { lesson: Lesson; onFinish: () => void; }

function shuffle<T>(a: T[]): T[] { const b=[...a]; for(let i=b.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]];} return b; }

export function WordMatchGame({ lesson, onFinish }: Props) {
  const navigate = useNavigate();
  const store = useProgressStore();
  const vocab = lesson.vocabulary || [];
  const [gameKey, setGameKey] = useState(0);
  const [usedVocab, setUsedVocab] = useState<Set<string>>(new Set());

  // Only show 5 phrases at a time, pull from unused vocabulary
  const pairs = useMemo(() => {
    const available = vocab.filter(v => !usedVocab.has(v.en));
    const shuffled = shuffle(available);
    return shuffled.slice(0, 5); // Limit to 5 pairs
  }, [vocab, usedVocab, gameKey]);

  const leftItems = useMemo(() => shuffle(pairs.map(p => ({ text: p.pt, id: p.en, emoji: p.emoji, pt: p.pt }))), [pairs]);
  const rightItems = useMemo(() => {
    // Deduplicate by display answer to avoid showing duplicate phrases
    const seenAnswers = new Map<string, string>(); // displayAnswer -> originalEn
    const unique = pairs.filter(p => {
      const display = getDisplayAnswer(p.en);
      if (seenAnswers.has(display)) return false; // Skip if we've seen this display answer
      seenAnswers.set(display, p.en);
      return true;
    });
    return shuffle(unique.map(p => ({ text: getDisplayAnswer(p.en), id: p.en })));
  }, [pairs]);
  const startTime = useRef(Date.now());
  const answerStart = useRef(Date.now());
  const bestScore = store.getBestScore(lesson.id, 'word-match');

  const [selectedPt, setSelectedPt] = useState<string|null>(null);
  const [selectedEnId, setSelectedEnId] = useState<string|null>(null);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [wrongPair, setWrongPair] = useState<[string,string]|null>(null);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [combo, setCombo] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [timer, setTimer] = useState(45); // More time per wave
  const [paused, setPaused] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [xpGained, setXpGained] = useState(0);
  const [recordBeat, setRecordBeat] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [waveCount, setWaveCount] = useState(1);

  // Visual effects
  interface Particle { id: number; emoji: string; x: number; y: number; tx: number; ty: number; color: string; }
  interface ScorePopup { id: number; text: string; x: number; y: number; color: string; }
  const [particles, setParticles] = useState<Particle[]>([]);
  const [scorePopups, setScorePopups] = useState<ScorePopup[]>([]);
  const [screenShaking, setScreenShaking] = useState(false);
  const [showWaveTransition, setShowWaveTransition] = useState(false);
  const [waveToShow, setWaveToShow] = useState<number | null>(null);
  const [comboMilestone, setComboMilestone] = useState<number | null>(null);
  const particleIdRef = useRef(0);
  const popupIdRef = useRef(0);

  const finishedRef = useRef(false);
  const finishGameRef = useRef<(won: boolean) => void>(() => {});

  useEffect(() => { if (!store.hasTutorialSeen('word-match')) setShowTutorial(true); }, []);

  // Spawn particles on match/wrong
  const spawnParticles = useCallback((x: number, y: number, emoji: string, color: string) => {
    const newParticles: Particle[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const distance = 60 + Math.random() * 40;
      const tx = Math.cos(angle) * distance;
      const ty = Math.sin(angle) * distance + Math.random() * 40;
      newParticles.push({
        id: particleIdRef.current++,
        emoji: emoji || '✨',
        x, y, tx, ty, color,
      });
    }
    setParticles(p => [...p, ...newParticles]);
    setTimeout(() => {
      setParticles(p => p.filter(pp => !newParticles.some(np => np.id === pp.id)));
    }, 800);
  }, []);

  // Spawn score popup
  const spawnScorePopup = useCallback((x: number, y: number, points: number, color: string) => {
    const popup: ScorePopup = {
      id: popupIdRef.current++,
      text: `+${points}`,
      x, y, color,
    };
    setScorePopups(p => [...p, popup]);
    setTimeout(() => {
      setScorePopups(p => p.filter(pp => pp.id !== popup.id));
    }, 1000);
  }, []);

  // Timer - uses ref to avoid stale closure
  useEffect(() => {
    if (gameOver || paused || showTutorial) return;
    const iv = setInterval(() => {
      setTimer(t => {
        if (t <= 0.1) { if (!finishedRef.current) finishGameRef.current(false); return 0; }
        return t - 0.1;
      });
    }, 100);
    return () => clearInterval(iv);
  }, [gameOver, paused, showTutorial]);

  const finishGame = useCallback((won: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const duration = Math.round((Date.now() - startTime.current) / 1000);
    const totalAttempts = correctCount + wrongCount;
    const acc = totalAttempts > 0 ? Math.round((correctCount / totalAttempts) * 100) : 0;
    // completeGame already calls addXP, updateStreak, checkAchievements internally
    const result = store.completeGame(lesson.id, 'word-match', score, rightItems.length * 10);
    store.logSession({
      type: 'word-match',
      lessonId: lesson.id,
      score,
      accuracy: acc,
      duration,
      wordsAttempted: totalAttempts,
      waves: waveCount,
      correct: correctCount,
      wrong: wrongCount,
    });
    setXpGained(50 + (result.isPerfect ? 100 : 0));
    setRecordBeat(result.isNewBest);
    setGameOver(true);
    if (won) SFX.victory(); else SFX.gameover();
  }, [correctCount, wrongCount, score, store, lesson, rightItems.length, waveCount]);

  // Keep ref in sync
  useEffect(() => { finishGameRef.current = finishGame; }, [finishGame]);

  // Check match when both selected
  useEffect(() => {
    if (!selectedPt || !selectedEnId) return;
    const ptItem = leftItems.find(l => l.text === selectedPt);
    const enItem = rightItems.find(r => r.id === selectedEnId);

    // Match by comparing display answers (handles phrases with multiple options)
    let isMatch = false;
    let matchedPair = null;

    if (ptItem && enItem) {
      // Get the original vocabulary pair for the pt item
      const pair = pairs.find(p => p.en === ptItem.id);
      if (pair && getDisplayAnswer(pair.en) === enItem.text) {
        isMatch = true;
        matchedPair = pair;
      }
    }

    if (isMatch && matchedPair) {
      // Correct match
      SFX.match();
      const points = 10 + combo * 5;
      setMatched(m => new Set([...m, selectedEnId]));
      setScore(s => s + points);
      const newCombo = combo + 1;
      setCombo(c => c + 1);
      setCorrectCount(c => c + 1);

      // Visual effects for correct match
      spawnParticles(window.innerWidth / 2, window.innerHeight / 2, '✨', 'var(--green)');
      spawnScorePopup(window.innerWidth / 2, window.innerHeight / 2 + 50, points, 'var(--green)');

      // Combo milestone effects (5x, 10x, 15x, 20x)
      if ((newCombo === 5 || newCombo === 10 || newCombo === 15 || newCombo === 20) && comboMilestone !== newCombo) {
        setComboMilestone(newCombo);
        setTimeout(() => setComboMilestone(null), 600);
      }
      // Track word
      store.trackWord({
        en: matchedPair.en, pt: matchedPair.pt, emoji: matchedPair.emoji || '📝', correct: true,
        responseTime: Date.now() - answerStart.current, context: 'word-match',
        lessonId: lesson.id, lessonTitle: lesson.title, lessonOrder: lesson.order, module: lesson.module,
      });
      setSelectedPt(null); setSelectedEnId(null);
      answerStart.current = Date.now();
    } else if (ptItem && enItem) {
      // Wrong match
      SFX.wrong();
      setWrongPair([selectedPt, enItem.text]);
      setLives(l => l - 1);
      setCombo(0);
      setWrongCount(w => w + 1);

      // Visual effects for wrong match
      spawnParticles(window.innerWidth / 2, window.innerHeight / 2, '💥', 'var(--red)');
      spawnScorePopup(window.innerWidth / 2, window.innerHeight / 2 + 50, -5, 'var(--red)');
      setScreenShaking(true);
      setTimeout(() => setScreenShaking(false), 400);
      // Track as wrong for pt item
      const pair = pairs.find(p => p.en === ptItem.id);
      if (pair) store.trackWord({
        en: pair.en, pt: pair.pt, emoji: pair.emoji || '📝', correct: false,
        responseTime: Date.now() - answerStart.current, context: 'word-match',
        lessonId: lesson.id, lessonTitle: lesson.title, lessonOrder: lesson.order, module: lesson.module,
      });
      setTimeout(() => {
        setWrongPair(null); setSelectedPt(null); setSelectedEnId(null);
        answerStart.current = Date.now();
        if (lives <= 1 && !finishedRef.current) finishGameRef.current(false);
      }, 600);
    }
  }, [selectedPt, selectedEnId]);

  // Wave check: when all current pairs matched, load next wave OR finish if no more vocab
  useEffect(() => {
    if (matched.size === rightItems.length && rightItems.length > 0 && !finishedRef.current) {
      // Check if there are more words to load
      const remaining = vocab.filter(v => !usedVocab.has(v.en) && !rightItems.some(r => r.id === v.en));

      if (remaining.length === 0) {
        // No more vocabulary - finish the game
        setTimeout(() => {
          finishGameRef.current(true);
        }, 500);
      } else {
        // Wave celebration effect
        const nextWave = waveCount + 1;
        setShowWaveTransition(true);
        setWaveToShow(nextWave);
        spawnParticles(window.innerWidth / 2, window.innerHeight / 2, '🌊', 'var(--cyan)');
        spawnScorePopup(window.innerWidth / 2, window.innerHeight / 2 - 100, 50, 'var(--gold)');

        // Load next wave after brief celebration
        setTimeout(() => {
          const newUsed = new Set(usedVocab);
          pairs.forEach(p => newUsed.add(p.en));
          setUsedVocab(newUsed);
          setMatched(new Set());
          setSelectedPt(null);
          setSelectedEnId(null);
          setWrongPair(null);
          // Add 10 seconds bonus for completing a wave
          setTimer(t => t + 10);
          // Award bonus points (50 per wave)
          setScore(s => s + 50);
          // Increment wave counter
          setWaveCount(w => w + 1);
          setShowWaveTransition(false);
        }, 800);
      }
    }
  }, [matched, rightItems.length, pairs, usedVocab, vocab, finishedRef]);

  const allMatched = matched.size === pairs.length;

  const resetGame = useCallback(() => {
    setSelectedPt(null); setSelectedEnId(null); setMatched(new Set()); setWrongPair(null);
    setScore(0); setLives(3); setCombo(0); setGameOver(false); setTimer(45); setCorrectCount(0); setWrongCount(0); setXpGained(0); setRecordBeat(false);
    setUsedVocab(new Set()); setWaveCount(1);
    setParticles([]); setScorePopups([]); setScreenShaking(false); setShowWaveTransition(false); setComboMilestone(null);
    finishedRef.current = false; startTime.current = Date.now(); answerStart.current = Date.now();
    setGameKey(k => k + 1);
  }, []);

  // Keyboard Controls
  useEffect(() => {
    if (gameOver || paused || showTutorial) return;

    const handleKeyPress = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();

      // Arrow Left/Up: select first unmatched Portuguese (left side)
      if (key === 'arrowleft' || key === 'arrowup') {
        e.preventDefault();
        const unmatched = leftItems.filter(item => !matched.has(item.id));
        if (unmatched.length > 0) {
          setSelectedPt(unmatched[0].text);
          SFX.tick();
          answerStart.current = Date.now();
        }
      }

      // Arrow Right/Down: select first unmatched English (right side)
      if (key === 'arrowright' || key === 'arrowdown') {
        e.preventDefault();
        const unmatched = rightItems.filter(item => !matched.has(item.id));
        if (unmatched.length > 0) {
          setSelectedEnId(unmatched[0].id);
          SFX.tick();
        }
      }

      // Numbers 1-9: select Portuguese (left side) - quick shortcut
      if (/^[1-9]$/.test(key)) {
        const index = parseInt(key) - 1;
        if (index < leftItems.length && !matched.has(leftItems[index].id) && !paused) {
          setSelectedPt(leftItems[index].text);
          SFX.tick();
          answerStart.current = Date.now();
        }
      }

      // Letters a-z: select English (right side) - quick shortcut
      if (/^[a-z]$/.test(key)) {
        const index = key.charCodeAt(0) - 'a'.charCodeAt(0);
        if (index < rightItems.length && !matched.has(rightItems[index].id) && !paused) {
          setSelectedEnId(rightItems[index].id);
          SFX.tick();
        }
      }

      // Space/Enter: confirm match if both selected
      if ((key === ' ' || key === 'enter') && selectedPt && selectedEnId && !paused) {
        e.preventDefault();
        const ptItem = leftItems.find(item => item.text === selectedPt);
        const enItem = rightItems.find(item => item.id === selectedEnId);
        if (ptItem && enItem) {
          // Trigger the match check by updating selections
          // This will be picked up by the existing useEffect hook
          setSelectedPt(ptItem.text);
          setSelectedEnId(enItem.id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [gameOver, paused, showTutorial, leftItems, rightItems, matched, selectedPt, selectedEnId]);

  // Tutorial
  if (showTutorial) {
    return (
      <div className="game-modal"><div className="game-modal-box">
        <div className="game-modal-icon">🔗</div>
        <div className="game-modal-title">COMO JOGAR</div>
        <div style={{ textAlign:'left', padding:'0 10px', lineHeight:1.8, fontSize:'0.9rem' }}>
          <p>1️⃣ Clique uma palavra em <b style={{color:'var(--green)'}}>português</b> 🇧🇷</p>
          <p>2️⃣ Depois clique a tradução em <b style={{color:'var(--red)'}}>inglês</b> 🇺🇸</p>
          <p>3️⃣ Combine todos os pares antes do tempo acabar! 💣</p>
        </div>
        <button className="game-modal-btn primary" onClick={() => { setShowTutorial(false); store.markTutorialSeen('word-match'); }}>COMEÇAR! 🚀</button>
      </div></div>
    );
  }

  // Game Over
  if (gameOver) {
    const acc = correctCount+wrongCount>0 ? Math.round((correctCount/(correctCount+wrongCount))*100) : 0;
    return (
      <div className="game-modal"><div className="game-modal-box">
        {recordBeat && <div className="game-record-alert">🏆 NOVO RECORDE!</div>}
        <div className="game-modal-icon">{allMatched ? '🏆' : '💀'}</div>
        <div className="game-modal-title">{allMatched ? 'PARABÉNS!' : 'GAME OVER!'}</div>
        <div className="game-modal-stats">
          {[['Score',score],['Pares',`${matched.size}/${rightItems.length}`],['Precisão',`${acc}%`],['Vidas','❤️'.repeat(Math.max(lives,0))]].map(([k,v]) => (
            <div className="game-modal-stat" key={k as string}><span className="k">{k}</span><span className="v">{v}</span></div>
          ))}
        </div>
        <div className="game-xp-gained">+{xpGained} XP ⚡</div>
        <button className="game-modal-btn primary" onClick={resetGame}>🔄 Jogar de Novo</button>
        <button className="game-modal-btn secondary" onClick={() => navigate(`/game/select/${lesson.id}`)}>🎯 Outros Jogos</button>
        <button className="game-modal-btn secondary" onClick={() => navigate('/')}>📚 Menu</button>
      </div></div>
    );
  }

  return (
    <div className={`game-page ${screenShaking ? 'wm-screen-shake' : ''}`}>
      <button className="game-pause-btn" onClick={() => setPaused(!paused)}>{paused ? '▶️' : '⏸️'}</button>
      <div className="game-title-bar" style={{ animation: combo > 0 && combo % 5 === 0 ? 'none' : 'none' }}><h1>🔗 WORD MATCH</h1></div>
      <div className="game-hud">
        {[{l:'SCORE',v:score.toString()},{l:'LIVES',v:'❤️'.repeat(Math.max(lives,0))},{l:'COMBO',v:`${combo}x`},{l:'PARES',v:`${matched.size}/${rightItems.length}`}].map(h => (
          <div className="hud-item" key={h.l}><div className="hud-label">{h.l}</div><div className="hud-value">{h.v}</div></div>
        ))}
      </div>
      <div className="timer-neon">{Math.ceil(timer)}</div>
      <div className="wm-cols">
        <div>
          <div className="wm-col-head pt">🇧🇷 PT</div>
          <div className="wm-col-sub">WAITING</div>
          {leftItems.map(item => {
            let cls = 'wm-btn';
            if (matched.has(item.id)) cls += ' matched';
            else if (item.text === selectedPt) cls += ' selected';
            else if (wrongPair && wrongPair[0] === item.text) cls += ' wrong';
            return <button key={item.text} className={cls} disabled={matched.has(item.id)||paused} onClick={() => { if(!matched.has(item.id)){ setSelectedPt(item.text); SFX.tick(); answerStart.current=Date.now(); }}}>{item.text.toUpperCase()}</button>;
          })}
        </div>
        <div>
          <div className="wm-col-head en">🇺🇸 EN</div>
          <div className="wm-col-sub">WAITING</div>
          {rightItems.map(item => {
            let cls = 'wm-btn';
            if (matched.has(item.id)) cls += ' matched';
            else if (item.id === selectedEnId) cls += ' selected';
            else if (wrongPair && wrongPair[1] === item.text) cls += ' wrong';
            return <button key={item.text} className={cls} disabled={matched.has(item.id)||paused} onClick={() => { if(!matched.has(item.id)){ setSelectedEnId(item.id); SFX.tick(); }}}>{item.text.toUpperCase()}</button>;
          })}
        </div>
      </div>

      {/* Particle Effects */}
      {particles.map(p => (
        <div
          key={p.id}
          className="wm-particle"
          style={{
            left: `${p.x}px`,
            top: `${p.y}px`,
            '--tx': `${p.tx}px`,
            '--ty': `${p.ty}px`,
            color: p.color,
          } as any}
        >
          {p.emoji}
        </div>
      ))}

      {/* Score Popups */}
      {scorePopups.map(p => (
        <div
          key={p.id}
          className="wm-score-popup"
          style={{
            left: `${p.x}px`,
            top: `${p.y}px`,
            color: p.color,
          }}
        >
          {p.text}
        </div>
      ))}

      {/* Wave Transition Announcement */}
      {showWaveTransition && waveToShow !== null && (
        <div className="wm-wave-announcement">
          <div className="wm-wave-text">WAVE {waveToShow}</div>
          <div style={{ fontSize: '1.2rem', color: 'var(--cyan)', marginTop: '12px' }}>+10 ⏱️ +50 ⭐</div>
        </div>
      )}

      {/* Combo Milestone */}
      {comboMilestone !== null && (
        <div className="wm-combo-milestone">
          <div className="wm-combo-text">{comboMilestone}x COMBO! 🔥</div>
        </div>
      )}
    </div>
  );
}
