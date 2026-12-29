/**
 * AskBoard Arena — Teacher Live Cockpit Engine
 * Flat Root File: teacher.js
 * High-Scale Optimized (500-700+ Students) + Board-Safe Draggable PiP Remote:
 * - Zero Answer Leak: PiP & live toasts NEVER show the answer before Reveal
 * - Finger/Stylus Draggable Floating PiP Remote (clamped inside screen)
 * - Native Always-on-Top Document PiP on Windows/Desktop Chrome & Edge
 * - Top 20 Live Scores query + Lightweight presence online count + Integer Live Likes
 */

(function () {
  'use strict';

  const LETTERS = ["A", "B", "C", "D"];
  const CHAPTERS_PATH = "askboard/chapters";
  const SUBJECTS_PATH = "askboard/subjects";
  const DOUBTS_PATH = "askboard/liveDoubts";
  const LIKES_COUNT_PATH = "askboard/liveLikesCount";
  const DEFAULT_CHAPTER = "General";
  const QUEUE_STORAGE_KEY = "ab_teacher_answer_queue_v1";

  const DEFAULT_SUBJECTS = [
    { id: "physics", name: "Physics", icon: "⚡", enabled: true, order: 1 },
    { id: "chemistry", name: "Chemistry", icon: "🧪", enabled: true, order: 2 },
    { id: "biology", name: "Biology", icon: "🧬", enabled: true, order: 3 },
    { id: "maths", name: "Maths", icon: "📐", enabled: true, order: 4 },
    { id: "hindi", name: "Hindi", icon: "📖", enabled: true, order: 5 },
    { id: "english", name: "English", icon: "🔤", enabled: true, order: 6 }
  ];

  let serverTimeOffset = 0;
  let currentSession = null;
  let selectedCorrectIdx = 0;
  let teacherTimerInterval = null;
  let activeAnswersRef = null;
  let activeAnswersQId = null;
  let autoRevealedQId = null;

  let activeLikesRef = null;
  let activeLikesVidId = "";
  let onlineStudentsCount = 0;
  let lastPollAnswersObj = {};
  let lastScoresObj = {};

  let subjectsCache = DEFAULT_SUBJECTS.slice();
  let doubtsCache = [];
  let doubtFilter = "pending";
  let doubtsInitialLoaded = false;
  let lastKnownDoubtCount = 0;

  let chaptersCache = [];
  let qBankCache = [];
  let filteredQBankCache = [];
  let currentQBankIdx = -1;

  let pipWindow = null;
  let pipFallbackOpen = false;
  let pipActiveTab = "poll";
  let pipWidgetEl = null;
  let pipHostEl = null;

  let answerQueue = {
    items: [],
    nextIdx: 0,
    lastPushedIdx: -1,
    subject: "Physics",
    duration: 30,
    autoReveal: false,
    sourceLabel: ""
  };

  function bindServerTimeOffset() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    window.AB.db.ref(".info/serverTimeOffset").on("value", (snap) => {
      serverTimeOffset = Number(snap.val()) || 0;
    });
  }

  function getServerNow() {
    return Date.now() + serverTimeOffset;
  }

  function normChap(c) {
    const clean = String(c || "").trim();
    return clean || DEFAULT_CHAPTER;
  }

  function isDoubtsCurrentlyEnabled() {
    return !currentSession || currentSession.doubtsEnabled !== false;
  }

  function pipEl(id) {
    return pipWidgetEl ? pipWidgetEl.querySelector(`#${id}`) : null;
  }

  function extractYouTubeId(input) {
    if (!input || typeof input !== "string") return "";
    const raw = input.trim();
    if (!raw) return "";
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;

    const patterns = [
      /(?:youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/watch\?v=)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/watch\?.*&v=)([a-zA-Z0-9_-]{11})/,
      /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/
    ];
    for (const re of patterns) {
      const m = raw.match(re);
      if (m && m[1]) return m[1];
    }
    return "";
  }

  function renderDynamicSubjectSelects() {
    const list = subjectsCache.length ? subjectsCache : DEFAULT_SUBJECTS;

    document.querySelectorAll("select[data-dynamic-subjects]").forEach((sel) => {
      const prev = sel.value || answerQueue.subject || list[0].name;
      sel.innerHTML = list
        .map((s) => `<option value="${window.AB.escapeHtml(s.name)}">${window.AB.escapeHtml(s.name)}</option>`)
        .join("");
      const exists = list.some((s) => s.name === prev);
      sel.value = exists ? prev : list[0].name;
    });

    document.querySelectorAll("select[data-dynamic-subjects-all]").forEach((sel) => {
      const prev = sel.value || "All";
      sel.innerHTML =
        `<option value="All">All Subjects</option>` +
        list
          .map(
            (s) =>
              `<option value="${window.AB.escapeHtml(s.name)}">${window.AB.escapeHtml(s.icon || "📘")} ${window.AB.escapeHtml(s.name)}</option>`
          )
          .join("");
      const exists = prev === "All" || list.some((s) => s.name === prev);
      sel.value = exists ? prev : "All";
    });
  }

  // =========================================================================
  // BOARD-SAFE DRAGGABLE SQUARE PiP REMOTE (ZERO ANSWER LEAK)
  // =========================================================================
  function enablePiPDrag() {
    if (!pipHostEl || !pipWidgetEl) return;
    const handle = pipWidgetEl.querySelector(".pip-head");
    if (!handle) return;

    handle.style.cursor = "grab";
    handle.style.touchAction = "none";
    handle.style.userSelect = "none";
    handle.title = "Drag to move anywhere";

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    const getPoint = (e) => {
      if (e.touches && e.touches.length) {
        return { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
      return { x: e.clientX, y: e.clientY };
    };

    const onStart = (e) => {
      if (pipWindow && !pipWindow.closed) return;
      if (e.target && e.target.closest("#pip-close-btn")) return;

      const pt = getPoint(e);
      const rect = pipHostEl.getBoundingClientRect();
      dragging = true;
      startX = pt.x;
      startY = pt.y;
      origLeft = rect.left;
      origTop = rect.top;

      pipHostEl.style.left = `${origLeft}px`;
      pipHostEl.style.top = `${origTop}px`;
      pipHostEl.style.right = "auto";
      pipHostEl.style.bottom = "auto";
      handle.style.cursor = "grabbing";
    };

    const onMove = (e) => {
      if (!dragging) return;
      if (e.cancelable) e.preventDefault();

      const pt = getPoint(e);
      const rect = pipHostEl.getBoundingClientRect();
      const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
      const maxTop = Math.max(8, window.innerHeight - rect.height - 8);

      const nextLeft = Math.min(maxLeft, Math.max(8, origLeft + (pt.x - startX)));
      const nextTop = Math.min(maxTop, Math.max(8, origTop + (pt.y - startY)));

      pipHostEl.style.left = `${nextLeft}px`;
      pipHostEl.style.top = `${nextTop}px`;
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      handle.style.cursor = "grab";
    };

    handle.addEventListener("mousedown", onStart);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onEnd);

    handle.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
  }

  function switchPiPTab(tabName) {
    pipActiveTab = tabName || "poll";
    if (!pipWidgetEl) return;

    pipWidgetEl.querySelectorAll("[data-pip-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-pip-tab") === pipActiveTab);
    });

    ["poll", "top10", "doubts"].forEach((t) => {
      const pane = pipEl(`pip-pane-${t}`);
      if (pane) pane.classList.toggle("hidden", t !== pipActiveTab);
    });
  }

  function updatePiPHeaderAndControls() {
    if (!pipWidgetEl) return;

    const qBadge = pipEl("pip-q-badge");
    const onlineEl = pipEl("pip-online");
    const hintEl = pipEl("pip-next-hint");
    const nextBtn = pipEl("pip-next-btn");
    const revealBtn = pipEl("pip-reveal-btn");

    if (onlineEl) onlineEl.textContent = onlineStudentsCount;

    const total = answerQueue.items.length;
    const nextIdx = Math.max(0, Math.min(answerQueue.nextIdx, total));
    const curNum = currentSession && currentSession.qNumber ? currentSession.qNumber : 0;

    if (qBadge) {
      qBadge.textContent = total > 0
        ? `Q.${curNum || nextIdx}/${total}`
        : curNum > 0
          ? `Q.${curNum}`
          : "Q.-";
    }

    if (revealBtn) {
      revealBtn.disabled = !(currentSession && currentSession.status === "active");
    }

    if (total > 0) {
      if (nextIdx >= total) {
        if (nextBtn) {
          nextBtn.disabled = true;
          nextBtn.textContent = `🎉 All ${total} Done!`;
        }
        if (hintEl) hintEl.textContent = `Sabhi ${total} sawal complete ho gaye.`;
      } else {
        const nextItem = answerQueue.items[nextIdx];
        if (nextBtn) {
          nextBtn.disabled = false;
          nextBtn.textContent = `🚀 NEXT: Q.${nextIdx + 1} / ${total}`;
        }
        if (hintEl) {
          const shortQ = nextItem.q ? ` • ${nextItem.q}` : ` • ${answerQueue.duration}s Timer`;
          hintEl.textContent = `Ready: Q.${nextIdx + 1}/${total}${shortQ}`;
        }
      }
    } else {
      if (nextBtn) {
        nextBtn.disabled = false;
        nextBtn.textContent = `🚀 Push Current Q`;
      }
      if (hintEl) {
        hintEl.textContent = "Drag header to move • Queue ya Form se Push karein";
      }
    }
  }

  function renderPiPPoll(answersObj, session) {
    const pane = pipEl("pip-pane-poll");
    if (!pane) return;

    const counts = [0, 0, 0, 0];
    const entries = Object.values(answersObj || {});
    entries.forEach((item) => {
      const c = Number(item && item.choice);
      if (c >= 0 && c <= 3) counts[c]++;
    });

    const total = entries.length;
    const correctIdx = session && session.correctIndex !== undefined ? Number(session.correctIndex) : -1;
    const isRevealed = !!(session && session.status === "revealed");
    const isIdle = !session || session.status === "idle";

    if (isIdle && !total) {
      pane.innerHTML = `<div style="text-align:center;color:#94a3b8;padding:12px 4px;">Push karte hi live poll dikhega.</div>`;
      return;
    }

    let revealBanner = "";
    if (isRevealed && correctIdx >= 0 && correctIdx <= 3) {
      const rightPct = total > 0 ? Math.round((counts[correctIdx] / total) * 100) : 0;
      revealBanner = `
        <div style="padding:6px 8px;border-radius:8px;background:rgba(16,185,129,0.18);border:1px solid rgba(16,185,129,0.45);color:#6ee7b7;font-weight:800;font-size:11.5px;margin-bottom:8px;text-align:center;">
          ✅ Sahi Jawab: Option ${LETTERS[correctIdx]} (${rightPct}% Sahi • ${total} Votes)
        </div>
      `;
    }

    pane.innerHTML =
      revealBanner +
      LETTERS.map((letter, idx) => {
        const count = counts[idx];
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        const showAsCorrect = isRevealed && idx === correctIdx;
        return `
          <div class="pip-poll-row">
            <div class="pip-poll-head">
              <span><strong>${letter}</strong>${showAsCorrect ? ' <span style="color:#6ee7b7;">✓</span>' : ""}</span>
              <span>${pct}% (${count})</span>
            </div>
            <div class="pip-poll-track">
              <div class="pip-poll-fill ${showAsCorrect ? "is-correct" : ""}" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      }).join("");
  }

  function renderPiPTop10(scoresObj) {
    const pane = pipEl("pip-pane-top10");
    if (!pane) return;

    const sorted = Object.values(scoresObj || {})
      .filter((s) => s && s.name)
      .sort((a, b) => {
        if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
        return (a.totalTimeMs || 0) - (b.totalTimeMs || 0);
      });

    if (!sorted.length) {
      pane.innerHTML = `<div style="text-align:center;color:#94a3b8;padding:12px 4px;">Abhi koi live score nahi hai.</div>`;
      return;
    }

    pane.innerHTML = sorted
      .slice(0, 10)
      .map((s, i) => {
        const rank = i + 1;
        const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;
        return `
          <div class="pip-top-row">
            <div style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              <strong style="margin-right:4px;">${medal}</strong>
              <span>${window.AB.escapeHtml(s.name)}</span>
              <span style="font-size:10px;color:#94a3b8;margin-left:3px;">(${s.correct || 0}/${s.attempted || 0})</span>
            </div>
            <strong style="color:#fbbf24;flex-shrink:0;">${s.score || 0}</strong>
          </div>
        `;
      })
      .join("");
  }

  function renderPiPDoubts() {
    const pane = pipEl("pip-pane-doubts");
    const tabBtn = pipWidgetEl ? pipWidgetEl.querySelector('[data-pip-tab="doubts"]') : null;
    const pending = doubtsCache.filter((d) => d.status !== "solved");

    if (tabBtn) tabBtn.textContent = pending.length > 0 ? `✋ (${pending.length})` : "✋ Doubts";
    if (!pane) return;

    if (!pending.length) {
      pane.innerHTML = `<div style="text-align:center;color:#94a3b8;padding:12px 4px;">✅ Koi pending doubt nahi hai.</div>`;
      return;
    }

    pane.innerHTML = pending
      .slice(0, 8)
      .map(
        (d) => `
          <div style="padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.06);border-left:2.5px solid #fbbf24;margin-bottom:5px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px;">
              <strong style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${window.AB.escapeHtml(d.name || "Student")}</strong>
              <button type="button" data-pip-solve="${window.AB.escapeHtml(d.id)}" style="padding:2px 6px;border-radius:5px;border:1px solid rgba(16,185,129,0.5);background:rgba(16,185,129,0.18);color:#6ee7b7;font-size:10px;font-weight:800;cursor:pointer;flex-shrink:0;">✅ Done</button>
            </div>
            <div style="font-size:11px;color:#e2e8f0;line-height:1.35;word-break:break-word;">${window.AB.escapeHtml(d.text)}</div>
          </div>
        `
      )
      .join("");

    pane.querySelectorAll("[data-pip-solve]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-pip-solve");
        try {
          await window.AB.db.ref(`${DOUBTS_PATH}/${id}`).update({ status: "solved", solvedAt: Date.now() });
          window.AB.sfx.click();
        } catch (err) {}
      });
    });
  }

  function restorePiPWidgetToHost() {
    if (pipHostEl && pipWidgetEl && pipWidgetEl.parentNode !== pipHostEl) {
      pipHostEl.appendChild(pipWidgetEl);
    }
    if (pipHostEl) pipHostEl.classList.add("hidden");
    pipFallbackOpen = false;
  }

  function closeBoardPiP() {
    if (pipWindow && !pipWindow.closed) pipWindow.close();
    pipWindow = null;
    restorePiPWidgetToHost();
  }

  async function openBoardPiP() {
    if (!pipWidgetEl || !pipHostEl) return;
    window.AB.sfx.click();

    updatePiPHeaderAndControls();
    renderPiPPoll(lastPollAnswersObj, currentSession);
    renderPiPTop10(lastScoresObj);
    renderPiPDoubts();

    if ("documentPictureInPicture" in window) {
      try {
        if (pipWindow && !pipWindow.closed) {
          pipWindow.focus();
          return;
        }
        pipWindow = await window.documentPictureInPicture.requestWindow({ width: 340, height: 455 });

        const accentVal = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#00f0ff";
        const accentRgb = getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim() || "0, 240, 255";

        const baseStyle = pipWindow.document.createElement("style");
        baseStyle.textContent = `
          :root { --accent: ${accentVal}; --accent-rgb: ${accentRgb}; }
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body { background: #090d16; padding: 8px; font-family: 'Inter', system-ui, sans-serif; overflow-x: hidden; }
        `;
        pipWindow.document.head.appendChild(baseStyle);

        document.querySelectorAll('link[rel="stylesheet"]').forEach((lnk) => {
          const clone = pipWindow.document.createElement("link");
          clone.rel = "stylesheet";
          clone.href = lnk.href;
          pipWindow.document.head.appendChild(clone);
        });
        document.querySelectorAll("style").forEach((st) => {
          const clone = pipWindow.document.createElement("style");
          clone.textContent = st.textContent;
          pipWindow.document.head.appendChild(clone);
        });

        pipHostEl.classList.add("hidden");
        pipWindow.document.body.appendChild(pipWidgetEl);

        pipWindow.addEventListener("pagehide", () => {
          pipWindow = null;
          restorePiPWidgetToHost();
        });

        window.AB.toast("🪟 Board PiP ON (Answers Hidden till Reveal)!", "success", 2600);
        return;
      } catch (err) {
        console.warn("[Teacher PiP] Native PiP fallback:", err);
      }
    }

    pipFallbackOpen = !pipFallbackOpen;
    if (pipHostEl.contains(pipWidgetEl)) {
      pipHostEl.classList.toggle("hidden", !pipFallbackOpen);
    } else {
      pipHostEl.appendChild(pipWidgetEl);
      pipHostEl.classList.remove("hidden");
      pipFallbackOpen = true;
    }
    if (pipFallbackOpen) {
      window.AB.toast("🪟 Floating Remote ON — header pakad kar kahin bhi drag karein!", "info", 2600);
    }
  }

  function initPiPControls() {
    pipHostEl = document.getElementById("t-pip-host");
    pipWidgetEl = document.getElementById("t-pip-widget");
    if (!pipWidgetEl) return;

    enablePiPDrag();

    pipEl("pip-close-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      closeBoardPiP();
    });

    pipEl("pip-next-btn")?.addEventListener("click", () => {
      if (answerQueue.items.length > 0) pushNextFromQueue();
      else executeQuestionPush({ rapidMode: false });
    });

    pipEl("pip-reveal-btn")?.addEventListener("click", () => revealCurrentAnswer(false));
    pipEl("pip-wait-btn")?.addEventListener("click", () => setSessionIdle());

    pipWidgetEl.querySelectorAll("[data-pip-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AB.sfx.click();
        switchPiPTab(btn.getAttribute("data-pip-tab"));
      });
    });

    document.getElementById("t-open-pip-btn")?.addEventListener("click", openBoardPiP);
    document.getElementById("tq-open-pip-btn")?.addEventListener("click", openBoardPiP);
  }

  // =========================================================================
  // PIN GATE
  // =========================================================================
  function initPinGate() {
    const gate = document.getElementById("teacher-pin-gate");
    const shell = document.getElementById("teacher-app-shell");
    const form = document.getElementById("teacher-pin-form");
    const input = document.getElementById("teacher-pin-input");
    const lockBtn = document.getElementById("teacher-lock-btn");

    if (!gate || !shell) return;

    const unlockUI = () => {
      sessionStorage.setItem("ab_teacher_unlocked", "1");
      gate.classList.add("hidden");
      shell.classList.remove("hidden");
      startTeacherRealtimeListeners();
    };

    if (sessionStorage.getItem("ab_teacher_unlocked") === "1") unlockUI();

    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const entered = String(input ? input.value : "").trim();
      if (!entered) {
        window.AB.toast("Teacher PIN daalein!", "warn");
        return;
      }

      let validTeacherPin = window.AB.DEFAULT_CONFIG.teacherPin;
      let validAdminPin = window.AB.DEFAULT_CONFIG.adminPin;

      if (window.AB.db && window.AB.isConfigured) {
        try {
          if (window.AB.authReady) await window.AB.authReady;
          const snap = await window.AB.db.ref(window.AB.PATHS.config).once("value");
          const cfg = snap.val();
          if (cfg) {
            if (cfg.teacherPin) validTeacherPin = String(cfg.teacherPin);
            if (cfg.adminPin) validAdminPin = String(cfg.adminPin);
          }
        } catch (err) {}
      }

      if (entered === validTeacherPin || entered === validAdminPin) {
        window.AB.sfx.correct();
        if (input) input.value = "";
        unlockUI();
        window.AB.toast("🎙️ Teacher Live Cockpit Unlocked!", "success");
      } else {
        window.AB.sfx.wrong();
        window.AB.toast("❌ Galat Teacher PIN!", "error");
        if (input) {
          input.value = "";
          input.focus();
        }
      }
    });

    lockBtn?.addEventListener("click", () => {
      window.AB.sfx.click();
      closeBoardPiP();
      sessionStorage.removeItem("ab_teacher_unlocked");
      window.location.reload();
    });
  }

  // =========================================================================
  // YOUTUBE LIVE + INTEGER LIKES + DOUBTS
  // =========================================================================
  function updateLiveLikesUI(count) {
    document.querySelectorAll("[data-live-likes-count]").forEach((el) => {
      el.textContent = Math.max(0, Number(count) || 0);
    });
  }

  function detachLikesListener() {
    if (activeLikesRef) {
      activeLikesRef.off();
      activeLikesRef = null;
      activeLikesVidId = "";
    }
    updateLiveLikesUI(0);
  }

  function syncLikesListenerForVideo(vidId) {
    if (!window.AB.db || !window.AB.isConfigured) return;
    if (!vidId) {
      detachLikesListener();
      return;
    }
    if (activeLikesVidId === vidId) return;
    detachLikesListener();
    activeLikesVidId = vidId;
    activeLikesRef = window.AB.db.ref(`${LIKES_COUNT_PATH}/${vidId}`);
    activeLikesRef.on("value", (snap) => updateLiveLikesUI(Number(snap.val()) || 0));
  }

  async function saveYouTubeLiveUrl(clearIt = false) {
    if (!window.AB.db || !window.AB.isConfigured) {
      window.AB.toast("Firebase configured nahi hai!", "error");
      return;
    }
    const urlInp = document.getElementById("t-yt-url");
    if (clearIt) {
      try {
        await window.AB.db.ref(window.AB.PATHS.liveSession).update({ youtubeUrl: "" });
        if (urlInp) urlInp.value = "";
        detachLikesListener();
        window.AB.sfx.click();
        window.AB.toast("📺 YouTube Live video hata diya gaya.", "info");
      } catch (err) {
        window.AB.toast("Video remove error!", "error");
      }
      return;
    }

    const rawUrl = urlInp ? urlInp.value.trim() : "";
    const vidId = extractYouTubeId(rawUrl);
    if (!vidId) {
      window.AB.sfx.wrong();
      window.AB.toast("❌ Valid YouTube Live URL ya Video ID paste karein!", "warn");
      return;
    }

    try {
      await window.AB.db.ref(window.AB.PATHS.liveSession).update({ youtubeUrl: `https://www.youtube.com/watch?v=${vidId}` });
      window.AB.sfx.correct();
      window.AB.toast("📺 YouTube Live sabhi students ke OMR screen par LIVE ho gaya!", "success");
    } catch (err) {
      window.AB.toast("YouTube link save nahi ho paya!", "error");
    }
  }

  function renderTeacherDoubts() {
    const listEl = document.getElementById("t-doubts-list");
    const badgeEl = document.getElementById("t-doubt-pending-badge");
    const pendBtn = document.getElementById("t-doubt-filter-pending");
    const allBtn = document.getElementById("t-doubt-filter-all");

    const pendingCount = doubtsCache.filter((d) => d.status !== "solved").length;
    const totalCount = doubtsCache.length;

    if (badgeEl) {
      badgeEl.textContent = `${pendingCount} Pending`;
      badgeEl.style.color = pendingCount > 0 ? "#fde68a" : "var(--text-sub)";
      badgeEl.style.borderColor = pendingCount > 0 ? "rgba(245,158,11,0.45)" : "";
    }
    document.querySelectorAll("[data-live-doubts-count]").forEach((el) => {
      el.textContent = pendingCount;
    });
    if (pendBtn) {
      pendBtn.classList.toggle("active", doubtFilter === "pending");
      pendBtn.textContent = `⏳ Pending (${pendingCount})`;
    }
    if (allBtn) {
      allBtn.classList.toggle("active", doubtFilter === "all");
      allBtn.textContent = `📋 All (${totalCount})`;
    }

    renderPiPDoubts();
    if (!listEl) return;

    const visible = doubtFilter === "pending" ? doubtsCache.filter((d) => d.status !== "solved") : doubtsCache.slice();
    if (!visible.length) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12.5px;padding:18px 8px;">${doubtFilter === "pending" ? "✅ Koi pending doubt nahi hai!" : "Abhi tak koi student doubt nahi aaya hai."}</div>`;
      return;
    }

    listEl.innerHTML = visible
      .map((d) => {
        const isSolved = d.status === "solved";
        const timeStr = window.AB.formatTimeAgo ? window.AB.formatTimeAgo(d.createdAt) : "Just now";
        const qTag = d.qNumber ? ` • Q.${d.qNumber}` : "";
        const userTag = d.username ? ` <span style="color:var(--accent);font-weight:700;">@${window.AB.escapeHtml(d.username)}</span>` : "";

        return `
          <div class="t-doubt-item ${isSolved ? "is-solved" : ""}">
            <div class="t-doubt-head">
              <div style="min-width:0;">
                <div class="t-doubt-stu">${window.AB.escapeHtml(d.name || "Student")}${userTag}</div>
                <div class="t-doubt-meta">📍 ${window.AB.escapeHtml(d.district || "Bihar")}${qTag} • ${window.AB.escapeHtml(timeStr)}</div>
              </div>
              <span class="t-doubt-pill ${isSolved ? "solved" : "pending"}">${isSolved ? "✅ Solved" : "⏳ Pending"}</span>
            </div>
            <div class="t-doubt-text">${window.AB.escapeHtml(d.text)}</div>
            <div class="t-doubt-actions">
              <button type="button" class="mini-btn" data-toggle-doubt="${window.AB.escapeHtml(d.id)}" data-next-status="${isSolved ? "pending" : "solved"}" style="${isSolved ? "" : "color:#6ee7b7;border-color:rgba(16,185,129,0.45);"}">${isSolved ? "↩️ Mark Pending" : "✅ Mark Solved"}</button>
              <button type="button" class="mini-btn danger" data-del-doubt="${window.AB.escapeHtml(d.id)}">🗑️ Delete</button>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-toggle-doubt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-toggle-doubt");
        const nextStatus = btn.getAttribute("data-next-status") || "solved";
        try {
          await window.AB.db.ref(`${DOUBTS_PATH}/${id}`).update({
            status: nextStatus,
            solvedAt: nextStatus === "solved" ? Date.now() : null
          });
          window.AB.sfx.click();
        } catch (err) {}
      });
    });

    listEl.querySelectorAll("[data-del-doubt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-doubt");
        try {
          await window.AB.db.ref(`${DOUBTS_PATH}/${id}`).remove();
          window.AB.sfx.click();
        } catch (err) {}
      });
    });
  }

  async function toggleDoubtsEnabled(enabled) {
    if (!window.AB.db || !window.AB.isConfigured) return;
    try {
      await window.AB.db.ref(window.AB.PATHS.liveSession).update({ doubtsEnabled: !!enabled });
      window.AB.sfx.click();
      window.AB.toast(enabled ? "🟢 Student Doubt Box OPEN!" : "🔴 Student Doubt Box PAUSED.", "info", 2000);
    } catch (err) {}
  }

  async function clearAllDoubts() {
    if (!window.AB.db || !window.AB.isConfigured || !doubtsCache.length) return;
    if (!confirm(`Kya aap sabhi ${doubtsCache.length} student doubts clear karna chahte hain?`)) return;
    try {
      await window.AB.db.ref(DOUBTS_PATH).remove();
      window.AB.sfx.click();
      window.AB.toast("🧹 Sabhi doubts clear ho gaye.", "info");
    } catch (err) {}
  }

  // =========================================================================
  // PRE-SET ANSWER KEY QUEUE
  // =========================================================================
  function saveQueueToStorage() {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(answerQueue));
    } catch (e) {}
  }

  function loadQueueFromStorage() {
    try {
      const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items)) {
        answerQueue = Object.assign({ items: [], nextIdx: 0, lastPushedIdx: -1, subject: "Physics", duration: 30, autoReveal: false, sourceLabel: "" }, parsed);
      }
    } catch (e) {}
  }

  function parseAnswerKeyString(rawInput) {
    const raw = String(rawInput || "").trim();
    if (!raw) return [];
    const strippedSeps = raw.replace(/[\s,;|\/\-]+/g, "");
    if (/^[A-Da-d]+$/.test(strippedSeps)) {
      return strippedSeps.toUpperCase().split("").map((ch) => ({ ans: LETTERS.indexOf(ch) }));
    }
    const cleaned = raw.replace(/\b(?:answers?|ans|options?|opt|correct|keys?|questions?|ques|sawal|no|sr|ch|chapter)\b/gi, " ");
    const results = [];
    const regex = /(?:^|[^A-Za-z])([A-Da-d])(?=[^A-Za-z]|$)/g;
    let m;
    while ((m = regex.exec(cleaned)) !== null) {
      const idx = LETTERS.indexOf(m[1].toUpperCase());
      if (idx >= 0 && idx <= 3) results.push({ ans: idx });
    }
    return results;
  }

  function renderQueueUI() {
    const setupPanel = document.getElementById("tq-setup-panel");
    const runnerPanel = document.getElementById("tq-runner-panel");
    const countBadge = document.getElementById("tq-status-badge");
    const subjEl = document.getElementById("tq-subject");
    const durEl = document.getElementById("tq-duration");
    const autoRevEl = document.getElementById("tq-auto-reveal");

    if (subjEl && answerQueue.subject) {
      if (Array.from(subjEl.options).some((o) => o.value === answerQueue.subject)) subjEl.value = answerQueue.subject;
    }
    if (durEl && answerQueue.duration) durEl.value = String(answerQueue.duration);
    if (autoRevEl) autoRevEl.checked = !!answerQueue.autoReveal;

    const total = answerQueue.items.length;
    if (!total) {
      setupPanel?.classList.remove("hidden");
      runnerPanel?.classList.add("hidden");
      if (countBadge) countBadge.textContent = "Not Set";
      updatePiPHeaderAndControls();
      return;
    }

    setupPanel?.classList.add("hidden");
    runnerPanel?.classList.remove("hidden");

    const nextIdx = Math.max(0, Math.min(answerQueue.nextIdx, total));
    const isFinished = nextIdx >= total;
    if (countBadge) countBadge.textContent = `${Math.min(nextIdx, total)} / ${total}`;

    const metaEl = document.getElementById("tq-runner-meta");
    if (metaEl) metaEl.textContent = `${answerQueue.sourceLabel || `${answerQueue.subject} • ${answerQueue.duration}s`} • Total ${total} Qs`;

    const pushNextBtn = document.getElementById("tq-push-next-btn");
    const nextHintEl = document.getElementById("tq-next-hint");
    const prevBtn = document.getElementById("tq-prev-btn");
    if (prevBtn) prevBtn.disabled = nextIdx <= 0;

    if (isFinished) {
      if (pushNextBtn) {
        pushNextBtn.disabled = true;
        pushNextBtn.textContent = `🎉 Sabhi ${total} Questions Complete!`;
      }
      if (nextHintEl) nextHintEl.innerHTML = `Sabhi ${total} sawal push ho chuke hain.`;
    } else {
      const nextItem = answerQueue.items[nextIdx];
      if (pushNextBtn) {
        pushNextBtn.disabled = false;
        pushNextBtn.textContent = `🚀 Push Next: Q.${nextIdx + 1} / ${total}`;
      }
      if (nextHintEl) {
        const previewQ = nextItem.q
          ? `<div style="margin-top:3px;color:var(--text-main);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${window.AB.escapeHtml(nextItem.q)}</div>`
          : "";
        nextHintEl.innerHTML = `Agla Sawal: <strong>Q.${nextIdx + 1}</strong> • Pre-Set Ans: <strong style="color:#6ee7b7;">Option ${LETTERS[nextItem.ans] || "A"}</strong>${previewQ}`;
      }
    }

    const stripEl = document.getElementById("tq-preview-strip");
    if (stripEl) {
      const start = Math.max(0, nextIdx - 1);
      const slice = answerQueue.items.slice(start, start + 8);
      stripEl.innerHTML = slice
        .map((it, offset) => {
          const idx = start + offset;
          let cls = "tq-chip";
          if (idx === nextIdx) cls += " is-next";
          else if (idx === answerQueue.lastPushedIdx) cls += " is-live";
          return `<button type="button" class="${cls}" data-tq-jump="${idx}">Q.${idx + 1}: <strong>${LETTERS[it.ans]}</strong></button>`;
        })
        .join("");

      stripEl.querySelectorAll("[data-tq-jump]").forEach((btn) => {
        btn.addEventListener("click", () => {
          window.AB.sfx.click();
          const idx = Number(btn.getAttribute("data-tq-jump"));
          if (idx >= 0 && idx < answerQueue.items.length) {
            answerQueue.nextIdx = idx;
            saveQueueToStorage();
            renderQueueUI();
          }
        });
      });
    }

    updatePiPHeaderAndControls();
  }

  function buildQueueFromTextarea() {
    const inp = document.getElementById("tq-key-input");
    const subjEl = document.getElementById("tq-subject");
    const durEl = document.getElementById("tq-duration");
    const autoRevEl = document.getElementById("tq-auto-reveal");

    const parsed = parseAnswerKeyString(inp ? inp.value : "");
    if (!parsed.length) {
      window.AB.sfx.wrong();
      window.AB.toast("❌ Koi valid Answer Key (A, B, C, D) detect nahi hui!", "warn");
      return;
    }

    answerQueue.items = parsed;
    answerQueue.nextIdx = 0;
    answerQueue.lastPushedIdx = -1;
    answerQueue.subject = subjEl ? subjEl.value : "Physics";
    answerQueue.duration = Math.max(5, parseInt(durEl ? durEl.value : "30", 10) || 30);
    answerQueue.autoReveal = !!(autoRevEl && autoRevEl.checked);
    answerQueue.sourceLabel = `${answerQueue.subject} • ${answerQueue.duration}s (Answer Key)`;

    saveQueueToStorage();
    renderQueueUI();
    window.AB.sfx.correct();
    window.AB.toast(`✅ ${parsed.length} Questions ki Answer Key set ho gayi!`, "success", 2800);
  }

  function loadCurrentChapterIntoQueue() {
    if (!filteredQBankCache.length) {
      window.AB.toast("Pehle neeche Subject / Chapter chunein jisme saved questions hon!", "warn");
      return;
    }
    const subjEl = document.getElementById("t-qbank-filter");
    const chapEl = document.getElementById("t-qbank-chapter");
    const durEl = document.getElementById("tq-duration");
    const autoRevEl = document.getElementById("tq-auto-reveal");

    const subjLabel = subjEl && subjEl.value !== "All" ? subjEl.value : "Mix VVI";
    const chapLabel = chapEl && chapEl.value !== "All" ? ` • ${chapEl.value}` : "";

    answerQueue.items = filteredQBankCache.map((item) => ({
      ans: Number(item.ans) || 0,
      q: item.q || "",
      options: Array.isArray(item.options) && item.options.length === 4 ? item.options : null,
      subject: item.subject || subjLabel
    }));
    answerQueue.nextIdx = 0;
    answerQueue.lastPushedIdx = -1;
    answerQueue.subject = subjEl && subjEl.value !== "All" ? subjEl.value : (filteredQBankCache[0].subject || "Physics");
    answerQueue.duration = Math.max(5, parseInt(durEl ? durEl.value : "30", 10) || 30);
    answerQueue.autoReveal = !!(autoRevEl && autoRevEl.checked);
    answerQueue.sourceLabel = `${subjLabel}${chapLabel} (${answerQueue.duration}s)`;

    saveQueueToStorage();
    renderQueueUI();
    window.AB.sfx.correct();
    window.AB.toast(`⚡ ${answerQueue.items.length} Questions Queue me load ho gaye!`, "success", 3000);
    document.getElementById("tq-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function pushNextFromQueue() {
    if (!window.AB.db || !window.AB.isConfigured) {
      window.AB.toast("Firebase configured nahi hai!", "error");
      return;
    }
    const total = answerQueue.items.length;
    if (!total || answerQueue.nextIdx >= total) {
      window.AB.toast("Queue me aur koi question baaki nahi hai!", "info");
      return;
    }

    const idx = answerQueue.nextIdx;
    const item = answerQueue.items[idx];
    const qNumber = idx + 1;
    const durEl = document.getElementById("tq-duration");
    const subjEl = document.getElementById("tq-subject");
    const duration = Math.max(5, parseInt(durEl ? durEl.value : answerQueue.duration, 10) || 30);
    const subject = item.subject || (subjEl ? subjEl.value : answerQueue.subject) || "Physics";

    answerQueue.duration = duration;
    answerQueue.subject = subjEl ? subjEl.value : subject;

    const payload = {
      status: "active",
      qId: "q_" + Date.now(),
      qNumber,
      subject,
      questionText: item.q ? String(item.q) : "",
      options: Array.isArray(item.options) && item.options.length === 4 ? item.options : ["Option A", "Option B", "Option C", "Option D"],
      correctIndex: Number(item.ans) || 0,
      duration,
      startTime: window.AB.serverTimestamp,
      doubtsEnabled: isDoubtsCurrentlyEnabled(),
      youtubeUrl: currentSession && currentSession.youtubeUrl ? currentSession.youtubeUrl : "",
      secretCode: currentSession && currentSession.secretCode ? currentSession.secretCode : "",
      secretCodeLabel: (currentSession && currentSession.secretCodeLabel) || "🔓 Aaj ke Live VVI Notes PDF ka Password:"
    };

    try {
      await window.AB.db.ref(window.AB.PATHS.liveSession).set(payload);
      answerQueue.lastPushedIdx = idx;
      answerQueue.nextIdx = idx + 1;
      saveQueueToStorage();
      renderQueueUI();

      const qNumEl = document.getElementById("t-q-number");
      if (qNumEl) qNumEl.value = qNumber + 1;
      setSelectedAnswer(payload.correctIndex);
      switchPiPTab("poll");

      window.AB.sfx.notify();
      window.AB.toast(`🚀 Q.${qNumber}/${total} LIVE! (${duration}s Timer)`, "success", 2200);
    } catch (err) {
      window.AB.toast("Question push nahi ho paya!", "error");
    }
  }

  function editAnswerQueue() {
    window.AB.sfx.click();
    const inp = document.getElementById("tq-key-input");
    if (inp && answerQueue.items.length) {
      inp.value = answerQueue.items.map((it, i) => `${i + 1}.${LETTERS[it.ans]}`).join(" ");
    }
    document.getElementById("tq-setup-panel")?.classList.remove("hidden");
    document.getElementById("tq-runner-panel")?.classList.add("hidden");
  }

  function clearAnswerQueue() {
    if (answerQueue.items.length && !confirm("Kya aap saved Answer Key Queue clear karna chahte hain?")) return;
    window.AB.sfx.click();
    answerQueue.items = [];
    answerQueue.nextIdx = 0;
    answerQueue.lastPushedIdx = -1;
    answerQueue.sourceLabel = "";
    const inp = document.getElementById("tq-key-input");
    if (inp) inp.value = "";
    saveQueueToStorage();
    renderQueueUI();
    window.AB.toast("🧹 Answer Key Queue clear ho gaya.", "info");
  }

  // =========================================================================
  // MANUAL / RAPID PUSH & REVEAL
  // =========================================================================
  function setSelectedAnswer(idx) {
    selectedCorrectIdx = Number(idx);
    document.querySelectorAll(".ans-pick-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.getAttribute("data-ans")) === selectedCorrectIdx);
    });
  }

  async function executeQuestionPush({ rapidMode = false, rapidAnsIdx = 0 }) {
    if (!window.AB.db || !window.AB.isConfigured) {
      window.AB.toast("Firebase configured nahi hai!", "error");
      return;
    }

    const qNumEl = document.getElementById("t-q-number");
    const subjEl = document.getElementById("t-subject");
    const durEl = document.getElementById("t-duration");
    const qTextEl = document.getElementById("t-q-text");

    const qNumber = Math.max(1, parseInt(qNumEl ? qNumEl.value : "1", 10) || 1);
    const subject = subjEl ? subjEl.value : "Physics";
    const duration = Math.max(5, parseInt(durEl ? durEl.value : "30", 10) || 30);

    let questionText = "";
    let options = ["Option A", "Option B", "Option C", "Option D"];
    let correctIndex = selectedCorrectIdx;

    if (rapidMode) {
      correctIndex = Number(rapidAnsIdx);
      setSelectedAnswer(correctIndex);
    } else {
      questionText = qTextEl ? qTextEl.value.trim() : "";
      options = LETTERS.map((letter, idx) => {
        const inp = document.getElementById(`t-opt-${idx}`);
        return (inp && inp.value.trim()) || `Option ${letter}`;
      });
    }

    const payload = {
      status: "active",
      qId: "q_" + Date.now(),
      qNumber,
      subject,
      questionText,
      options,
      correctIndex,
      duration,
      startTime: window.AB.serverTimestamp,
      doubtsEnabled: isDoubtsCurrentlyEnabled(),
      youtubeUrl: currentSession && currentSession.youtubeUrl ? currentSession.youtubeUrl : "",
      secretCode: currentSession && currentSession.secretCode ? currentSession.secretCode : "",
      secretCodeLabel: (currentSession && currentSession.secretCodeLabel) || "🔓 Aaj ke Live VVI Notes PDF ka Password:"
    };

    try {
      await window.AB.db.ref(window.AB.PATHS.liveSession).set(payload);
      switchPiPTab("poll");
      window.AB.sfx.notify();
      window.AB.toast(`🚀 Q.${qNumber} LIVE ho gaya! (${duration}s Timer)`, "success", 2200);
      if (qNumEl) qNumEl.value = qNumber + 1;
    } catch (err) {
      window.AB.toast("Question push nahi ho paya!", "error");
    }
  }

  async function revealCurrentAnswer(isAuto = false) {
    if (!window.AB.db || !window.AB.isConfigured) return;
    if (!currentSession || !currentSession.qId || currentSession.status !== "active") {
      if (!isAuto) window.AB.toast("Abhi koi active question nahi chal raha!", "warn");
      return;
    }

    const finalAnsIdx = currentSession.correctIndex !== undefined ? Number(currentSession.correctIndex) : selectedCorrectIdx;
    try {
      await window.AB.db.ref(window.AB.PATHS.liveSession).update({
        status: "revealed",
        correctIndex: finalAnsIdx,
        revealedAt: window.AB.serverTimestamp
      });
      switchPiPTab("poll");
      window.AB.sfx.correct();
      window.AB.toast(
        isAuto
          ? `⏱️ Time Up! Option ${LETTERS[finalAnsIdx]} Auto-Reveal ho gaya.`
          : `✅ Option ${LETTERS[finalAnsIdx]} Reveal ho gaya! Scores updated.`,
        "success"
      );
    } catch (err) {
      if (!isAuto) window.AB.toast("Reveal error!", "error");
    }
  }

  async function setSessionIdle() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    try {
      await window.AB.db.ref(window.AB.PATHS.liveSession).update({ status: "idle" });
      window.AB.sfx.click();
      window.AB.toast("⏸ Live OMR Waiting Mode par set ho gaya.", "info");
    } catch (err) {}
  }

  function clearQuestionForm() {
    window.AB.sfx.click();
    const qTextEl = document.getElementById("t-q-text");
    if (qTextEl) qTextEl.value = "";
    for (let i = 0; i < 4; i++) {
      const inp = document.getElementById(`t-opt-${i}`);
      if (inp) inp.value = "";
    }
  }

  async function updateSecretCode(show) {
    if (!window.AB.db || !window.AB.isConfigured) return;
    const labelEl = document.getElementById("t-secret-label");
    const codeEl = document.getElementById("t-secret-code");
    const code = show && codeEl ? codeEl.value.trim() : "";
    const label = (labelEl && labelEl.value.trim()) || "🔓 Aaj ke Live VVI Notes PDF ka Password:";

    if (show && !code) {
      window.AB.toast("Pehle Secret Password / Code likhein!", "warn");
      return;
    }
    try {
      await window.AB.db.ref(window.AB.PATHS.liveSession).update({ secretCode: code, secretCodeLabel: label });
      window.AB.sfx.notify();
      window.AB.toast(show ? `🔓 Secret Code "${code}" LIVE ho gaya!` : "🔒 Secret Code hide ho gaya.", show ? "success" : "info");
    } catch (err) {}
  }

  // =========================================================================
  // SUBJECT -> CHAPTER Q-BANK PICKER
  // =========================================================================
  function getChaptersForSubject(subject) {
    const subjLower = String(subject || "").trim().toLowerCase();
    const map = new Map();
    chaptersCache
      .filter((c) => String(c.subject || "").trim().toLowerCase() === subjLower)
      .forEach((c) => {
        const key = c.name.toLowerCase();
        if (!map.has(key)) map.set(key, { name: c.name, count: 0 });
      });
    qBankCache.forEach((q) => {
      if (String(q.subject || "").trim().toLowerCase() !== subjLower) return;
      const chName = normChap(q.chapter);
      const key = chName.toLowerCase();
      if (!map.has(key)) map.set(key, { name: chName, count: 0 });
      map.get(key).count += 1;
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  }

  function populateTeacherChapterDropdown() {
    const subjEl = document.getElementById("t-qbank-filter");
    const chapEl = document.getElementById("t-qbank-chapter");
    if (!chapEl) return;
    const subj = subjEl ? subjEl.value : "All";
    const prevChap = chapEl.value || "All";

    if (subj === "All") {
      chapEl.innerHTML = `<option value="All">All Chapters</option>`;
      chapEl.value = "All";
      return;
    }
    const list = getChaptersForSubject(subj);
    chapEl.innerHTML =
      `<option value="All">All Chapters (${list.length})</option>` +
      list.map((ch) => `<option value="${window.AB.escapeHtml(ch.name)}">${window.AB.escapeHtml(ch.name)} (${ch.count} Qs)</option>`).join("");
    chapEl.value = Array.from(chapEl.options).some((opt) => opt.value === prevChap) ? prevChap : "All";
  }

  function updateQBankProgressBadge() {
    const badge = document.getElementById("t-qbank-progress");
    if (!badge) return;
    if (!filteredQBankCache.length) {
      badge.textContent = "0 Qs";
      return;
    }
    const pos = currentQBankIdx >= 0 ? currentQBankIdx + 1 : 0;
    badge.textContent = pos > 0 ? `${pos} / ${filteredQBankCache.length}` : `${filteredQBankCache.length} Qs`;
  }

  function renderQBankDropdown(resetPointer = false) {
    const subjEl = document.getElementById("t-qbank-filter");
    const chapEl = document.getElementById("t-qbank-chapter");
    const selectEl = document.getElementById("t-qbank-select");
    if (!selectEl) return;

    const subj = subjEl ? subjEl.value : "All";
    const chap = chapEl ? chapEl.value : "All";
    const prevSelectedId = resetPointer ? "" : selectEl.value;

    filteredQBankCache = qBankCache.filter((item) => {
      if (subj !== "All" && String(item.subject || "").trim().toLowerCase() !== subj.toLowerCase()) return false;
      if (subj !== "All" && chap !== "All" && normChap(item.chapter).toLowerCase() !== chap.toLowerCase()) return false;
      return true;
    });

    if (!filteredQBankCache.length) {
      currentQBankIdx = -1;
      selectEl.innerHTML = `<option value="">-- Koi saved question nahi --</option>`;
      updateQBankProgressBadge();
      return;
    }

    selectEl.innerHTML =
      `<option value="">-- Question chunein (${filteredQBankCache.length} Ready) --</option>` +
      filteredQBankCache
        .map((item, idx) => {
          const shortQ = item.q.length > 62 ? item.q.slice(0, 62) + "..." : item.q;
          const tag = subj === "All" ? `[${item.subject || "VVI"}]` : `[${normChap(item.chapter)}]`;
          return `<option value="${window.AB.escapeHtml(item.id)}">${idx + 1}. ${window.AB.escapeHtml(tag)} ${window.AB.escapeHtml(shortQ)}</option>`;
        })
        .join("");

    if (prevSelectedId) {
      const idx = filteredQBankCache.findIndex((q) => q.id === prevSelectedId);
      if (idx >= 0) {
        selectEl.value = prevSelectedId;
        currentQBankIdx = idx;
      } else currentQBankIdx = -1;
    } else currentQBankIdx = -1;

    updateQBankProgressBadge();
  }

  function fillFormFromQBankItem(found, indexInList) {
    if (!found) return;
    const subjEl = document.getElementById("t-subject");
    const qTextEl = document.getElementById("t-q-text");
    const selectEl = document.getElementById("t-qbank-select");

    if (subjEl && found.subject && Array.from(subjEl.options).some((o) => o.value === found.subject)) {
      subjEl.value = found.subject;
    }
    if (qTextEl) qTextEl.value = found.q || "";
    if (Array.isArray(found.options)) {
      found.options.forEach((opt, idx) => {
        const inp = document.getElementById(`t-opt-${idx}`);
        if (inp) inp.value = opt || "";
      });
    }
    setSelectedAnswer(Number(found.ans) || 0);
    currentQBankIdx = indexInList;
    if (selectEl) selectEl.value = found.id;
    updateQBankProgressBadge();
  }

  function loadSelectedQBankItem() {
    const selectEl = document.getElementById("t-qbank-select");
    if (!selectEl || !selectEl.value) return;
    const idx = filteredQBankCache.findIndex((q) => q.id === selectEl.value);
    if (idx < 0) return;
    fillFormFromQBankItem(filteredQBankCache[idx], idx);
    window.AB.sfx.click();
    window.AB.toast(`✅ Q.${idx + 1}/${filteredQBankCache.length} auto-fill ho gaya!`, "success", 2000);
  }

  function loadNextQBankItem() {
    if (!filteredQBankCache.length) {
      window.AB.toast("Is list me koi question nahi hai!", "warn");
      return;
    }
    const nextIdx = currentQBankIdx + 1;
    if (nextIdx >= filteredQBankCache.length) {
      currentQBankIdx = -1;
      updateQBankProgressBadge();
      window.AB.sfx.notify();
      window.AB.toast("🎉 Is list ke sabhi sawal complete ho gaye!", "info", 2800);
      return;
    }
    fillFormFromQBankItem(filteredQBankCache[nextIdx], nextIdx);
    window.AB.sfx.click();
    window.AB.toast(`⏭️ Loaded Q.${nextIdx + 1} / ${filteredQBankCache.length}`, "success", 1800);
  }

  // =========================================================================
  // SESSION MONITOR, POLL BARS & TOP-20 LEADERBOARD
  // =========================================================================
  function clearTeacherTimer() {
    if (teacherTimerInterval) {
      clearInterval(teacherTimerInterval);
      teacherTimerInterval = null;
    }
  }

  function setRevealButtonsDisabled(disabled) {
    ["t-reveal-btn", "t-rapid-reveal-btn", "tq-reveal-btn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = disabled;
    });
    const pipRev = pipEl("pip-reveal-btn");
    if (pipRev) pipRev.disabled = disabled;
  }

  function renderSessionMonitor(session) {
    currentSession = session || { status: "idle" };

    const statusEl = document.getElementById("t-session-status");
    const timerEl = document.getElementById("t-live-timer");
    const qNumDisp = document.getElementById("t-qnum-display");
    const pipTimerEl = pipEl("pip-timer");

    const doubtsSwitch = document.getElementById("t-doubts-enabled");
    if (doubtsSwitch) doubtsSwitch.checked = isDoubtsCurrentlyEnabled();

    const ytInp = document.getElementById("t-yt-url");
    const ytBadge = document.getElementById("t-yt-status-badge");
    const activeVidId = extractYouTubeId(currentSession.youtubeUrl || "");
    syncLikesListenerForVideo(activeVidId);

    if (ytInp && document.activeElement !== ytInp && currentSession.youtubeUrl) ytInp.value = currentSession.youtubeUrl;
    if (ytBadge) {
      ytBadge.textContent = activeVidId ? "🔴 Video LIVE" : "⚪ No Video";
      ytBadge.style.color = activeVidId ? "#6ee7b7" : "var(--text-sub)";
      ytBadge.style.borderColor = activeVidId ? "rgba(16,185,129,0.45)" : "";
    }

    const secCodeEl = document.getElementById("t-secret-code");
    if (secCodeEl && document.activeElement !== secCodeEl && currentSession.secretCode) secCodeEl.value = currentSession.secretCode;
    if (qNumDisp) qNumDisp.textContent = currentSession.qNumber ? `Q.${currentSession.qNumber}` : "-";

    if (currentSession.status === "active") {
      if (statusEl) {
        statusEl.textContent = "🔴 LIVE";
        statusEl.style.color = "#f87171";
      }
      setRevealButtonsDisabled(false);

      clearTeacherTimer();
      const totalSec = Number(currentSession.duration) || 30;
      const endMs = Number(currentSession.startTime) + totalSec * 1000;
      const activeQId = currentSession.qId;

      const tick = () => {
        const remSec = Math.max(0, Math.ceil((endMs - getServerNow()) / 1000));
        if (timerEl) {
          timerEl.textContent = `${remSec}s`;
          timerEl.style.color = remSec <= 5 ? "#f87171" : "var(--gold)";
        }
        const livePipTimer = pipEl("pip-timer");
        if (livePipTimer) {
          livePipTimer.textContent = `⏱️ ${remSec}s`;
          livePipTimer.style.color = remSec <= 5 ? "#f87171" : "#fbbf24";
        }
        if (remSec <= 0) {
          clearTeacherTimer();
          if (answerQueue.autoReveal && activeQId && autoRevealedQId !== activeQId) {
            autoRevealedQId = activeQId;
            revealCurrentAnswer(true);
          }
        }
      };
      tick();
      teacherTimerInterval = setInterval(tick, 250);
    } else if (currentSession.status === "revealed") {
      clearTeacherTimer();
      if (statusEl) {
        statusEl.textContent = "✅ REVEALED";
        statusEl.style.color = "#6ee7b7";
      }
      if (timerEl) {
        timerEl.textContent = "0s";
        timerEl.style.color = "var(--text-sub)";
      }
      if (pipTimerEl) {
        pipTimerEl.textContent = "✅ Done";
        pipTimerEl.style.color = "#6ee7b7";
      }
      setRevealButtonsDisabled(true);
    } else {
      clearTeacherTimer();
      if (statusEl) {
        statusEl.textContent = "⏸ IDLE";
        statusEl.style.color = "var(--text-sub)";
      }
      if (timerEl) {
        timerEl.textContent = "--";
        timerEl.style.color = "var(--text-sub)";
      }
      if (pipTimerEl) {
        pipTimerEl.textContent = "⏸ Idle";
        pipTimerEl.style.color = "#94a3b8";
      }
      setRevealButtonsDisabled(true);
    }

    updatePiPHeaderAndControls();

    if (currentSession.qId && currentSession.qId !== activeAnswersQId) {
      if (activeAnswersRef) activeAnswersRef.off();
      activeAnswersQId = currentSession.qId;
      activeAnswersRef = window.AB.db.ref(`${window.AB.PATHS.liveAnswers}/${activeAnswersQId}`);
      activeAnswersRef.on("value", (snap) => {
        lastPollAnswersObj = snap.val() || {};
        renderPollBars(lastPollAnswersObj, currentSession);
      });
    } else if (!currentSession.qId) {
      if (activeAnswersRef) {
        activeAnswersRef.off();
        activeAnswersRef = null;
        activeAnswersQId = null;
      }
      lastPollAnswersObj = {};
      renderPollBars({}, currentSession);
    } else if (activeAnswersRef) {
      renderPollBars(lastPollAnswersObj, currentSession);
    }
  }

  function renderPollBars(answersObj, session) {
    renderPiPPoll(answersObj, session);

    const counts = [0, 0, 0, 0];
    const entries = Object.values(answersObj || {});
    entries.forEach((item) => {
      const c = Number(item && item.choice);
      if (c >= 0 && c <= 3) counts[c]++;
    });

    const total = entries.length;
    const respEl = document.getElementById("t-response-count");
    const totalLabel = document.getElementById("t-poll-total");
    const container = document.getElementById("t-poll-bars");

    if (respEl) respEl.textContent = total;
    if (totalLabel) totalLabel.textContent = `${total} Answers`;
    if (!container) return;

    const correctIdx = session && session.correctIndex !== undefined ? Number(session.correctIndex) : -1;
    const isRevealed = !!(session && session.status === "revealed");
    const opts = (session && Array.isArray(session.options)) ? session.options : ["Option A", "Option B", "Option C", "Option D"];

    container.innerHTML = LETTERS.map((letter, idx) => {
      const count = counts[idx];
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      const showCorrect = isRevealed && idx === correctIdx;
      return `
        <div class="poll-bar-item">
          <div class="poll-bar-head">
            <span><strong>${letter}.</strong> ${window.AB.escapeHtml(opts[idx] || "")}${showCorrect ? '<span style="color:#6ee7b7;margin-left:6px;">✓ Sahi</span>' : ""}</span>
            <span>${pct}% (${count})</span>
          </div>
          <div class="poll-bar-track">
            <div class="poll-bar-fill ${showCorrect ? "correct-bar" : ""}" style="width:${pct}%;"></div>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderTeacherLeaderboard(scoresObj) {
    lastScoresObj = scoresObj || {};
    renderPiPTop10(lastScoresObj);

    const listEl = document.getElementById("t-leaderboard-list");
    if (!listEl) return;

    const sorted = Object.values(lastScoresObj)
      .filter((s) => s && s.name)
      .sort((a, b) => {
        if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
        return (a.totalTimeMs || 0) - (b.totalTimeMs || 0);
      });

    if (!sorted.length) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:13px;padding:18px;">Abhi koi live score nahi hai.</div>`;
      return;
    }

    listEl.innerHTML = sorted
      .slice(0, 15)
      .map((s, i) => {
        const rank = i + 1;
        const rankIcon = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;
        return `
          <div class="lb-row">
            <div class="lb-left">
              <div class="lb-rank">${rankIcon}</div>
              <div style="min-width:0;">
                <div class="lb-name">${window.AB.escapeHtml(s.name)}</div>
                <div class="lb-sub">${window.AB.escapeHtml(s.district || "Bihar")} • ${s.correct || 0}/${s.attempted || 0} Sahi</div>
              </div>
            </div>
            <div class="lb-score">${s.score || 0} pts</div>
          </div>
        `;
      })
      .join("");
  }

  async function resetLiveSession() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    if (!confirm("Kya aap naye Live Class ke liye Live Scores, Answers aur Doubts clear karna chahte hain? (Students ka global XP safe rahega)")) return;

    try {
      await Promise.all([
        window.AB.db.ref(window.AB.PATHS.liveScores).remove(),
        window.AB.db.ref(window.AB.PATHS.liveAnswers).remove(),
        window.AB.db.ref(DOUBTS_PATH).remove(),
        window.AB.db.ref(window.AB.PATHS.liveSession).set({
          status: "idle",
          qNumber: 0,
          youtubeUrl: "",
          doubtsEnabled: true,
          secretCode: "",
          secretCodeLabel: "🔓 Aaj ke Live VVI Notes PDF ka Password:"
        })
      ]);
      const qNumEl = document.getElementById("t-q-number");
      if (qNumEl) qNumEl.value = 1;
      const secCodeEl = document.getElementById("t-secret-code");
      if (secCodeEl) secCodeEl.value = "";
      const ytInp = document.getElementById("t-yt-url");
      if (ytInp) ytInp.value = "";
      detachLikesListener();

      if (answerQueue.items.length) {
        answerQueue.nextIdx = 0;
        answerQueue.lastPushedIdx = -1;
        saveQueueToStorage();
        renderQueueUI();
      }
      window.AB.sfx.notify();
      window.AB.toast("🔄 Naye Live Session ke liye sab reset ho gaya!", "success");
    } catch (err) {
      window.AB.toast("Reset me error aaya!", "error");
    }
  }

  async function startTeacherRealtimeListeners() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    if (window.AB.authReady) await window.AB.authReady;

    bindServerTimeOffset();

    window.AB.db.ref(SUBJECTS_PATH).on("value", (snap) => {
      const raw = snap.val();
      if (raw && typeof raw === "object" && Object.keys(raw).length > 0) {
        subjectsCache = Object.entries(raw)
          .map(([id, val]) => ({ id, ...val }))
          .filter((s) => s && s.name)
          .sort((a, b) => (a.order || 999) - (b.order || 999));
      } else {
        subjectsCache = DEFAULT_SUBJECTS.slice();
      }
      renderDynamicSubjectSelects();
      populateTeacherChapterDropdown();
      renderQBankDropdown(false);
    });

    window.AB.db.ref(window.AB.PATHS.presence).on("value", (snap) => {
      onlineStudentsCount = Object.keys(snap.val() || {}).length;
      const pipOnline = pipEl("pip-online");
      if (pipOnline) pipOnline.textContent = onlineStudentsCount;
    });

    window.AB.db.ref(window.AB.PATHS.liveSession).on("value", (snap) => renderSessionMonitor(snap.val()));

    window.AB.db
      .ref(window.AB.PATHS.liveScores)
      .orderByChild("score")
      .limitToLast(20)
      .on("value", (snap) => renderTeacherLeaderboard(snap.val()));

    window.AB.db.ref(DOUBTS_PATH).on("value", (snap) => {
      const raw = snap.val() || {};
      doubtsCache = Object.entries(raw)
        .map(([id, val]) => ({ id, ...val }))
        .filter((d) => d && d.text)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      const pendingNow = doubtsCache.filter((d) => d.status !== "solved").length;
      if (doubtsInitialLoaded && pendingNow > lastKnownDoubtCount) window.AB.sfx.notify();
      doubtsInitialLoaded = true;
      lastKnownDoubtCount = pendingNow;
      renderTeacherDoubts();
    });

    window.AB.db.ref(CHAPTERS_PATH).on("value", (snap) => {
      const raw = snap.val() || {};
      chaptersCache = Object.entries(raw).map(([id, val]) => ({ id, ...val })).filter((c) => c && c.subject && c.name);
      populateTeacherChapterDropdown();
    });

    window.AB.db.ref(window.AB.PATHS.questions).on("value", (snap) => {
      const raw = snap.val() || {};
      qBankCache = Object.entries(raw)
        .map(([id, val]) => ({ id, ...val }))
        .filter((item) => item && item.q)
        .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
      populateTeacherChapterDropdown();
      renderQBankDropdown(false);
    });
  }

  function bindTeacherEvents() {
    document.getElementById("t-yt-set-btn")?.addEventListener("click", () => saveYouTubeLiveUrl(false));
    document.getElementById("t-yt-clear-btn")?.addEventListener("click", () => saveYouTubeLiveUrl(true));
    document.getElementById("t-doubts-enabled")?.addEventListener("change", (e) => toggleDoubtsEnabled(e.target.checked));
    document.getElementById("t-doubt-filter-pending")?.addEventListener("click", () => { window.AB.sfx.click(); doubtFilter = "pending"; renderTeacherDoubts(); });
    document.getElementById("t-doubt-filter-all")?.addEventListener("click", () => { window.AB.sfx.click(); doubtFilter = "all"; renderTeacherDoubts(); });
    document.getElementById("t-clear-doubts-btn")?.addEventListener("click", clearAllDoubts);

    document.getElementById("tq-set-btn")?.addEventListener("click", buildQueueFromTextarea);
    document.getElementById("tq-push-next-btn")?.addEventListener("click", pushNextFromQueue);
    document.getElementById("tq-reveal-btn")?.addEventListener("click", () => revealCurrentAnswer(false));
    document.getElementById("tq-idle-btn")?.addEventListener("click", setSessionIdle);
    document.getElementById("tq-edit-btn")?.addEventListener("click", editAnswerQueue);
    document.getElementById("tq-clear-btn")?.addEventListener("click", clearAnswerQueue);
    document.getElementById("tq-prev-btn")?.addEventListener("click", () => {
      if (answerQueue.nextIdx > 0) {
        window.AB.sfx.click();
        answerQueue.nextIdx -= 1;
        saveQueueToStorage();
        renderQueueUI();
      }
    });
    document.getElementById("tq-jump-btn")?.addEventListener("click", () => {
      const inp = document.getElementById("tq-jump-input");
      const targetNum = parseInt(inp ? inp.value : "", 10);
      if (!targetNum || targetNum < 1 || targetNum > answerQueue.items.length) {
        window.AB.toast(`1 se ${answerQueue.items.length} ke beech number daalein!`, "warn");
        return;
      }
      window.AB.sfx.click();
      answerQueue.nextIdx = targetNum - 1;
      if (inp) inp.value = "";
      saveQueueToStorage();
      renderQueueUI();
    });
    document.getElementById("tq-auto-reveal")?.addEventListener("change", (e) => {
      answerQueue.autoReveal = !!e.target.checked;
      saveQueueToStorage();
    });
    document.getElementById("tq-subject")?.addEventListener("change", (e) => { answerQueue.subject = e.target.value; saveQueueToStorage(); });
    document.getElementById("tq-duration")?.addEventListener("change", (e) => { answerQueue.duration = Math.max(5, parseInt(e.target.value, 10) || 30); saveQueueToStorage(); });
    document.getElementById("tq-key-input")?.addEventListener("input", (e) => {
      const hint = document.getElementById("tq-live-parse-count");
      if (!hint) return;
      const detected = parseAnswerKeyString(e.target.value).length;
      hint.textContent = detected > 0 ? `✅ ${detected} Answers Detected` : "0 Answers";
      hint.style.color = detected > 0 ? "#6ee7b7" : "var(--text-sub)";
    });

    document.querySelectorAll(".rapid-push-btn").forEach((btn) => {
      btn.addEventListener("click", () => executeQuestionPush({ rapidMode: true, rapidAnsIdx: Number(btn.getAttribute("data-rapid-ans")) }));
    });
    document.getElementById("t-rapid-reveal-btn")?.addEventListener("click", () => revealCurrentAnswer(false));
    document.getElementById("t-rapid-idle-btn")?.addEventListener("click", setSessionIdle);

    document.querySelectorAll(".ans-pick-btn").forEach((btn) => {
      btn.addEventListener("click", () => { window.AB.sfx.click(); setSelectedAnswer(btn.getAttribute("data-ans")); });
    });
    document.getElementById("t-push-btn")?.addEventListener("click", () => executeQuestionPush({ rapidMode: false }));
    document.getElementById("t-reveal-btn")?.addEventListener("click", () => revealCurrentAnswer(false));
    document.getElementById("t-idle-btn")?.addEventListener("click", setSessionIdle);
    document.getElementById("t-clear-form-btn")?.addEventListener("click", clearQuestionForm);

    document.getElementById("t-qbank-filter")?.addEventListener("change", () => { populateTeacherChapterDropdown(); renderQBankDropdown(true); });
    document.getElementById("t-qbank-chapter")?.addEventListener("change", () => renderQBankDropdown(true));
    document.getElementById("t-qbank-select")?.addEventListener("change", () => {
      const sel = document.getElementById("t-qbank-select");
      if (sel && sel.value) loadSelectedQBankItem();
    });
    document.getElementById("t-load-qbank-btn")?.addEventListener("click", loadSelectedQBankItem);
    document.getElementById("t-next-qbank-btn")?.addEventListener("click", loadNextQBankItem);
    document.getElementById("t-qbank-to-queue-btn")?.addEventListener("click", loadCurrentChapterIntoQueue);

    document.getElementById("t-secret-show-btn")?.addEventListener("click", () => updateSecretCode(true));
    document.getElementById("t-secret-hide-btn")?.addEventListener("click", () => updateSecretCode(false));
    document.getElementById("t-reset-session-btn")?.addEventListener("click", resetLiveSession);
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadQueueFromStorage();
    renderDynamicSubjectSelects();
    setSelectedAnswer(0);
    initPiPControls();
    bindTeacherEvents();
    renderQueueUI();
    initPinGate();
  });
})();
