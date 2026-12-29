/**
 * AskBoard Arena — Auto "Daily VVI 30 / 50" Challenge Engine
 * Flat Root File: daily-vvi.js
 * Features:
 * - Zero Daily Admin Work: Deterministic IST-date PRNG picks the exact same
 *   30 / 50 (or Admin-chosen count) VVI questions for ALL Bihar students each day!
 * - Strictly respects Admin Subject Manager visibility (hidden subjects never leak)
 * - Live Admin ON/OFF, Q-Count (10/20/30/50), Timer, Subject Filter & Bonus XP
 * - Real OMR Navigator Strip (jump to any Q.1..50), Countdown Timer, Instant Result,
 *   Today's Daily Top 20 Leaderboard, WhatsApp Share & Full All/Mistakes Review
 */

(function () {
  'use strict';

  const LETTERS = ["A", "B", "C", "D"];
  const DEFAULT_SUBJECTS = [
    { id: "physics", name: "Physics", icon: "⚡", enabled: true, order: 1 },
    { id: "chemistry", name: "Chemistry", icon: "🧪", enabled: true, order: 2 },
    { id: "biology", name: "Biology", icon: "🧬", enabled: true, order: 3 },
    { id: "maths", name: "Maths", icon: "📐", enabled: true, order: 4 },
    { id: "hindi", name: "Hindi", icon: "📖", enabled: true, order: 5 },
    { id: "english", name: "English", icon: "🔤", enabled: true, order: 6 }
  ];

  let config = {
    dailyChallengeEnabled: true,
    dailyTitle: "🎯 Daily VVI 30 Challenge",
    dailySubtitle: "Har roz auto-fresh VVI objective test — apna Bihar rank check karein!",
    dailyQCount: 30,
    dailyTimeMins: 20,
    dailySubject: "All",
    dailyBonusXP: 50,
    dailyOneAttempt: true
  };

  let allQuestionsCache = [];
  let enabledSubjectsCache = DEFAULT_SUBJECTS.slice();

  // Active Test Session State
  let activeDateKey = "";
  let dailyQuestions = [];
  let userAnswers = []; // -1 = unanswered, 0..3 = chosen
  let currentIdx = 0;
  let timerInterval = null;
  let startedAtMs = 0;
  let totalTimeSec = 1200;
  let testSubmitted = false;
  let reviewFilter = "all"; // "all" | "wrong"

  // =========================================================================
  // 1. DETERMINISTIC DATE-SEEDED SHUFFLE (SAME Qs FOR ALL STUDENTS TODAY)
  // =========================================================================
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function deterministicShuffle(arr, seedStr) {
    const copy = arr.slice();
    const rand = mulberry32(hashSeed(seedStr));
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getTodayKey() {
    return window.AB && window.AB.getISTDateKey ? window.AB.getISTDateKey(0) : new Date().toISOString().slice(0, 10);
  }

  function formatDisplayDate(dateKey) {
    const parts = String(dateKey || "").split("-");
    if (parts.length !== 3) return dateKey;
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
    return `${parseInt(parts[2], 10)} ${months[mIdx]} ${parts[0]}`;
  }

  function getLocalAttemptKey(dateKey) {
    const uid = window.AB.getStudentId() || "guest";
    return `ab_daily_vvi_${dateKey}_${uid}`;
  }

  function getSavedAttempt(dateKey) {
    try {
      const raw = localStorage.getItem(getLocalAttemptKey(dateKey));
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveAttemptLocal(dateKey, data) {
    try {
      localStorage.setItem(getLocalAttemptKey(dateKey), JSON.stringify(data));
    } catch (e) {}
  }

  // =========================================================================
  // 2. BUILD TODAY'S DETERMINISTIC QUESTION SET
  // =========================================================================
  function getEligibleDailyPool() {
    const enabledLower = new Set(enabledSubjectsCache.map((s) => String(s.name || "").trim().toLowerCase()));
    if (!enabledLower.size) return [];

    // Sort stably by ID first so every student starts from the exact same array order
    const visible = allQuestionsCache
      .filter((q) => q && q.q && Array.isArray(q.options) && q.options.length === 4 && enabledLower.has(String(q.subject || "").trim().toLowerCase()))
      .sort((a, b) => String(a.id || "").localeCompare(String(b.id || "")));

    const targetSubj = String(config.dailySubject || "All").trim();
    if (targetSubj && targetSubj !== "All") {
      return visible.filter((q) => String(q.subject || "").trim().toLowerCase() === targetSubj.toLowerCase());
    }
    return visible;
  }

  function buildTodayQuestions(dateKey) {
    const pool = getEligibleDailyPool();
    if (!pool.length) return [];

    const reqCount = Math.max(5, Math.min(100, Number(config.dailyQCount) || 30));
    const seed = `askboard-daily-${dateKey}-${config.dailySubject || "All"}-${reqCount}`;
    const shuffled = deterministicShuffle(pool, seed);
    return shuffled.slice(0, Math.min(reqCount, shuffled.length));
  }

  // =========================================================================
  // 3. RENDER HOME DASHBOARD DAILY VVI 30/50 CARD
  // =========================================================================
  function renderHomeCard() {
    const card = document.getElementById("daily-vvi-card");
    if (!card) return;

    if (config.dailyChallengeEnabled === false) {
      card.classList.add("hidden");
      return;
    }

    card.classList.remove("hidden");

    const dateKey = getTodayKey();
    const pool = getEligibleDailyPool();
    const reqCount = Number(config.dailyQCount) || 30;
    const actualCount = Math.min(reqCount, pool.length);
    const timeMins = Math.max(5, Number(config.dailyTimeMins) || 20);
    const bonusXP = Math.max(0, Number(config.dailyBonusXP) || 50);
    const subjLabel = config.dailySubject && config.dailySubject !== "All" ? config.dailySubject : "Mix VVI";

    const dateBadge = document.getElementById("daily-date-badge");
    const titleEl = document.getElementById("daily-card-title");
    const subEl = document.getElementById("daily-card-sub");
    const metaEl = document.getElementById("daily-card-meta");
    const startBtn = document.getElementById("daily-start-btn");

    if (dateBadge) dateBadge.textContent = `📅 ${formatDisplayDate(dateKey)}`;
    if (titleEl) titleEl.textContent = config.dailyTitle || `🎯 Daily VVI ${reqCount} Challenge`;
    if (subEl) subEl.textContent = config.dailySubtitle || "Har roz auto-fresh VVI objective test — apna Bihar rank check karein!";

    if (metaEl) {
      metaEl.innerHTML = `
        <span class="daily-meta-pill">📝 ${actualCount > 0 ? actualCount : reqCount} Qs</span>
        <span class="daily-meta-pill">⏱️ ${timeMins} Min</span>
        <span class="daily-meta-pill">📚 ${window.AB.escapeHtml(subjLabel)}</span>
        <span class="daily-meta-pill" style="color:var(--gold);">⚡ +${bonusXP} Bonus XP</span>
      `;
    }

    const saved = getSavedAttempt(dateKey);
    if (startBtn) {
      if (saved && saved.completed) {
        startBtn.textContent = `✅ Completed (${saved.correct}/${saved.total}) • View Rank & Review`;
        startBtn.classList.remove("btn-primary");
        startBtn.classList.add("btn-gold");
      } else {
        startBtn.textContent = actualCount > 0 ? `🚀 Start Today's ${actualCount}-Q Challenge` : "🚀 Start Daily VVI Challenge";
        startBtn.classList.add("btn-primary");
        startBtn.classList.remove("btn-gold");
      }
    }
  }

  // =========================================================================
  // 4. OPEN MODAL, START TEST & RUN TIMER
  // =========================================================================
  function clearTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function formatMMSS(sec) {
    const clean = Math.max(0, Math.ceil(sec));
    const m = Math.floor(clean / 60);
    const s = clean % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function openDailyModal() {
    const profile = window.AB.getStudentProfile();
    if (!profile || !profile.name) {
      window.AB.toast("Daily Challenge khelne ke liye pehle login karein!", "warn");
      return;
    }

    if (config.dailyChallengeEnabled === false) {
      window.AB.toast("Admin ne abhi Daily VVI Challenge OFF rakha hai.", "info");
      return;
    }

    const dateKey = getTodayKey();
    activeDateKey = dateKey;

    const saved = getSavedAttempt(dateKey);
    const modal = document.getElementById("daily-vvi-modal");
    if (!modal) return;

    window.AB.sfx.click();

    // If student already completed today & strict 1 attempt is ON -> jump straight to Result, Review & Today's Top 20
    if (saved && saved.completed && config.dailyOneAttempt !== false) {
      dailyQuestions = saved.questions || buildTodayQuestions(dateKey);
      userAnswers = saved.userAnswers || dailyQuestions.map(() => -1);
      testSubmitted = true;
      modal.classList.remove("hidden");
      showResultScreen(saved);
      return;
    }

    const picked = buildTodayQuestions(dateKey);
    if (!picked.length) {
      window.AB.sfx.wrong();
      window.AB.toast("⚠️ Active subjects me abhi questions nahi hain! Admin Q-Bank check karein.", "warn", 3200);
      return;
    }

    dailyQuestions = picked;
    userAnswers = picked.map(() => -1);
    currentIdx = 0;
    testSubmitted = false;
    totalTimeSec = Math.max(60, (Number(config.dailyTimeMins) || 20) * 60);
    startedAtMs = Date.now();

    document.getElementById("daily-play-view")?.classList.remove("hidden");
    document.getElementById("daily-result-view")?.classList.add("hidden");
    modal.classList.remove("hidden");

    renderTestQuestion();
    startCountdown();
  }

  function closeDailyModal() {
    if (!testSubmitted && dailyQuestions.length > 0) {
      if (!confirm("Test abhi chal raha hai! Kya aap bina submit kiye bahar nikalna chahte hain?")) return;
    }
    clearTimer();
    window.AB.sfx.click();
    document.getElementById("daily-vvi-modal")?.classList.add("hidden");
  }

  function startCountdown() {
    clearTimer();
    const timerEl = document.getElementById("daily-timer-pill");
    const endMs = startedAtMs + totalTimeSec * 1000;

    const tick = () => {
      const remSec = Math.max(0, (endMs - Date.now()) / 1000);
      if (timerEl) {
        timerEl.textContent = formatMMSS(remSec);
        timerEl.classList.toggle("danger", remSec > 0 && remSec <= 60);
      }
      if (remSec <= 0) {
        clearTimer();
        if (!testSubmitted) {
          window.AB.toast("⏱️ Time Up! Aapka Daily Test auto-submit ho raha hai.", "warn", 2500);
          submitDailyTest(true);
        }
      }
    };
    tick();
    timerInterval = setInterval(tick, 500);
  }

  function renderNavStrip() {
    const nav = document.getElementById("daily-nav-grid");
    if (!nav) return;

    nav.innerHTML = dailyQuestions
      .map((_, idx) => {
        const cls = ["daily-nav-pill"];
        if (idx === currentIdx) cls.push("current");
        else if (userAnswers[idx] >= 0) cls.push("answered");
        return `<button type="button" class="${cls.join(" ")}" data-dnav="${idx}">${idx + 1}</button>`;
      })
      .join("");

    nav.querySelectorAll("[data-dnav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AB.sfx.click();
        currentIdx = Number(btn.getAttribute("data-dnav"));
        renderTestQuestion();
      });
    });

    const activePill = nav.querySelector(".daily-nav-pill.current");
    if (activePill && activePill.scrollIntoView) {
      activePill.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }

  function renderTestQuestion() {
    const item = dailyQuestions[currentIdx];
    if (!item) return;

    const answeredCount = userAnswers.filter((a) => a >= 0).length;
    const counterEl = document.getElementById("daily-q-counter");
    const progEl = document.getElementById("daily-answered-count");
    const qTextEl = document.getElementById("daily-q-text");
    const optsWrap = document.getElementById("daily-options-wrap");
    const prevBtn = document.getElementById("daily-prev-btn");
    const nextBtn = document.getElementById("daily-next-btn");

    if (counterEl) {
      const chap = item.chapter && item.chapter !== "General" ? ` • ${item.chapter}` : "";
      counterEl.textContent = `Q ${currentIdx + 1}/${dailyQuestions.length} • ${item.subject}${chap}`;
    }
    if (progEl) progEl.textContent = `${answeredCount}/${dailyQuestions.length} Answered`;
    if (qTextEl) qTextEl.textContent = item.q;

    const chosen = userAnswers[currentIdx];
    if (optsWrap) {
      optsWrap.innerHTML = (item.options || [])
        .map(
          (opt, idx) => `
            <button type="button" class="battle-opt-btn ${chosen === idx ? "selected" : ""}" data-dopt="${idx}">
              <span class="omr-circle">${LETTERS[idx]}</span>
              <span>${window.AB.escapeHtml(opt)}</span>
            </button>
          `
        )
        .join("");

      optsWrap.querySelectorAll("[data-dopt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          window.AB.sfx.click();
          const idx = Number(btn.getAttribute("data-dopt"));
          userAnswers[currentIdx] = idx;
          renderTestQuestion();
        });
      });
    }

    if (prevBtn) prevBtn.disabled = currentIdx <= 0;
    if (nextBtn) nextBtn.textContent = currentIdx >= dailyQuestions.length - 1 ? "Review / Submit →" : "Next →";

    renderNavStrip();
  }

  // =========================================================================
  // 5. SUBMIT DAILY TEST, AWARD XP & LOAD TODAY'S TOP 20 LEADERBOARD
  // =========================================================================
  async function submitDailyTest(isAuto = false) {
    if (testSubmitted) return;

    const answeredCount = userAnswers.filter((a) => a >= 0).length;
    const unanswered = dailyQuestions.length - answeredCount;
    if (!isAuto && unanswered > 0) {
      const ok = confirm(`Abhi ${unanswered} sawal chhoote hue hain. Kya aap test submit karna chahte hain?`);
      if (!ok) return;
    }

    testSubmitted = true;
    clearTimer();

    const elapsedSec = Math.max(1, Math.min(totalTimeSec, Math.round((Date.now() - startedAtMs) / 1000)));
    let correct = 0;
    let wrong = 0;
    let skipped = 0;

    dailyQuestions.forEach((q, idx) => {
      const ans = userAnswers[idx];
      if (ans < 0) skipped++;
      else if (ans === Number(q.ans)) correct++;
      else wrong++;
    });

    const total = dailyQuestions.length;
    const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
    // Score = 100 pts per right answer + speed tie-breaker
    const score = correct * 100 + Math.max(0, Math.round(((totalTimeSec - elapsedSec) / totalTimeSec) * 50));

    // Only award XP on first attempt today
    const prevSaved = getSavedAttempt(activeDateKey);
    const alreadyRewarded = !!(prevSaved && prevSaved.rewarded);
    const bonusXP = Math.max(0, Number(config.dailyBonusXP) || 50);
    const xpEarned = alreadyRewarded ? 0 : correct * 4 + (answeredCount > 0 ? bonusXP : 0);

    const resultRecord = {
      completed: true,
      rewarded: true,
      dateKey: activeDateKey,
      correct,
      wrong,
      skipped,
      total,
      accuracy,
      score,
      timeSec: elapsedSec,
      xpEarned,
      questions: dailyQuestions.map((q) => ({ q: q.q, options: q.options, ans: Number(q.ans), subject: q.subject, chapter: q.chapter || "" })),
      userAnswers: userAnswers.slice(),
      submittedAt: Date.now()
    };

    saveAttemptLocal(activeDateKey, resultRecord);
    renderHomeCard();
    showResultScreen(resultRecord);

    if (accuracy >= 70) window.AB.sfx.win();
    else window.AB.sfx.correct();

    // Sync to Firebase Today's Daily Leaderboard & Student XP (only on first attempt)
    const profile = window.AB.getStudentProfile();
    const uid = window.AB.getStudentId();
    if (!alreadyRewarded && profile && uid && window.AB.db && window.AB.isConfigured) {
      try {
        await window.AB.authReady;
        await window.AB.db.ref(`${window.AB.PATHS.dailyScores}/${activeDateKey}/${uid}`).set({
          uid,
          name: profile.name,
          district: profile.district || "Bihar",
          correct,
          total,
          accuracy,
          score,
          timeSec: elapsedSec,
          submittedAt: Date.now()
        });

        if (xpEarned > 0) {
          await window.AB.addStudentXP(xpEarned, { omrCorrect: correct, omrTotal: total });
          window.AB.toast(`🎉 Daily Challenge Complete! +${xpEarned} XP add ho gaya!`, "success", 3400);
        }
        loadTodayTop20(activeDateKey);
      } catch (err) {
        console.error("[DailyVVI] Score sync error:", err);
      }
    }
  }

  function showResultScreen(res) {
    document.getElementById("daily-play-view")?.classList.add("hidden");
    document.getElementById("daily-result-view")?.classList.remove("hidden");

    const titleEl = document.getElementById("daily-res-title");
    const subEl = document.getElementById("daily-res-sub");
    const xpBadge = document.getElementById("daily-res-xp");

    if (titleEl) {
      titleEl.textContent = res.accuracy >= 80 ? "🏆 Topper Performance!" : res.accuracy >= 50 ? "👏 Bahut Badhiya!" : "💪 Keep Practicing!";
    }
    if (subEl) {
      subEl.textContent = `Daily VVI Challenge (${formatDisplayDate(res.dateKey)}) • Time: ${formatMMSS(res.timeSec)}`;
    }
    if (xpBadge) {
      xpBadge.textContent = res.xpEarned > 0 ? `+${res.xpEarned} XP Earned` : `✅ Today's Attempt Saved`;
    }

    document.getElementById("daily-res-correct").textContent = `${res.correct}/${res.total}`;
    document.getElementById("daily-res-acc").textContent = `${res.accuracy}%`;
    document.getElementById("daily-res-score").textContent = `${res.score}`;

    const retryBtn = document.getElementById("daily-retry-btn");
    if (retryBtn) {
      retryBtn.classList.toggle("hidden", config.dailyOneAttempt !== false);
    }

    const appName = window.AB.CMS ? window.AB.CMS.getConfig().appName : "AskBoard Arena";
    const profile = window.AB.getStudentProfile();
    const shareMsg = `🎯 *${appName} — Daily VVI Challenge (${formatDisplayDate(res.dateKey)})*\n\n${profile ? profile.name : "Student"} ne score kiya:\n✅ *${res.correct}/${res.total} Sahi (${res.accuracy}%)*\n⏱️ Time: ${formatMMSS(res.timeSec)}\n\nKya tum mujhse zyada score kar sakte ho? Aaj ka test abhi do 👇\n${window.location.origin}${window.location.pathname}`;
    const waBtn = document.getElementById("daily-share-btn");
    if (waBtn) waBtn.href = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;

    reviewFilter = "all";
    renderDailyReview();
    loadTodayTop20(res.dateKey);
  }

  async function loadTodayTop20(dateKey) {
    const listEl = document.getElementById("daily-top20-list");
    if (!listEl || !window.AB.db || !window.AB.isConfigured) return;

    listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12px;padding:10px;">Loading today's Top 20...</div>`;
    try {
      await window.AB.authReady;
      const snap = await window.AB.db
        .ref(`${window.AB.PATHS.dailyScores}/${dateKey}`)
        .orderByChild("score")
        .limitToLast(20)
        .once("value");

      const myUid = window.AB.getStudentId();
      const sorted = Object.values(snap.val() || {})
        .filter((s) => s && s.name)
        .sort((a, b) => (b.score || 0) - (a.score || 0) || (a.timeSec || 9999) - (b.timeSec || 9999));

      if (!sorted.length) {
        listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12px;padding:10px;">Aaj ke pehle topper aap ban sakte hain!</div>`;
        return;
      }

      listEl.innerHTML = sorted
        .slice(0, 20)
        .map((s, i) => {
          const rank = i + 1;
          const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;
          const isMe = s.uid === myUid;
          return `
            <div class="lb-row ${isMe ? "me" : ""}">
              <div class="lb-left">
                <div class="lb-rank">${medal}</div>
                <div style="min-width:0;">
                  <div class="lb-name">${window.AB.escapeHtml(s.name)} ${isMe ? "(You)" : ""}</div>
                  <div class="lb-sub">${window.AB.escapeHtml(s.district || "Bihar")} • ${s.correct}/${s.total} (${s.accuracy}%) • ${formatMMSS(s.timeSec)}</div>
                </div>
              </div>
              <div class="lb-score">${s.score} pts</div>
            </div>
          `;
        })
        .join("");
    } catch (err) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12px;padding:10px;">Today's ranking load nahi ho payi.</div>`;
    }
  }

  function renderDailyReview() {
    const listEl = document.getElementById("daily-review-list");
    const allBtn = document.getElementById("daily-rev-all-btn");
    const wrongBtn = document.getElementById("daily-rev-wrong-btn");
    if (!listEl) return;

    const total = dailyQuestions.length;
    const mistakes = dailyQuestions.filter((q, idx) => userAnswers[idx] !== Number(q.ans)).length;

    if (allBtn) {
      allBtn.classList.toggle("active", reviewFilter === "all");
      allBtn.textContent = `All (${total})`;
    }
    if (wrongBtn) {
      wrongBtn.classList.toggle("active", reviewFilter === "wrong");
      wrongBtn.textContent = `Mistakes (${mistakes})`;
    }

    const rows = dailyQuestions
      .map((q, idx) => ({ q, idx, myAns: userAnswers[idx], isRight: userAnswers[idx] === Number(q.ans) }))
      .filter((r) => reviewFilter === "all" || !r.isRight);

    if (!rows.length) {
      listEl.innerHTML = `<div style="text-align:center;color:#10b981;font-size:12.5px;font-weight:800;padding:14px;">🎉 100% Perfect! Ek bhi galti nahi hui!</div>`;
      return;
    }

    listEl.innerHTML = rows
      .map((r) => {
        const cIdx = Number(r.q.ans);
        const rightText = `${LETTERS[cIdx]}. ${window.AB.escapeHtml((r.q.options && r.q.options[cIdx]) || "")}`;
        const myText =
          r.myAns >= 0
            ? `${LETTERS[r.myAns]}. ${window.AB.escapeHtml((r.q.options && r.q.options[r.myAns]) || "")}`
            : "⏭️ Skipped";

        return `
          <div class="review-item ${r.isRight ? "is-right" : "is-wrong"}">
            <div class="review-q-head">
              <span style="font-size:11px;color:var(--text-sub);font-weight:700;">Q.${r.idx + 1} • ${window.AB.escapeHtml(r.q.subject || "VVI")}</span>
              <span style="font-size:11px;font-weight:800;color:${r.isRight ? "#10b981" : "#ef4444"};">${r.isRight ? "✅ Sahi" : "❌ Galat"}</span>
            </div>
            <div class="review-q-text">${window.AB.escapeHtml(r.q.q)}</div>
            ${!r.isRight ? `<div class="review-ans-line wrong-line">Aapka Jawab: <strong>${myText}</strong></div>` : ""}
            <div class="review-ans-line right-line">Sahi Jawab: <strong>${rightText}</strong></div>
          </div>
        `;
      })
      .join("");
  }

  // =========================================================================
  // 6. REALTIME SYNC & EVENTS
  // =========================================================================
  function onConfigUpdate(newCfg) {
    if (!newCfg) return;
    config = Object.assign({}, config, newCfg);
    renderHomeCard();
  }

  async function initDailyVVI() {
    if (!document.getElementById("daily-vvi-card")) return;

    document.getElementById("daily-start-btn")?.addEventListener("click", openDailyModal);
    document.getElementById("daily-close-btn")?.addEventListener("click", closeDailyModal);
    document.getElementById("daily-close-res-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      document.getElementById("daily-vvi-modal")?.classList.add("hidden");
    });

    document.getElementById("daily-prev-btn")?.addEventListener("click", () => {
      if (currentIdx > 0) {
        window.AB.sfx.click();
        currentIdx--;
        renderTestQuestion();
      }
    });

    document.getElementById("daily-next-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      if (currentIdx < dailyQuestions.length - 1) {
        currentIdx++;
        renderTestQuestion();
      } else {
        submitDailyTest(false);
      }
    });

    document.getElementById("daily-submit-btn")?.addEventListener("click", () => submitDailyTest(false));

    document.getElementById("daily-retry-btn")?.addEventListener("click", () => {
      if (config.dailyOneAttempt !== false) return;
      localStorage.removeItem(getLocalAttemptKey(activeDateKey));
      openDailyModal();
    });

    document.getElementById("daily-rev-all-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      reviewFilter = "all";
      renderDailyReview();
    });
    document.getElementById("daily-rev-wrong-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      reviewFilter = "wrong";
      renderDailyReview();
    });

    if (window.AB.CMS) {
      onConfigUpdate(window.AB.CMS.getConfig());
    } else {
      renderHomeCard();
    }

    if (!window.AB.db || !window.AB.isConfigured) return;
    await window.AB.authReady;

    window.AB.db.ref(window.AB.PATHS.subjects).on("value", (snap) => {
      const raw = snap.val();
      if (raw && typeof raw === "object" && Object.keys(raw).length > 0) {
        enabledSubjectsCache = Object.entries(raw)
          .map(([id, val]) => ({ id, ...val }))
          .filter((s) => s && s.name && s.enabled !== false)
          .sort((a, b) => (a.order || 999) - (b.order || 999));
      } else {
        enabledSubjectsCache = DEFAULT_SUBJECTS.slice();
      }
      renderHomeCard();
    });

    window.AB.db.ref(window.AB.PATHS.questions).on("value", (snap) => {
      const raw = snap.val() || {};
      allQuestionsCache = Object.entries(raw)
        .map(([id, val]) => Object.assign({ id }, val))
        .filter((q) => q && q.q && Array.isArray(q.options) && q.options.length === 4);
      renderHomeCard();
    });
  }

  document.addEventListener("DOMContentLoaded", initDailyVVI);

  window.AB = window.AB || {};
  window.AB.DailyVVI = {
    onConfigUpdate,
    renderHomeCard
  };
})();
