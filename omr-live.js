/**
 * AskBoard Arena — Real-Time Live OMR, Embedded YouTube Live Action Bar,
 * Spam-Free Live Doubt Box & High-Scale Top-20 Speed Leaderboard
 * High-Scale Optimized (500-700+ Students):
 * - Live Leaderboard limited to Top 20 via orderByChild("score").limitToLast(20)
 * - Personal live score synced via single-node listener (liveScores/{uid})
 * - Personal doubt status synced via indexed query (uid == myUid, limitToLast(3))
 * - Single integer counter for Live Likes (liveLikesCount/{vidId})
 * - 3-second anti-flood cooldown on Live Emoji Reactions
 */

(function () {
  'use strict';

  const LETTERS = ["A", "B", "C", "D"];
  const DOUBTS_PATH = "askboard/liveDoubts";
  const LIKES_COUNT_PATH = "askboard/liveLikesCount";
  const DOUBT_COOLDOWN_MS = 120000; // 2 minutes anti-spam lock per student
  const DOUBT_MAX_LEN = 200;
  const REACTION_COOLDOWN_MS = 3000; // 3s anti-flood cooldown for 500-700 live students

  let serverTimeOffset = 0;
  let currentSession = null;
  let timerInterval = null;
  let mySelectedIdx = null;
  let lastRenderedQId = null;
  let lastEvaluatedQId = null;
  let lastTickSecond = -1;

  // Embedded YouTube Live state (prevents iframe reload on new questions)
  let currentYtVideoId = "";
  let ytVideoCollapsed = false;
  let ytVideoPinned = false;

  // Lightweight Live Likes Counter & Reactions state
  let activeLikesRef = null;
  let activeLikesVidId = "";
  let currentLikesCount = 0;
  let iLikedCurrentVideo = false;
  let lastReactSentAt = 0;
  let reactionsBound = false;

  // High-Scale Live Leaderboard & Personal Node caches
  let top20ScoresCache = [];
  let myLiveScoreCache = null;
  let myScoreRef = null;
  let myScoreBoundUid = "";
  let myDoubtQueryRef = null;
  let myDoubtBoundUid = "";

  // Spam-Free Live Doubt Box state
  let doubtsEnabled = true;
  let doubtCooldownTimer = null;

  // =========================================================================
  // 1. SERVER TIME OFFSET (Exact Timer Sync Across All Student Phones)
  // =========================================================================
  function bindServerTimeOffset() {
    if (!window.AB || !window.AB.db || !window.AB.isConfigured) return;
    window.AB.db.ref(".info/serverTimeOffset").on("value", (snap) => {
      serverTimeOffset = Number(snap.val()) || 0;
    });
  }

  function getServerNow() {
    return Date.now() + serverTimeOffset;
  }

  // =========================================================================
  // 2. YOUTUBE LIVE URL PARSER & EMBEDDED PLAYER SYNC
  // =========================================================================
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

  function renderYouTubeLivePlayer(session) {
    const card = document.getElementById("omr-yt-card");
    const frameWrap = document.getElementById("omr-yt-frame-wrap");
    const actionBar = document.getElementById("omr-yt-action-bar");
    const iframe = document.getElementById("omr-yt-iframe");
    const openLink = document.getElementById("omr-yt-open-link");
    const toggleBtn = document.getElementById("omr-yt-toggle-btn");
    const pinBtn = document.getElementById("omr-yt-pin-btn");

    if (!card || !iframe) return;

    const rawUrl = session && session.youtubeUrl ? String(session.youtubeUrl).trim() : "";
    const vidId = extractYouTubeId(rawUrl);

    if (!vidId) {
      card.classList.add("hidden");
      card.classList.remove("yt-pinned");
      ytVideoPinned = false;
      if (currentYtVideoId !== "") {
        iframe.src = "";
        currentYtVideoId = "";
      }
      detachLikesListener();
      return;
    }

    card.classList.remove("hidden");

    if (openLink) {
      openLink.href = `https://www.youtube.com/watch?v=${vidId}`;
    }

    if (vidId !== currentYtVideoId) {
      currentYtVideoId = vidId;
      iframe.src = `https://www.youtube.com/embed/${vidId}?autoplay=0&rel=0&modestbranding=1&playsinline=1`;
      bindLikesForVideo(vidId);
    }

    if (frameWrap && toggleBtn) {
      frameWrap.classList.toggle("hidden", ytVideoCollapsed);
      if (actionBar) actionBar.classList.toggle("hidden", ytVideoCollapsed);
      toggleBtn.textContent = ytVideoCollapsed ? "Show" : "Hide";
    }

    if (pinBtn) {
      pinBtn.classList.toggle("active", ytVideoPinned && !ytVideoCollapsed);
      card.classList.toggle("yt-pinned", ytVideoPinned && !ytVideoCollapsed);
    }
  }

  // =========================================================================
  // 3. LIGHTWEIGHT LIVE LIKES COUNTER (SINGLE INT) & THROTTLED REACTIONS
  // =========================================================================
  function getLikeLocalKey(vidId) {
    const uid = window.AB.getStudentId() || "guest";
    return `ab_vid_liked_${vidId}_${uid}`;
  }

  function detachLikesListener() {
    if (activeLikesRef) {
      activeLikesRef.off();
      activeLikesRef = null;
      activeLikesVidId = "";
    }
    currentLikesCount = 0;
    iLikedCurrentVideo = false;
    updateLikeButtonUI(0, false);
  }

  function updateLikeButtonUI(count, isLiked) {
    const btn = document.getElementById("omr-yt-like-btn");
    const countEl = document.getElementById("omr-yt-like-count");
    if (countEl) countEl.textContent = Math.max(0, Number(count) || 0);
    if (btn) {
      btn.classList.toggle("liked", !!isLiked);
      const ic = btn.querySelector(".yt-like-ic");
      if (ic) ic.textContent = isLiked ? "❤️" : "🤍";
    }
  }

  function bindLikesForVideo(vidId) {
    if (!window.AB || !window.AB.db || !window.AB.isConfigured || !vidId) return;
    if (activeLikesVidId === vidId) return;

    detachLikesListener();
    activeLikesVidId = vidId;
    iLikedCurrentVideo = localStorage.getItem(getLikeLocalKey(vidId)) === "1";

    // Reads ONLY a single integer (~10 bytes instead of 700 user IDs)
    activeLikesRef = window.AB.db.ref(`${LIKES_COUNT_PATH}/${vidId}`);
    activeLikesRef.on("value", (snap) => {
      currentLikesCount = Math.max(0, Number(snap.val()) || 0);
      iLikedCurrentVideo = localStorage.getItem(getLikeLocalKey(vidId)) === "1";
      updateLikeButtonUI(currentLikesCount, iLikedCurrentVideo);
    });
  }

  async function toggleLiveVideoLike() {
    if (!currentYtVideoId || !window.AB.db || !window.AB.isConfigured) return;
    const myUid = window.AB.getStudentId();
    if (!myUid) {
      window.AB.toast("Like karne ke liye pehle login karein!", "warn");
      return;
    }

    const key = getLikeLocalKey(currentYtVideoId);
    const wasLiked = localStorage.getItem(key) === "1";
    const nextLiked = !wasLiked;
    const delta = nextLiked ? 1 : -1;

    // Optimistic UI update
    localStorage.setItem(key, nextLiked ? "1" : "0");
    iLikedCurrentVideo = nextLiked;
    updateLikeButtonUI(Math.max(0, currentLikesCount + delta), nextLiked);

    if (nextLiked) {
      window.AB.sfx.correct();
      spawnFloatingEmoji("❤️");
    } else {
      window.AB.sfx.click();
    }

    try {
      await window.AB.db.ref(`${LIKES_COUNT_PATH}/${currentYtVideoId}`).transaction((cur) => {
        return Math.max(0, (Number(cur) || 0) + delta);
      });
    } catch (err) {
      console.error("[AskBoard OMR] Like counter error:", err);
    }
  }

  function spawnFloatingEmoji(emoji) {
    const layer = document.getElementById("omr-yt-react-layer");
    if (!layer) return;

    const el = document.createElement("span");
    el.className = "yt-float-emoji";
    el.textContent = emoji;
    const leftPct = 15 + Math.random() * 70;
    el.style.left = `${leftPct}%`;
    layer.appendChild(el);

    setTimeout(() => {
      el.remove();
    }, 1500);
  }

  function bindLiveReactionsListener() {
    if (reactionsBound || !window.AB || !window.AB.db || !window.AB.isConfigured) return;
    reactionsBound = true;

    let initialLoaded = false;
    window.AB.db.ref("askboard/liveReactions").on("value", (snap) => {
      const val = snap.val();
      if (!initialLoaded) {
        initialLoaded = true;
        return;
      }
      if (!val || !val.emoji) return;
      const myUid = window.AB.getStudentId();
      if (val.uid && val.uid === myUid) return;
      spawnFloatingEmoji(val.emoji);
    });
  }

  function sendLiveReaction(emoji) {
    const now = Date.now();
    window.AB.sfx.click();
    spawnFloatingEmoji(emoji);

    // Broadcast to Firebase at most once every 3s per student to prevent flood
    if (now - lastReactSentAt < REACTION_COOLDOWN_MS) return;
    lastReactSentAt = now;

    if (!window.AB.db || !window.AB.isConfigured) return;
    window.AB.db.ref("askboard/liveReactions").set({
      emoji,
      uid: window.AB.getStudentId() || "anon",
      ts: now
    }).catch(() => {});
  }

  function shareLiveClassWhatsApp() {
    window.AB.sfx.click();
    const appName = window.AB.CMS ? window.AB.CMS.getConfig().appName : "AskBoard Arena";
    const appLink = `${window.location.origin}${window.location.pathname}`;
    const ytText = currentYtVideoId ? `\n📺 YouTube: https://youtu.be/${currentYtVideoId}` : "";
    const msg = `🔴 *${appName} — Live Class + OMR Test chal raha hai!*\n\nJaldi join karo aur Live OMR me apna rank dekho 🏆👇\n${appLink}${ytText}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
  }

  function bindYouTubeControls() {
    const card = document.getElementById("omr-yt-card");
    const frameWrap = document.getElementById("omr-yt-frame-wrap");
    const actionBar = document.getElementById("omr-yt-action-bar");
    const toggleBtn = document.getElementById("omr-yt-toggle-btn");
    const pinBtn = document.getElementById("omr-yt-pin-btn");
    const likeBtn = document.getElementById("omr-yt-like-btn");
    const shareBtn = document.getElementById("omr-yt-share-btn");

    if (toggleBtn && frameWrap) {
      toggleBtn.addEventListener("click", () => {
        window.AB.sfx.click();
        ytVideoCollapsed = !ytVideoCollapsed;
        if (ytVideoCollapsed) {
          ytVideoPinned = false;
          if (card) card.classList.remove("yt-pinned");
          if (pinBtn) pinBtn.classList.remove("active");
        }
        frameWrap.classList.toggle("hidden", ytVideoCollapsed);
        if (actionBar) actionBar.classList.toggle("hidden", ytVideoCollapsed);
        toggleBtn.textContent = ytVideoCollapsed ? "Show" : "Hide";
      });
    }

    if (pinBtn && card) {
      pinBtn.addEventListener("click", () => {
        window.AB.sfx.click();
        if (ytVideoCollapsed) {
          ytVideoCollapsed = false;
          if (frameWrap) frameWrap.classList.remove("hidden");
          if (actionBar) actionBar.classList.remove("hidden");
          if (toggleBtn) toggleBtn.textContent = "Hide";
        }
        ytVideoPinned = !ytVideoPinned;
        card.classList.toggle("yt-pinned", ytVideoPinned);
        pinBtn.classList.toggle("active", ytVideoPinned);
        window.AB.toast(
          ytVideoPinned ? "📌 Video upar Pin ho gaya! Neeche OMR scroll karein." : "📌 Video Unpinned.",
          "info",
          2000
        );
      });
    }

    if (likeBtn) likeBtn.addEventListener("click", toggleLiveVideoLike);
    if (shareBtn) shareBtn.addEventListener("click", shareLiveClassWhatsApp);

    document.querySelectorAll("[data-live-react]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const emoji = btn.getAttribute("data-live-react");
        if (emoji) sendLiveReaction(emoji);
      });
    });
  }

  // =========================================================================
  // 4. SPAM-FREE LIVE DOUBT BOX (2-MINUTE ANTI-SPAM + INDEXED PERSONAL QUERY)
  // =========================================================================
  function getDoubtCooldownKey() {
    const uid = window.AB.getStudentId() || "guest";
    return `ab_last_doubt_at_${uid}`;
  }

  function getRemainingCooldownMs() {
    const lastTs = Number(localStorage.getItem(getDoubtCooldownKey())) || 0;
    const elapsed = Date.now() - lastTs;
    return Math.max(0, DOUBT_COOLDOWN_MS - elapsed);
  }

  function formatCooldown(ms) {
    const totalSec = Math.ceil(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return m > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
  }

  function syncDoubtBoxAvailability(session) {
    doubtsEnabled = !session || session.doubtsEnabled !== false;

    const badge = document.getElementById("omr-doubt-status-badge");
    const closedMsg = document.getElementById("omr-doubt-closed-msg");
    const formWrap = document.getElementById("omr-doubt-form-wrap");

    if (badge) {
      badge.textContent = doubtsEnabled ? "🟢 Open" : "🔴 Paused";
      badge.style.color = doubtsEnabled ? "#6ee7b7" : "#fca5a5";
      badge.style.borderColor = doubtsEnabled ? "rgba(16,185,129,0.4)" : "rgba(239,68,68,0.4)";
    }
    if (closedMsg) closedMsg.classList.toggle("hidden", doubtsEnabled);
    if (formWrap) formWrap.classList.toggle("hidden", !doubtsEnabled);

    refreshDoubtCooldownUI();
  }

  function refreshDoubtCooldownUI() {
    const sendBtn = document.getElementById("omr-doubt-send-btn");
    const inputEl = document.getElementById("omr-doubt-input");
    if (!sendBtn) return;

    const remMs = getRemainingCooldownMs();
    if (remMs > 0) {
      sendBtn.disabled = true;
      sendBtn.textContent = `⏳ Wait ${formatCooldown(remMs)}`;
      if (inputEl) inputEl.disabled = true;

      if (!doubtCooldownTimer) {
        doubtCooldownTimer = setInterval(() => {
          const left = getRemainingCooldownMs();
          if (left <= 0) {
            clearInterval(doubtCooldownTimer);
            doubtCooldownTimer = null;
            refreshDoubtCooldownUI();
          } else {
            sendBtn.textContent = `⏳ Wait ${formatCooldown(left)}`;
          }
        }, 1000);
      }
    } else {
      if (doubtCooldownTimer) {
        clearInterval(doubtCooldownTimer);
        doubtCooldownTimer = null;
      }
      sendBtn.disabled = !doubtsEnabled;
      sendBtn.textContent = "📩 Send Doubt to Sir";
      if (inputEl) inputEl.disabled = !doubtsEnabled;
    }
  }

  async function submitLiveDoubt() {
    if (!window.AB.db || !window.AB.isConfigured) return;

    if (!doubtsEnabled) {
      window.AB.toast("Sir ne abhi Doubt Box pause kiya hua hai.", "warn");
      return;
    }

    const remMs = getRemainingCooldownMs();
    if (remMs > 0) {
      window.AB.toast(`⏳ Spam rokne ke liye ${formatCooldown(remMs)} baad agla doubt bhejein.`, "warn");
      refreshDoubtCooldownUI();
      return;
    }

    const profile = window.AB.getStudentProfile();
    const uid = window.AB.getStudentId();
    if (!profile || !profile.name || !uid) {
      window.AB.toast("Doubt bhejne ke liye pehle login karein!", "warn");
      return;
    }

    const inputEl = document.getElementById("omr-doubt-input");
    const charEl = document.getElementById("omr-doubt-char-count");
    const rawText = (inputEl ? inputEl.value : "").trim().replace(/\s+/g, " ");

    if (rawText.length < 4) {
      window.AB.sfx.wrong();
      window.AB.toast("Apna doubt thoda clear likhein (kam se kam 4 akshar).", "warn");
      if (inputEl) inputEl.focus();
      return;
    }

    const cleanText = rawText.slice(0, DOUBT_MAX_LEN);
    const sendBtn = document.getElementById("omr-doubt-send-btn");
    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.textContent = "Sending...";
    }

    try {
      await window.AB.db.ref(DOUBTS_PATH).push({
        uid,
        name: profile.name,
        username: profile.username || "",
        district: profile.district || "Bihar",
        text: cleanText,
        qNumber: currentSession && currentSession.qNumber ? Number(currentSession.qNumber) : 0,
        status: "pending",
        createdAt: Date.now()
      });

      localStorage.setItem(getDoubtCooldownKey(), String(Date.now()));
      if (inputEl) inputEl.value = "";
      if (charEl) charEl.textContent = `0/${DOUBT_MAX_LEN}`;

      bindMyDoubtStatusListener();
      window.AB.sfx.correct();
      window.AB.toast("✋ Aapka doubt Sir ke paas pahunch gaya!", "success", 3000);
    } catch (err) {
      console.error("[AskBoard OMR] Doubt submit error:", err);
      window.AB.toast("Doubt send nahi ho paya! Network check karein.", "error");
    } finally {
      refreshDoubtCooldownUI();
    }
  }

  function bindMyDoubtStatusListener() {
    const box = document.getElementById("omr-my-doubt-box");
    if (!box || !window.AB.db || !window.AB.isConfigured) return;

    const myUid = window.AB.getStudentId();
    if (!myUid) {
      if (myDoubtQueryRef) {
        myDoubtQueryRef.off();
        myDoubtQueryRef = null;
        myDoubtBoundUid = "";
      }
      box.classList.add("hidden");
      return;
    }

    if (myDoubtBoundUid === myUid && myDoubtQueryRef) return;

    if (myDoubtQueryRef) myDoubtQueryRef.off();
    myDoubtBoundUid = myUid;

    // Indexed personal query: downloads ONLY this student's own doubts (not all 700 students')
    myDoubtQueryRef = window.AB.db
      .ref(DOUBTS_PATH)
      .orderByChild("uid")
      .equalTo(myUid)
      .limitToLast(3);

    myDoubtQueryRef.on("value", (snap) => {
      const raw = snap.val() || {};
      const mine = Object.values(raw)
        .filter((d) => d && d.text)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      if (!mine.length) {
        box.classList.add("hidden");
        return;
      }

      const latest = mine[0];
      const isSolved = latest.status === "solved";
      box.classList.remove("hidden");
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
          <span style="font-size:10.5px;font-weight:800;color:var(--text-sub);">Aapka Last Doubt</span>
          <span style="font-size:10.5px;font-weight:800;color:${isSolved ? "#10b981" : "var(--gold)"};">
            ${isSolved ? "✅ Sir ne Solve Kiya" : "⏳ Sir ke paas Pending"}
          </span>
        </div>
        <div style="font-size:12px;color:var(--text-main);line-height:1.4;">"${window.AB.escapeHtml(latest.text)}"</div>
      `;
    });
  }

  function bindDoubtControls() {
    const inputEl = document.getElementById("omr-doubt-input");
    const charEl = document.getElementById("omr-doubt-char-count");
    const sendBtn = document.getElementById("omr-doubt-send-btn");

    if (inputEl && charEl) {
      inputEl.addEventListener("input", () => {
        charEl.textContent = `${inputEl.value.length}/${DOUBT_MAX_LEN}`;
      });
    }

    if (sendBtn) {
      sendBtn.addEventListener("click", submitLiveDoubt);
    }

    refreshDoubtCooldownUI();
  }

  // =========================================================================
  // 5. ANTI-CHEAT LOCAL ANSWER STORAGE (Survives Page Refresh)
  // =========================================================================
  function getSavedAnswer(qId) {
    if (!qId) return null;
    try {
      const raw = localStorage.getItem(`ab_omr_ans_${qId}`);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveLocalAnswer(qId, choiceIdx, responseMs) {
    if (!qId) return;
    try {
      localStorage.setItem(
        `ab_omr_ans_${qId}`,
        JSON.stringify({ choiceIdx, responseMs, savedAt: Date.now() })
      );
    } catch (e) {}
  }

  function isAlreadyScored(qId) {
    return localStorage.getItem(`ab_omr_scored_${qId}`) === "1";
  }

  function markScored(qId) {
    localStorage.setItem(`ab_omr_scored_${qId}`, "1");
  }

  // =========================================================================
  // 6. RENDER LIVE SESSION STATE
  // =========================================================================
  function renderSession(session) {
    currentSession = session || { status: "idle" };

    const waitingView = document.getElementById("omr-waiting-view");
    const activeView = document.getElementById("omr-active-view");
    const homeLiveBadge = document.getElementById("home-omr-live-badge");

    if (!waitingView || !activeView) return;

    renderYouTubeLivePlayer(currentSession);
    syncDoubtBoxAvailability(currentSession);

    if (homeLiveBadge) {
      const isLive =
        currentSession.status === "active" ||
        currentSession.status === "revealed" ||
        !!extractYouTubeId(currentSession.youtubeUrl || "");
      homeLiveBadge.textContent = isLive ? "● LIVE" : "OMR";
      homeLiveBadge.style.background = isLive ? "rgba(239, 68, 68, 0.18)" : "";
      homeLiveBadge.style.borderColor = isLive ? "rgba(239, 68, 68, 0.45)" : "";
      homeLiveBadge.style.color = isLive ? "#fca5a5" : "";
    }

    renderSecretCode(currentSession);

    if (!currentSession || currentSession.status === "idle" || !currentSession.qId) {
      clearTimer();
      waitingView.classList.remove("hidden");
      activeView.classList.add("hidden");
      lastRenderedQId = null;
      return;
    }

    waitingView.classList.add("hidden");
    activeView.classList.remove("hidden");

    const qId = currentSession.qId;
    const isNewQuestion = qId !== lastRenderedQId;

    if (isNewQuestion) {
      lastRenderedQId = qId;
      lastTickSecond = -1;

      const saved = getSavedAnswer(qId);
      mySelectedIdx = saved ? saved.choiceIdx : null;

      if (currentSession.status === "active") {
        window.AB.sfx.notify();
      }
    }

    const qNumEl = document.getElementById("omr-q-number");
    const qTextEl = document.getElementById("omr-question-text");
    if (qNumEl) {
      const subj = currentSession.subject ? ` • ${currentSession.subject}` : "";
      qNumEl.textContent = `Q.${currentSession.qNumber || 1}${subj}`;
    }
    if (qTextEl) {
      qTextEl.textContent =
        currentSession.questionText && currentSession.questionText.trim()
          ? currentSession.questionText
          : `📺 Live Video par dikhaye gaye Question #${currentSession.qNumber || 1} ka sahi OMR bubble bharein:`;
    }

    renderBubbles(currentSession);

    if (currentSession.status === "active") {
      startCountdown(currentSession);
    } else if (currentSession.status === "revealed") {
      clearTimer();
      setTimerUI(0, 1);
      handleRevealEvaluation(currentSession);
    }
  }

  function renderBubbles(session) {
    const grid = document.getElementById("omr-bubbles-grid");
    const feedback = document.getElementById("omr-feedback-banner");
    if (!grid) return;

    const opts = Array.isArray(session.options) && session.options.length === 4
      ? session.options
      : ["Option A", "Option B", "Option C", "Option D"];

    const isRevealed = session.status === "revealed";
    const correctIdx = Number(session.correctIndex);
    const timeExpired = isTimeExpired(session);
    const locked = mySelectedIdx !== null || isRevealed || timeExpired;

    grid.innerHTML = LETTERS.map((letter, idx) => {
      const label = window.AB.escapeHtml(opts[idx] || `Option ${letter}`);
      let cls = "omr-bubble-btn";

      if (isRevealed) {
        if (idx === correctIdx) cls += " correct";
        else if (mySelectedIdx === idx && idx !== correctIdx) cls += " wrong";
      } else if (mySelectedIdx === idx) {
        cls += " selected";
      }

      return `
        <button type="button" class="${cls}" data-omr-idx="${idx}" ${locked ? "disabled" : ""}>
          <span class="omr-circle">${letter}</span>
          <span class="omr-label">${label}</span>
        </button>
      `;
    }).join("");

    if (!locked) {
      grid.querySelectorAll(".omr-bubble-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.getAttribute("data-omr-idx"));
          submitOMRAnswer(idx);
        });
      });
    }

    if (feedback) {
      if (isRevealed) {
        if (mySelectedIdx === null) {
          feedback.innerHTML = `⏱️ Aapne koi option select nahi kiya. Sahi jawab: <strong>Option ${LETTERS[correctIdx] || "?"}</strong>`;
          feedback.style.color = "#f59e0b";
        } else if (mySelectedIdx === correctIdx) {
          feedback.innerHTML = `✅ <strong>Shabaash! Sahi Jawab (${LETTERS[correctIdx]})</strong> — Points leaderboard me add ho gaye!`;
          feedback.style.color = "#10b981";
        } else {
          feedback.innerHTML = `❌ <strong>Galat!</strong> Aapne ${LETTERS[mySelectedIdx]} chuna, sahi jawab <strong>${LETTERS[correctIdx]}</strong> hai.`;
          feedback.style.color = "#ef4444";
        }
      } else if (mySelectedIdx !== null) {
        feedback.innerHTML = `🔒 <strong>Option ${LETTERS[mySelectedIdx]} Locked!</strong> Teacher ke answer reveal ka wait karein...`;
        feedback.style.color = "var(--accent)";
      } else if (timeExpired) {
        feedback.innerHTML = `⏱️ <strong>Time Up!</strong> Ab answer reveal hone wala hai...`;
        feedback.style.color = "#f59e0b";
      } else {
        feedback.innerHTML = `⚡ Jaldi sahi bubble pe tap karein — jitna fast jawab, utne zyada points!`;
        feedback.style.color = "var(--text-sub)";
      }
    }
  }

  // =========================================================================
  // 7. SUBMIT & LOCK OMR ANSWER (ANTI-CHEAT)
  // =========================================================================
  async function submitOMRAnswer(choiceIdx) {
    if (!currentSession || currentSession.status !== "active") return;
    if (mySelectedIdx !== null) return;
    if (isTimeExpired(currentSession)) {
      window.AB.toast("⏱️ Time khatam ho gaya!", "warn");
      renderBubbles(currentSession);
      return;
    }

    const profile = window.AB.getStudentProfile();
    if (!profile || !profile.name) {
      window.AB.toast("Pehle apna account login karein!", "warn");
      return;
    }

    const now = getServerNow();
    const startTime = Number(currentSession.startTime) || now;
    const responseMs = Math.max(100, now - startTime);

    mySelectedIdx = choiceIdx;
    saveLocalAnswer(currentSession.qId, choiceIdx, responseMs);
    window.AB.sfx.click();
    renderBubbles(currentSession);

    if (!window.AB.db || !window.AB.isConfigured) return;

    const uid = window.AB.getStudentId();
    const ansRef = window.AB.db.ref(`${window.AB.PATHS.liveAnswers}/${currentSession.qId}/${uid}`);

    try {
      await ansRef.set({
        uid,
        name: profile.name,
        district: profile.district || "Bihar",
        choice: choiceIdx,
        responseMs,
        submittedAt: window.AB.serverTimestamp
      });
    } catch (err) {
      console.error("[AskBoard OMR] Answer submit error:", err);
      window.AB.toast("Network slow hai, dubara check karein.", "error");
    }
  }

  // =========================================================================
  // 8. COUNTDOWN TIMER
  // =========================================================================
  function isTimeExpired(session) {
    if (!session || !session.startTime || !session.duration) return false;
    const end = Number(session.startTime) + Number(session.duration) * 1000;
    return getServerNow() >= end;
  }

  function clearTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function setTimerUI(remSec, totalSec) {
    const pill = document.getElementById("omr-timer-pill");
    const fill = document.getElementById("omr-timer-fill");
    const cleanRem = Math.max(0, Math.ceil(remSec));

    if (pill) {
      pill.textContent = `${cleanRem}s`;
      pill.classList.toggle("danger", cleanRem > 0 && cleanRem <= 5);
    }
    if (fill) {
      const pct = totalSec > 0 ? Math.max(0, Math.min(100, (remSec / totalSec) * 100)) : 0;
      fill.style.width = `${pct}%`;
    }
  }

  function startCountdown(session) {
    clearTimer();
    const totalSec = Number(session.duration) || 30;
    const endMs = Number(session.startTime) + totalSec * 1000;

    const tick = () => {
      const remMs = endMs - getServerNow();
      const remSec = Math.max(0, remMs / 1000);
      setTimerUI(remSec, totalSec);

      const wholeSec = Math.ceil(remSec);
      if (wholeSec > 0 && wholeSec <= 5 && wholeSec !== lastTickSecond && mySelectedIdx === null) {
        lastTickSecond = wholeSec;
        window.AB.sfx.tick();
      }

      if (remMs <= 0) {
        clearTimer();
        renderBubbles(session);
      }
    };

    tick();
    timerInterval = setInterval(tick, 200);
  }

  // =========================================================================
  // 9. REVEAL EVALUATION & MILLISECOND SPEED SCORING
  // =========================================================================
  async function handleRevealEvaluation(session) {
    const qId = session.qId;
    if (!qId || qId === lastEvaluatedQId) return;
    lastEvaluatedQId = qId;

    const saved = getSavedAnswer(qId);
    const correctIdx = Number(session.correctIndex);

    if (!saved) return;

    const isCorrect = saved.choiceIdx === correctIdx;

    if (isCorrect) {
      window.AB.sfx.correct();
    } else {
      window.AB.sfx.wrong();
    }

    if (isAlreadyScored(qId) || !window.AB.db || !window.AB.isConfigured) return;
    markScored(qId);

    const profile = window.AB.getStudentProfile();
    if (!profile) return;

    const totalMs = (Number(session.duration) || 30) * 1000;
    const speedRatio = Math.max(0, Math.min(1, 1 - saved.responseMs / totalMs));
    const earnedPoints = isCorrect ? Math.round(100 + speedRatio * 50) : 0;
    const xpGain = isCorrect ? 25 : 5;

    const uid = window.AB.getStudentId();
    const scoreRef = window.AB.db.ref(`${window.AB.PATHS.liveScores}/${uid}`);

    try {
      await scoreRef.transaction((cur) => {
        const base = cur || {
          uid,
          name: profile.name,
          district: profile.district || "Bihar",
          score: 0,
          correct: 0,
          attempted: 0,
          totalTimeMs: 0
        };
        base.name = profile.name;
        base.district = profile.district || "Bihar";
        base.score = (Number(base.score) || 0) + earnedPoints;
        base.correct = (Number(base.correct) || 0) + (isCorrect ? 1 : 0);
        base.attempted = (Number(base.attempted) || 0) + 1;
        base.totalTimeMs = (Number(base.totalTimeMs) || 0) + (Number(saved.responseMs) || 0);
        base.updatedAt = Date.now();
        return base;
      });

      await window.AB.addStudentXP(xpGain, {
        omrCorrect: isCorrect ? 1 : 0,
        omrTotal: 1
      });

      if (isCorrect) {
        window.AB.toast(`🎉 +${earnedPoints} Live Points & +${xpGain} XP!`, "success");
      }
    } catch (err) {
      console.error("[AskBoard OMR] Score commit error:", err);
    }
  }

  // =========================================================================
  // 10. SECRET PDF CODE REVEAL BOX
  // =========================================================================
  function renderSecretCode(session) {
    const box = document.getElementById("omr-secret-box");
    const labelEl = document.getElementById("omr-secret-label");
    const codeEl = document.getElementById("omr-secret-code");
    const copyBtn = document.getElementById("omr-copy-secret-btn");

    if (!box || !codeEl) return;

    if (session && session.secretCode && String(session.secretCode).trim()) {
      box.classList.remove("hidden");
      if (labelEl) {
        labelEl.textContent = session.secretCodeLabel || "🔓 Aaj ke Live VVI Notes PDF ka Password:";
      }
      codeEl.textContent = String(session.secretCode).trim();

      if (copyBtn) {
        copyBtn.onclick = () => {
          navigator.clipboard
            ?.writeText(String(session.secretCode).trim())
            .then(() => window.AB.toast("📋 Password copy ho gaya!", "success"))
            .catch(() => window.AB.toast("Code: " + session.secretCode, "info"));
        };
      }
    } else {
      box.classList.add("hidden");
    }
  }

  // =========================================================================
  // 11. HIGH-SCALE TOP-20 LIVE LEADERBOARD + PERSONAL SCORE NODE
  // =========================================================================
  function renderMyLiveRankSummary() {
    const myScoreEl = document.getElementById("omr-my-score");
    const myRankEl = document.getElementById("omr-my-rank");
    const myUid = window.AB.getStudentId();

    const myIdxInTop = top20ScoresCache.findIndex((s) => s.uid === myUid);
    if (myIdxInTop >= 0) {
      if (myRankEl) myRankEl.textContent = `#${myIdxInTop + 1}`;
      if (myScoreEl) myScoreEl.textContent = `${top20ScoresCache[myIdxInTop].score || 0} pts`;
    } else if (myLiveScoreCache && (myLiveScoreCache.attempted || myLiveScoreCache.score)) {
      if (myRankEl) myRankEl.textContent = "Top 20+";
      if (myScoreEl) myScoreEl.textContent = `${myLiveScoreCache.score || 0} pts`;
    } else {
      if (myRankEl) myRankEl.textContent = "-";
      if (myScoreEl) myScoreEl.textContent = "0 pts";
    }
  }

  function bindMyLiveScoreListener() {
    if (!window.AB || !window.AB.db || !window.AB.isConfigured) return;
    const myUid = window.AB.getStudentId();

    if (!myUid) {
      if (myScoreRef) {
        myScoreRef.off();
        myScoreRef = null;
        myScoreBoundUid = "";
      }
      myLiveScoreCache = null;
      renderMyLiveRankSummary();
      return;
    }

    if (myScoreBoundUid === myUid && myScoreRef) return;

    if (myScoreRef) myScoreRef.off();
    myScoreBoundUid = myUid;
    myScoreRef = window.AB.db.ref(`${window.AB.PATHS.liveScores}/${myUid}`);
    myScoreRef.on("value", (snap) => {
      myLiveScoreCache = snap.val() || null;
      renderMyLiveRankSummary();
    });
  }

  function bindLiveLeaderboard() {
    const listEl = document.getElementById("omr-leaderboard-list");
    if (!listEl || !window.AB.db || !window.AB.isConfigured) return;

    // Downloads ONLY Top 20 highest scores instead of all 500-700 students!
    window.AB.db
      .ref(window.AB.PATHS.liveScores)
      .orderByChild("score")
      .limitToLast(20)
      .on("value", (snap) => {
        const raw = snap.val() || {};
        const myUid = window.AB.getStudentId();

        top20ScoresCache = Object.values(raw)
          .filter((s) => s && s.name)
          .sort((a, b) => {
            if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
            return (a.totalTimeMs || 0) - (b.totalTimeMs || 0);
          });

        renderMyLiveRankSummary();

        if (!top20ScoresCache.length) {
          listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:13px;padding:18px 8px;">Abhi tak koi live score nahi hai. Pehla question aate hi rank banegi!</div>`;
          return;
        }

        listEl.innerHTML = top20ScoresCache
          .slice(0, 20)
          .map((s, i) => {
            const rank = i + 1;
            const rankCls = rank <= 3 ? `top-${rank}` : "";
            const rankIcon = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;
            const isMe = s.uid === myUid;

            return `
              <div class="lb-row ${isMe ? "me" : ""}">
                <div class="lb-left">
                  <div class="lb-rank ${rankCls}">${rankIcon}</div>
                  <div style="min-width:0;">
                    <div class="lb-name">${window.AB.escapeHtml(s.name)} ${isMe ? "(You)" : ""}</div>
                    <div class="lb-sub">${window.AB.escapeHtml(s.district || "Bihar")} • ${s.correct || 0}/${s.attempted || 0} Sahi</div>
                  </div>
                </div>
                <div class="lb-score">${s.score || 0} pts</div>
              </div>
            `;
          })
          .join("");
      });
  }

  function refreshUserBindings() {
    bindMyLiveScoreListener();
    bindMyDoubtStatusListener();
    refreshDoubtCooldownUI();
    if (currentYtVideoId) {
      iLikedCurrentVideo = localStorage.getItem(getLikeLocalKey(currentYtVideoId)) === "1";
      updateLikeButtonUI(currentLikesCount, iLikedCurrentVideo);
    }
  }

  // =========================================================================
  // 12. INITIALIZE LIVE OMR ENGINE
  // =========================================================================
  async function initOMR() {
    if (!window.AB || !document.getElementById("omr-waiting-view")) return;
    bindYouTubeControls();
    bindDoubtControls();
    if (!window.AB.db || !window.AB.isConfigured) return;
    if (window.AB.authReady) await window.AB.authReady;

    bindServerTimeOffset();
    bindLiveLeaderboard();
    bindLiveReactionsListener();
    refreshUserBindings();

    window.AB.db.ref(window.AB.PATHS.liveSession).on("value", (snap) => {
      renderSession(snap.val());
    });
  }

  document.addEventListener("DOMContentLoaded", initOMR);

  window.AB = window.AB || {};
  window.AB.OMR = {
    refreshUserBindings
  };
})();
