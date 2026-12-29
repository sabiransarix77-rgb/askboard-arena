/**
 * AskBoard Arena — 1v1 VVI Board Battle & AI Bot Engine
 * Flat Root File: battle-1v1.js
 * Features: Real-Time Admin Subject Manager Sync (Only Visible Subjects Show,
 * Zero Hidden-Subject Leak even in Mix All), Strict Subject -> Chapter Multi-Select,
 * Question Count Choice (10/20/30/All) & Post-Battle Answer/Mistakes Review
 */

(function () {
  'use strict';

  const LETTERS = ["A", "B", "C", "D"];
  const SUBJECTS_PATH = "askboard/subjects";
  const DEFAULT_CHAPTER = "General";
  const QUESTION_TIME_SEC = 15;

  const DEFAULT_SUBJECTS = [
    { id: "physics", name: "Physics", icon: "⚡", enabled: true, order: 1 },
    { id: "chemistry", name: "Chemistry", icon: "🧪", enabled: true, order: 2 },
    { id: "biology", name: "Biology", icon: "🧬", enabled: true, order: 3 },
    { id: "maths", name: "Maths", icon: "📐", enabled: true, order: 4 },
    { id: "hindi", name: "Hindi", icon: "📖", enabled: true, order: 5 },
    { id: "english", name: "English", icon: "🔤", enabled: true, order: 6 }
  ];

  let allQuestionsCache = [];
  let enabledSubjectsCache = DEFAULT_SUBJECTS.slice();

  let selectedSubjects = ["All"];
  let selectedChapterKeys = ["All"];
  let selectedQCount = "10";

  let isBotMode = false;
  let roomCode = null;
  let roomRef = null;
  let myRole = "p1";
  let matchQuestions = [];
  let currentQIndex = 0;
  let myScore = 0;
  let oppScore = 0;
  let myName = "You";
  let oppName = "Opponent";
  let qTimerInterval = null;
  let qStartTime = 0;
  let answeredCurrent = false;
  let matchEnded = false;
  let botStepTimeout = null;
  let lastTickSec = -1;

  let myAnswerHistory = [];
  let reviewFilter = "all";

  function getBattlesPath() {
    return (window.AB && window.AB.PATHS && window.AB.PATHS.battles) || "askboard/battles";
  }

  function normSubj(s) {
    return String(s || "").trim();
  }

  function normChap(c) {
    const clean = String(c || "").trim();
    return clean || DEFAULT_CHAPTER;
  }

  function makeChapterKey(subj, chap) {
    return `${normSubj(subj).toLowerCase()}::${normChap(chap).toLowerCase()}`;
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function generateRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  function getEnabledSubjectSet() {
    return new Set(enabledSubjectsCache.map((s) => normSubj(s.name).toLowerCase()));
  }

  function getVisibleQuestionsPool() {
    const enabledSet = getEnabledSubjectSet();
    if (!enabledSet.size) return [];
    return allQuestionsCache.filter((q) => enabledSet.has(normSubj(q.subject).toLowerCase()));
  }

  function getQuestionsBySelectedSubjects() {
    const visiblePool = getVisibleQuestionsPool();
    if (selectedSubjects.includes("All")) return visiblePool;
    const subjSet = new Set(selectedSubjects.map((s) => normSubj(s).toLowerCase()));
    return visiblePool.filter((q) => subjSet.has(normSubj(q.subject).toLowerCase()));
  }

  function getFilteredQuestionPool() {
    const subjPool = getQuestionsBySelectedSubjects();
    if (selectedSubjects.includes("All") || selectedChapterKeys.includes("All")) return subjPool;
    const chapSet = new Set(selectedChapterKeys);
    return subjPool.filter((q) => chapSet.has(makeChapterKey(q.subject, q.chapter)));
  }

  function sanitizeSelectedSubjects() {
    const enabledLower = new Set(enabledSubjectsCache.map((s) => normSubj(s.name).toLowerCase()));
    if (!selectedSubjects.includes("All")) {
      selectedSubjects = selectedSubjects.filter((s) => enabledLower.has(normSubj(s).toLowerCase()));
      if (!selectedSubjects.length) {
        selectedSubjects = ["All"];
        selectedChapterKeys = ["All"];
      }
    }
  }

  function updateLobbySummary() {
    const subjLabel = document.getElementById("battle-selected-label");
    const chapLabel = document.getElementById("battle-chapter-label");
    const poolBadge = document.getElementById("battle-pool-count");

    if (subjLabel) {
      if (!enabledSubjectsCache.length) {
        subjLabel.textContent = "No Subject Active";
      } else {
        subjLabel.textContent = selectedSubjects.includes("All")
          ? "Selected: Mix All"
          : `Selected: ${selectedSubjects.join(" + ")}`;
      }
    }

    if (chapLabel) {
      chapLabel.textContent = selectedChapterKeys.includes("All")
        ? "All Chapters"
        : `${selectedChapterKeys.length} Chapter${selectedChapterKeys.length > 1 ? "s" : ""} Selected`;
    }

    const pool = getFilteredQuestionPool();
    if (poolBadge) {
      poolBadge.textContent = `${pool.length} Qs Ready`;
      poolBadge.style.color = pool.length > 0 ? "var(--accent)" : "#fca5a5";
    }
  }

  function renderSubjectChips() {
    const wrap = document.getElementById("battle-subject-chips");
    if (!wrap) return;

    sanitizeSelectedSubjects();

    if (!enabledSubjectsCache.length) {
      wrap.innerHTML = `<div style="font-size:12px;color:#fca5a5;padding:6px 2px;">⚠️ Abhi koi bhi subject active nahi hai. Thodi der baad check karein!</div>`;
      renderChapterChips();
      return;
    }

    const countMap = new Map();
    allQuestionsCache.forEach((q) => {
      const k = normSubj(q.subject).toLowerCase();
      countMap.set(k, (countMap.get(k) || 0) + 1);
    });

    const isAll = selectedSubjects.includes("All");
    const visibleTotal = getVisibleQuestionsPool().length;

    let html = `<button type="button" class="subject-chip ${isAll ? "active" : ""}" data-subject="All">🔥 Mix All (${visibleTotal})</button>`;

    html += enabledSubjectsCache
      .map((s) => {
        const name = normSubj(s.name);
        const icon = s.icon || "📘";
        const cnt = countMap.get(name.toLowerCase()) || 0;
        const active = !isAll && selectedSubjects.some((sel) => sel.toLowerCase() === name.toLowerCase());
        return `<button type="button" class="subject-chip ${active ? "active" : ""}" data-subject="${window.AB.escapeHtml(name)}">${window.AB.escapeHtml(icon)} ${window.AB.escapeHtml(name)} (${cnt})</button>`;
      })
      .join("");

    wrap.innerHTML = html;

    wrap.querySelectorAll(".subject-chip[data-subject]").forEach((chip) => {
      chip.addEventListener("click", () => {
        window.AB.sfx.click();
        const subj = chip.getAttribute("data-subject");
        if (subj === "All") {
          selectedSubjects = ["All"];
        } else {
          selectedSubjects = selectedSubjects.filter((s) => s !== "All");
          const existsIdx = selectedSubjects.findIndex((s) => s.toLowerCase() === subj.toLowerCase());
          if (existsIdx >= 0) selectedSubjects.splice(existsIdx, 1);
          else selectedSubjects.push(subj);
          if (!selectedSubjects.length) selectedSubjects = ["All"];
        }
        selectedChapterKeys = ["All"];
        renderSubjectChips();
      });
    });

    renderChapterChips();
  }

  function renderChapterChips() {
    const section = document.getElementById("battle-chapter-section");
    const wrap = document.getElementById("battle-chapter-chips");
    if (!section || !wrap) return;

    if (selectedSubjects.includes("All") || !enabledSubjectsCache.length) {
      section.classList.add("hidden");
      selectedChapterKeys = ["All"];
      updateLobbySummary();
      return;
    }

    const subjPool = getQuestionsBySelectedSubjects();
    section.classList.remove("hidden");

    if (!subjPool.length) {
      selectedChapterKeys = ["All"];
      wrap.innerHTML = `<div style="font-size:11.5px;color:#fca5a5;padding:4px 2px;">⚠️ ${window.AB.escapeHtml(selectedSubjects.join(" + "))} me abhi koi objective question add nahi hai.</div>`;
      updateLobbySummary();
      return;
    }

    const chapterMap = new Map();
    const multiSubj = selectedSubjects.length > 1;

    subjPool.forEach((q) => {
      const s = normSubj(q.subject);
      const c = normChap(q.chapter);
      const key = makeChapterKey(s, c);
      if (!chapterMap.has(key)) chapterMap.set(key, { key, subject: s, chapter: c, count: 0 });
      chapterMap.get(key).count += 1;
    });

    const chapters = Array.from(chapterMap.values()).sort((a, b) => {
      if (a.subject !== b.subject) return a.subject.localeCompare(b.subject);
      return a.chapter.localeCompare(b.chapter, undefined, { numeric: true, sensitivity: "base" });
    });

    const validKeys = new Set(chapters.map((c) => c.key));
    selectedChapterKeys = selectedChapterKeys.filter((k) => k === "All" || validKeys.has(k));
    if (!selectedChapterKeys.length) selectedChapterKeys = ["All"];

    const isAll = selectedChapterKeys.includes("All");

    let html = `<button type="button" class="subject-chip ${isAll ? "active" : ""}" data-chap-key="All">📚 All Chapters (${subjPool.length})</button>`;
    html += chapters
      .map((item) => {
        const active = !isAll && selectedChapterKeys.includes(item.key);
        const label = multiSubj ? `${item.subject}: ${item.chapter}` : item.chapter;
        return `<button type="button" class="subject-chip ${active ? "active" : ""}" data-chap-key="${window.AB.escapeHtml(item.key)}">${window.AB.escapeHtml(label)} (${item.count})</button>`;
      })
      .join("");

    wrap.innerHTML = html;

    wrap.querySelectorAll("[data-chap-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AB.sfx.click();
        const key = btn.getAttribute("data-chap-key");
        if (key === "All") {
          selectedChapterKeys = ["All"];
        } else {
          selectedChapterKeys = selectedChapterKeys.filter((k) => k !== "All");
          if (selectedChapterKeys.includes(key)) {
            selectedChapterKeys = selectedChapterKeys.filter((k) => k !== key);
          } else {
            selectedChapterKeys.push(key);
          }
          if (!selectedChapterKeys.length) selectedChapterKeys = ["All"];
        }
        renderChapterChips();
      });
    });

    updateLobbySummary();
  }

  function bindQCountChips() {
    const qCountWrap = document.getElementById("battle-qcount-chips");
    if (!qCountWrap) return;

    qCountWrap.querySelectorAll("[data-qcount]").forEach((chip) => {
      chip.addEventListener("click", () => {
        window.AB.sfx.click();
        selectedQCount = chip.getAttribute("data-qcount") || "10";
        qCountWrap.querySelectorAll("[data-qcount]").forEach((c) => {
          c.classList.toggle("active", c === chip);
        });
      });
    });
  }

  function pickQuestionsForMatch() {
    const pool = getFilteredQuestionPool();
    if (!pool.length) {
      const targetText = selectedSubjects.includes("All") ? "active subjects" : selectedSubjects.join(" + ");
      window.AB.sfx.wrong();
      window.AB.toast(`❌ ${targetText} me abhi koi objective question nahi hai!`, "warn", 3500);
      return null;
    }

    const shuffled = shuffleArray(pool);
    const limit =
      selectedQCount === "all"
        ? Math.min(shuffled.length, 100)
        : Math.min(shuffled.length, parseInt(selectedQCount, 10) || 10);

    return shuffled.slice(0, limit).map((q) => ({
      q: q.q,
      options: q.options,
      ans: Number(q.ans),
      subject: normSubj(q.subject),
      chapter: normChap(q.chapter)
    }));
  }

  function showBattleView(viewName) {
    ["lobby", "waiting", "play", "result"].forEach((v) => {
      const el = document.getElementById(`battle-${v}-view`);
      if (el) el.classList.toggle("hidden", v !== viewName);
    });
  }

  function clearAllTimers() {
    if (qTimerInterval) {
      clearInterval(qTimerInterval);
      qTimerInterval = null;
    }
    if (botStepTimeout) {
      clearTimeout(botStepTimeout);
      botStepTimeout = null;
    }
  }

  function detachRoomListener() {
    if (roomRef) {
      roomRef.off();
      roomRef = null;
    }
  }

  function resetMatchState() {
    clearAllTimers();
    detachRoomListener();
    isBotMode = false;
    roomCode = null;
    myRole = "p1";
    matchQuestions = [];
    currentQIndex = 0;
    myScore = 0;
    oppScore = 0;
    answeredCurrent = false;
    matchEnded = false;
    myAnswerHistory = [];
    reviewFilter = "all";
    document.getElementById("battle-wait-opponent-msg")?.classList.add("hidden");
    document.getElementById("battle-options-wrap")?.classList.remove("hidden");
  }

  async function createFriendRoom() {
    const profile = window.AB.getStudentProfile();
    if (!profile || !profile.name) {
      window.AB.toast("Pehle apna account login karein!", "warn");
      return;
    }
    if (!window.AB.db || !window.AB.isConfigured) {
      window.AB.toast("Firebase connected nahi hai!", "error");
      return;
    }

    const picked = pickQuestionsForMatch();
    if (!picked) return;

    resetMatchState();
    isBotMode = false;
    myRole = "p1";
    myName = profile.name;
    oppName = "Waiting...";
    matchQuestions = picked;
    roomCode = generateRoomCode();

    const roomData = {
      code: roomCode,
      status: "waiting",
      createdAt: Date.now(),
      subjectLabel: selectedSubjects.includes("All") ? "Mix All" : selectedSubjects.join(" + "),
      qCount: picked.length,
      questions: picked,
      p1: {
        uid: window.AB.getStudentId(),
        name: profile.name,
        score: 0,
        finished: false
      },
      p2: null
    };

    try {
      roomRef = window.AB.db.ref(`${getBattlesPath()}/${roomCode}`);
      await roomRef.set(roomData);

      document.getElementById("battle-room-code-text").textContent = roomCode;
      const appName = window.AB.CMS ? window.AB.CMS.getConfig().appName : "AskBoard Arena";
      const inviteUrl = `${window.location.origin}${window.location.pathname}?battle=${roomCode}`;
      const waMsg = `⚔️ *${appName} — 1v1 VVI Battle Challenge!*\n\nMain tumhe *${picked.length} VVI Questions* (${roomData.subjectLabel}) me challenge kar raha hoon!\n🔑 Room Code: *${roomCode}*\n\nDirect Join Link 👇\n${inviteUrl}`;
      const waBtn = document.getElementById("battle-wa-invite-btn");
      if (waBtn) waBtn.href = `https://wa.me/?text=${encodeURIComponent(waMsg)}`;

      showBattleView("waiting");
      window.AB.sfx.notify();
      listenToMultiplayerRoom();
    } catch (err) {
      console.error("[Battle] Create room error:", err);
      window.AB.toast("Room create nahi ho paya! Network check karein.", "error");
    }
  }

  async function joinRoom(rawCode) {
    const code = String(rawCode || "").trim().toUpperCase();
    if (code.length < 4) {
      window.AB.toast("Sahi 6-Digit Room Code daalein!", "warn");
      return;
    }

    const profile = window.AB.getStudentProfile();
    if (!profile || !profile.name) {
      sessionStorage.setItem("ab_pending_join_code", code);
      window.AB.toast("Room join karne ke liye pehle login karein!", "warn");
      return;
    }
    if (!window.AB.db || !window.AB.isConfigured) return;

    try {
      const targetRef = window.AB.db.ref(`${getBattlesPath()}/${code}`);
      const snap = await targetRef.once("value");
      const room = snap.val();

      if (!room) {
        window.AB.sfx.wrong();
        window.AB.toast("❌ Ye Room Code exist nahi karta ya expire ho gaya!", "error");
        return;
      }
      if (room.status !== "waiting" || room.p2) {
        window.AB.sfx.wrong();
        window.AB.toast("⚠️ Ye room pehle se full ya khatam ho chuka hai!", "warn");
        return;
      }
      if (room.p1 && room.p1.uid === window.AB.getStudentId()) {
        window.AB.toast("Aap apna hi room join nahi kar sakte! Dost ko code bhejein.", "warn");
        return;
      }

      resetMatchState();
      isBotMode = false;
      myRole = "p2";
      roomCode = code;
      roomRef = targetRef;
      myName = profile.name;
      oppName = (room.p1 && room.p1.name) || "Host";
      matchQuestions = Array.isArray(room.questions) ? room.questions : [];

      await roomRef.update({
        status: "playing",
        startedAt: Date.now(),
        p2: {
          uid: window.AB.getStudentId(),
          name: profile.name,
          score: 0,
          finished: false
        }
      });

      const joinInp = document.getElementById("battle-join-input");
      if (joinInp) joinInp.value = "";

      window.AB.sfx.notify();
      startPlayUI();
      listenToMultiplayerRoom();
    } catch (err) {
      console.error("[Battle] Join room error:", err);
      window.AB.toast("Room join error!", "error");
    }
  }

  function listenToMultiplayerRoom() {
    if (!roomRef) return;

    roomRef.on("value", (snap) => {
      const room = snap.val();
      if (!room) {
        if (!matchEnded) {
          resetMatchState();
          showBattleView("lobby");
          window.AB.toast("Room cancel ho gaya.", "info");
        }
        return;
      }

      const oppKey = myRole === "p1" ? "p2" : "p1";
      const meData = room[myRole];
      const oppData = room[oppKey];

      if (
        myRole === "p1" &&
        room.status === "playing" &&
        oppData &&
        document.getElementById("battle-play-view")?.classList.contains("hidden") &&
        !matchEnded
      ) {
        oppName = oppData.name || "Friend";
        window.AB.sfx.notify();
        window.AB.toast(`⚔️ ${oppName} ne join kar liya! Battle Start!`, "success");
        startPlayUI();
      }

      if (oppData) {
        oppName = oppData.name || "Opponent";
        oppScore = Number(oppData.score) || 0;
        const p2NameEl = document.getElementById("battle-p2-name");
        const p2ScoreEl = document.getElementById("battle-p2-score");
        if (p2NameEl) p2NameEl.textContent = oppName;
        if (p2ScoreEl) p2ScoreEl.textContent = oppScore;
      }

      if (!matchEnded && meData && meData.finished && oppData && oppData.finished) {
        finishBattle();
      }
    });
  }

  function startBotBattle() {
    const profile = window.AB.getStudentProfile();
    if (!profile || !profile.name) {
      window.AB.toast("Pehle apna account login karein!", "warn");
      return;
    }

    const picked = pickQuestionsForMatch();
    if (!picked) return;

    resetMatchState();
    isBotMode = true;
    myRole = "p1";
    myName = profile.name;
    oppName = "AskBoard Bot 🤖";
    matchQuestions = picked;

    window.AB.sfx.notify();
    startPlayUI();
    scheduleBotScoreTick();
  }

  function scheduleBotScoreTick() {
    if (!isBotMode || matchEnded) return;
    let botStep = 0;

    const runStep = () => {
      if (!isBotMode || matchEnded || botStep >= matchQuestions.length) return;
      botStep++;
      if (Math.random() < 0.65) {
        oppScore += 95 + Math.floor(Math.random() * 40);
        const p2ScoreEl = document.getElementById("battle-p2-score");
        if (p2ScoreEl) p2ScoreEl.textContent = oppScore;
      }
      if (botStep < matchQuestions.length) {
        botStepTimeout = setTimeout(runStep, 3500 + Math.floor(Math.random() * 4500));
      }
    };

    botStepTimeout = setTimeout(runStep, 4000);
  }

  function startPlayUI() {
    currentQIndex = 0;
    myScore = 0;
    oppScore = 0;
    myAnswerHistory = [];
    matchEnded = false;

    document.getElementById("battle-p1-name").textContent = myName;
    document.getElementById("battle-p1-score").textContent = "0";
    document.getElementById("battle-p2-name").textContent = oppName;
    document.getElementById("battle-p2-score").textContent = "0";
    document.getElementById("battle-wait-opponent-msg")?.classList.add("hidden");
    document.getElementById("battle-options-wrap")?.classList.remove("hidden");

    showBattleView("play");
    renderCurrentQuestion();
  }

  function renderCurrentQuestion() {
    clearInterval(qTimerInterval);
    qTimerInterval = null;

    if (currentQIndex >= matchQuestions.length) {
      handleMyQuestionsCompleted();
      return;
    }

    answeredCurrent = false;
    lastTickSec = -1;
    qStartTime = Date.now();

    const item = matchQuestions[currentQIndex];
    const counterEl = document.getElementById("battle-q-counter");
    const qTextEl = document.getElementById("battle-q-text");
    const optsWrap = document.getElementById("battle-options-wrap");

    if (counterEl) {
      const chapTag = item.chapter && item.chapter !== DEFAULT_CHAPTER ? ` • ${item.chapter}` : "";
      counterEl.textContent = `Q ${currentQIndex + 1} / ${matchQuestions.length} • ${item.subject}${chapTag}`;
    }
    if (qTextEl) qTextEl.textContent = item.q;

    if (optsWrap) {
      optsWrap.innerHTML = (item.options || [])
        .map(
          (opt, idx) => `
            <button type="button" class="battle-opt-btn" data-bopt="${idx}">
              <span class="omr-circle">${LETTERS[idx]}</span>
              <span>${window.AB.escapeHtml(opt)}</span>
            </button>
          `
        )
        .join("");

      optsWrap.querySelectorAll(".battle-opt-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          handleOptionSelect(Number(btn.getAttribute("data-bopt")));
        });
      });
    }

    startQuestionTimer();
  }

  function startQuestionTimer() {
    const pill = document.getElementById("battle-timer-pill");
    const fill = document.getElementById("battle-timer-fill");
    const totalMs = QUESTION_TIME_SEC * 1000;

    const tick = () => {
      const elapsed = Date.now() - qStartTime;
      const remMs = Math.max(0, totalMs - elapsed);
      const remSec = Math.ceil(remMs / 1000);

      if (pill) {
        pill.textContent = `${remSec}s`;
        pill.classList.toggle("danger", remSec > 0 && remSec <= 4);
      }
      if (fill) {
        fill.style.width = `${(remMs / totalMs) * 100}%`;
      }

      if (remSec > 0 && remSec <= 3 && remSec !== lastTickSec) {
        lastTickSec = remSec;
        window.AB.sfx.tick();
      }

      if (remMs <= 0) {
        clearInterval(qTimerInterval);
        qTimerInterval = null;
        if (!answeredCurrent) handleOptionSelect(-1);
      }
    };

    tick();
    qTimerInterval = setInterval(tick, 150);
  }

  function handleOptionSelect(chosenIdx) {
    if (answeredCurrent || matchEnded) return;
    answeredCurrent = true;
    clearInterval(qTimerInterval);
    qTimerInterval = null;

    const item = matchQuestions[currentQIndex];
    const correctIdx = Number(item.ans);
    const isCorrect = chosenIdx === correctIdx;
    const elapsedMs = Date.now() - qStartTime;

    myAnswerHistory.push({
      q: item.q,
      options: item.options,
      correctIdx,
      myIdx: chosenIdx,
      isCorrect,
      subject: item.subject,
      chapter: item.chapter
    });

    if (isCorrect) {
      const speedBonus = Math.max(0, Math.round((1 - elapsedMs / (QUESTION_TIME_SEC * 1000)) * 50));
      myScore += 100 + speedBonus;
      window.AB.sfx.correct();
    } else {
      window.AB.sfx.wrong();
    }

    const p1ScoreEl = document.getElementById("battle-p1-score");
    if (p1ScoreEl) p1ScoreEl.textContent = myScore;

    const optsWrap = document.getElementById("battle-options-wrap");
    if (optsWrap) {
      optsWrap.querySelectorAll(".battle-opt-btn").forEach((btn, idx) => {
        btn.disabled = true;
        if (idx === correctIdx) btn.classList.add("correct");
        else if (idx === chosenIdx && !isCorrect) btn.classList.add("wrong");
      });
    }

    if (!isBotMode && roomRef) {
      roomRef.child(`${myRole}/score`).set(myScore).catch(() => {});
    }

    setTimeout(() => {
      if (matchEnded) return;
      currentQIndex++;
      renderCurrentQuestion();
    }, 850);
  }

  async function handleMyQuestionsCompleted() {
    if (isBotMode) {
      finishBattle();
      return;
    }

    document.getElementById("battle-options-wrap")?.classList.add("hidden");
    document.getElementById("battle-wait-opponent-msg")?.classList.remove("hidden");

    if (roomRef) {
      try {
        await roomRef.child(myRole).update({ score: myScore, finished: true });
      } catch (err) {
        console.error("[Battle] Finish sync error:", err);
      }
    }
  }

  async function finishBattle() {
    if (matchEnded) return;
    matchEnded = true;
    clearAllTimers();
    detachRoomListener();

    const won = myScore > oppScore;
    const draw = myScore === oppScore;

    const iconEl = document.getElementById("battle-result-icon");
    const titleEl = document.getElementById("battle-result-title");
    const subEl = document.getElementById("battle-result-sub");
    const xpEl = document.getElementById("battle-xp-earned");

    let xpGain = 15;
    if (won) {
      xpGain = isBotMode ? 30 : 60;
      if (iconEl) iconEl.textContent = "🏆";
      if (titleEl) titleEl.textContent = "VICTORY! Aap Jeet Gaye!";
      if (subEl) subEl.textContent = `Zabardast speed! Aapne ${oppName} ko hara diya.`;
      window.AB.sfx.win();
    } else if (draw) {
      xpGain = 25;
      if (iconEl) iconEl.textContent = "🤝";
      if (titleEl) titleEl.textContent = "MATCH DRAW!";
      if (subEl) subEl.textContent = `Kamaal ka takkar! Aap aur ${oppName} dono barabar rahe.`;
      window.AB.sfx.correct();
    } else {
      xpGain = 15;
      if (iconEl) iconEl.textContent = "💪";
      if (titleEl) titleEl.textContent = "ACHHA KHELA!";
      if (subEl) subEl.textContent = `${oppName} thoda aage raha — neeche apni galtiyan review karke fir try karein!`;
      window.AB.sfx.click();
    }

    if (xpEl) xpEl.textContent = `+${xpGain} XP Earned`;
    document.getElementById("battle-res-p1-name").textContent = myName;
    document.getElementById("battle-res-p1-score").textContent = `${myScore} pts`;
    document.getElementById("battle-res-p2-name").textContent = oppName;
    document.getElementById("battle-res-p2-score").textContent = `${oppScore} pts`;

    const appName = window.AB.CMS ? window.AB.CMS.getConfig().appName : "AskBoard Arena";
    const correctCount = myAnswerHistory.filter((h) => h.isCorrect).length;
    const shareMsg = `🏆 *${appName} — 1v1 Battle Result*\n\n${myName}: *${myScore} pts* (${correctCount}/${myAnswerHistory.length} Sahi)\nVS\n${oppName}: *${oppScore} pts*\n\nKya tum mujhe hara sakte ho? Aao battle khelein 👇\n${window.location.origin}${window.location.pathname}`;
    const shareBtn = document.getElementById("battle-share-win-btn");
    if (shareBtn) shareBtn.href = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;

    reviewFilter = "all";
    renderBattleReview();
    showBattleView("result");

    try {
      await window.AB.addStudentXP(xpGain, won ? { battleWins: 1 } : {});
    } catch (err) {
      console.error("[Battle] XP commit error:", err);
    }
  }

  function renderBattleReview() {
    const wrap = document.getElementById("battle-review-wrap");
    const listEl = document.getElementById("battle-review-list");
    const statsEl = document.getElementById("battle-review-stats");
    const allBtn = document.getElementById("battle-review-all-btn");
    const wrongBtn = document.getElementById("battle-review-wrong-btn");

    if (!wrap || !listEl) return;
    if (!myAnswerHistory.length) {
      wrap.classList.add("hidden");
      return;
    }

    wrap.classList.remove("hidden");

    const total = myAnswerHistory.length;
    const correct = myAnswerHistory.filter((h) => h.isCorrect).length;
    const mistakes = total - correct;

    if (statsEl) statsEl.textContent = `✅ ${correct} Sahi • ❌ ${mistakes} Galat/Skip`;
    if (allBtn) {
      allBtn.classList.toggle("active", reviewFilter === "all");
      allBtn.textContent = `All (${total})`;
    }
    if (wrongBtn) {
      wrongBtn.classList.toggle("active", reviewFilter === "wrong");
      wrongBtn.textContent = `Mistakes (${mistakes})`;
    }

    const items = reviewFilter === "wrong" ? myAnswerHistory.filter((h) => !h.isCorrect) : myAnswerHistory;

    if (!items.length) {
      listEl.innerHTML = `<div style="text-align:center;color:#10b981;font-size:12.5px;font-weight:700;padding:14px;">🎉 Kamaal! Ek bhi galti nahi hui — 100% accuracy!</div>`;
      return;
    }

    listEl.innerHTML = items
      .map((item) => {
        const qNum = myAnswerHistory.indexOf(item) + 1;
        const correctOptText = `${LETTERS[item.correctIdx]}. ${window.AB.escapeHtml((item.options && item.options[item.correctIdx]) || "")}`;
        const myOptText =
          item.myIdx >= 0
            ? `${LETTERS[item.myIdx]}. ${window.AB.escapeHtml((item.options && item.options[item.myIdx]) || "")}`
            : "⏱️ Time Up (No Answer)";

        const statusBadge = item.isCorrect
          ? `<span style="color:#10b981;font-weight:800;">✅ Sahi</span>`
          : `<span style="color:#ef4444;font-weight:800;">❌ Galat</span>`;

        return `
          <div class="review-item ${item.isCorrect ? "is-right" : "is-wrong"}">
            <div class="review-q-head">
              <span style="font-size:11px;color:var(--text-sub);font-weight:700;">Q.${qNum} • ${window.AB.escapeHtml(item.subject)}${item.chapter !== DEFAULT_CHAPTER ? ` (${window.AB.escapeHtml(item.chapter)})` : ""}</span>
              <span style="font-size:11px;">${statusBadge}</span>
            </div>
            <div class="review-q-text">${window.AB.escapeHtml(item.q)}</div>
            ${!item.isCorrect ? `<div class="review-ans-line wrong-line">Aapka Jawab: <strong>${myOptText}</strong></div>` : ""}
            <div class="review-ans-line right-line">Sahi Jawab: <strong>${correctOptText}</strong></div>
          </div>
        `;
      })
      .join("");
  }

  async function leaveActiveBattle() {
    if (!confirm("Kya aap is Battle se bahar nikalna chahte hain?")) return;
    if (!isBotMode && roomRef && !matchEnded) {
      try {
        await roomRef.child(myRole).update({ score: myScore, finished: true, left: true });
      } catch (err) {}
    }
    window.AB.sfx.click();
    resetMatchState();
    showBattleView("lobby");
    window.AB.toast("🚪 Battle se bahar aa gaye.", "info");
  }

  async function cancelWaitingRoom() {
    if (roomRef) {
      try {
        await roomRef.remove();
      } catch (err) {}
    }
    window.AB.sfx.click();
    resetMatchState();
    showBattleView("lobby");
  }

  async function bindRealtimeListeners() {
    if (!window.AB || !window.AB.db || !window.AB.isConfigured) {
      renderSubjectChips();
      return;
    }
    if (window.AB.authReady) await window.AB.authReady;

    window.AB.db.ref(SUBJECTS_PATH).on("value", (snap) => {
      const raw = snap.val();
      if (raw && typeof raw === "object" && Object.keys(raw).length > 0) {
        enabledSubjectsCache = Object.entries(raw)
          .map(([id, val]) => ({ id, ...val }))
          .filter((s) => s && s.name && s.enabled !== false)
          .sort((a, b) => (a.order || 999) - (b.order || 999));
      } else {
        enabledSubjectsCache = DEFAULT_SUBJECTS.slice();
      }
      renderSubjectChips();
    });

    window.AB.db.ref(window.AB.PATHS.questions).on("value", (snap) => {
      const raw = snap.val() || {};
      allQuestionsCache = Object.values(raw).filter(
        (q) => q && q.q && Array.isArray(q.options) && q.options.length === 4
      );
      renderSubjectChips();
    });
  }

  function bindBattleEvents() {
    bindQCountChips();

    document.getElementById("battle-create-btn")?.addEventListener("click", createFriendRoom);
    document.getElementById("battle-bot-btn")?.addEventListener("click", startBotBattle);

    document.getElementById("battle-join-btn")?.addEventListener("click", () => {
      joinRoom(document.getElementById("battle-join-input")?.value || "");
    });

    document.getElementById("battle-join-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        joinRoom(e.target.value);
      }
    });

    document.getElementById("battle-copy-code-btn")?.addEventListener("click", () => {
      if (!roomCode) return;
      navigator.clipboard
        ?.writeText(roomCode)
        .then(() => window.AB.toast(`📋 Room Code "${roomCode}" copy ho gaya!`, "success"))
        .catch(() => window.AB.toast(`Room Code: ${roomCode}`, "info"));
    });

    document.getElementById("battle-cancel-room-btn")?.addEventListener("click", cancelWaitingRoom);
    document.getElementById("battle-leave-btn")?.addEventListener("click", leaveActiveBattle);

    document.getElementById("battle-play-again-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      resetMatchState();
      showBattleView("lobby");
    });

    document.getElementById("battle-review-all-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      reviewFilter = "all";
      renderBattleReview();
    });

    document.getElementById("battle-review-wrong-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      reviewFilter = "wrong";
      renderBattleReview();
    });
  }

  function checkInviteUrlParam() {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get("battle") || "").trim().toUpperCase();
    if (!code) return;

    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (e) {}

    if (window.AB.getStudentProfile()) {
      if (typeof window.switchStudentTab === "function") window.switchStudentTab("battle");
      setTimeout(() => joinRoom(code), 500);
    } else {
      sessionStorage.setItem("ab_pending_join_code", code);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("battle-lobby-view")) return;
    bindBattleEvents();
    bindRealtimeListeners();
    checkInviteUrlParam();
  });

  window.AB = window.AB || {};
  window.AB.Battle = { joinRoom };
})();
