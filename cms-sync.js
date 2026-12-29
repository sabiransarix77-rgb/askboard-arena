/**
 * AskBoard Arena — Live Master CMS Sync, Full Student UI Customization,
 * Feature ON/OFF Switches, Social Quick Bar, Maintenance Mode & Course Ads
 * Flat Root File: cms-sync.js
 */

(function () {
  'use strict';

  let currentConfig = Object.assign({}, window.AB ? window.AB.DEFAULT_CONFIG : {});
  let bannersList = [];
  let courseAdsList = [];
  let bannerIndex = 0;
  let bannerTimer = null;
  let promoAutoShown = false;

  function hexToRgb(hex) {
    const clean = String(hex || "#00f0ff").replace("#", "").trim();
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return "0, 240, 255";
    return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
  }

  function setSectionVisible(selector, isVisible) {
    document.querySelectorAll(selector).forEach((el) => {
      el.classList.toggle("hidden", !isVisible);
    });
  }

  function setTextAll(selector, text) {
    if (text === undefined || text === null) return;
    document.querySelectorAll(selector).forEach((el) => {
      el.textContent = String(text);
    });
  }

  function applyStudentCustomization(cfg) {
    // 1. Default Theme (only if user hasn't manually chosen dark/light yet)
    const userPickedTheme = localStorage.getItem("ab_student_theme_mode");
    if (!userPickedTheme && typeof window.applyStudentThemeMode === "function") {
      window.applyStudentThemeMode(cfg.defaultTheme === "light" ? "light" : "dark");
    }

    // 2. Header Controls Visibility
    setSectionVisible("#theme-toggle-btn", cfg.showThemeToggle !== false);
    setSectionVisible("[data-student-online-pill]", cfg.showOnlineCount !== false);

    // 3. Home Dashboard Feature Cards ON/OFF
    const showOmr = cfg.showLiveOmr !== false;
    const showBattle = cfg.showBattle1v1 !== false;
    const showToppers = cfg.showToppersTab !== false;

    setSectionVisible("[data-feature='live-omr']", showOmr);
    setSectionVisible("[data-feature='battle-1v1']", showBattle);
    setSectionVisible("[data-feature='toppers-tab']", showToppers);
    setSectionVisible("[data-feature='exam-countdown']", cfg.showExamCountdown !== false);
    setSectionVisible("[data-feature='daily-streak']", cfg.showDailyStreak !== false);
    setSectionVisible("[data-feature='performance-card']", cfg.showPerformanceCard !== false);
    setSectionVisible("[data-feature='invite-card']", cfg.showInviteCard !== false);
    setSectionVisible("[data-feature='doubt-box']", cfg.showDoubtBox !== false);
    setSectionVisible("[data-feature='app-footer']", cfg.showFooter !== false);

    // Adjust mode-grid columns cleanly if 1 of the 2 primary mode cards is hidden
    const modeGrid = document.getElementById("home-mode-grid");
    if (modeGrid) {
      const visibleCount = (showOmr ? 1 : 0) + (showBattle ? 1 : 0);
      modeGrid.classList.toggle("hidden", visibleCount === 0);
      modeGrid.style.gridTemplateColumns = visibleCount === 1 ? "1fr" : "1fr 1fr";
    }

    // Adjust Bottom Nav columns dynamically so hidden tabs never leave empty gaps
    const navEl = document.querySelector(".bottom-nav");
    if (navEl) {
      const navBtns = Array.from(navEl.querySelectorAll(".nav-item"));
      const visibleNavCount = navBtns.filter((b) => !b.classList.contains("hidden")).length;
      navEl.style.gridTemplateColumns = `repeat(${Math.max(1, visibleNavCount)}, 1fr)`;

      // If student is currently on a tab that Admin just turned OFF, jump back to Home
      const activeNav = navEl.querySelector(".nav-item.active");
      if (activeNav && activeNav.classList.contains("hidden") && typeof window.switchStudentTab === "function") {
        window.switchStudentTab("home");
      }
    }

    // 4. Custom Student Texts (Mode Cards, Exam Countdown, Streak XP)
    setTextAll("[data-cms-omr-title]", cfg.omrCardTitle || "Live OMR Arena");
    setTextAll("[data-cms-omr-desc]", cfg.omrCardDesc || "Live Class dekho aur seedha neeche Board OMR bharo.");
    setTextAll("[data-cms-battle-title]", cfg.battleCardTitle || "1v1 Board Battle");
    setTextAll("[data-cms-battle-desc]", cfg.battleCardDesc || "Subject & Chapter chuno, Dost ya Bot se VVI battle khelo.");
    setTextAll("[data-cms-exam-title]", cfg.examTitle || "⏳ Inter Board Exam 2027");
    setTextAll("[data-cms-exam-sub]", cfg.examSubtitle || "1 Feb 2027 • Target 450+ Marks");

    // Trigger countdown & streak UI refresh if present on student page
    if (typeof window.refreshExamCountdownFromCMS === "function") {
      window.refreshExamCountdownFromCMS(cfg.examDate || "2027-02-01");
    }
    if (typeof window.refreshStreakLabelFromCMS === "function") {
      window.refreshStreakLabelFromCMS(Number(cfg.dailyStreakXP) || 20);
    }

    // 5. Coaching Social Channels Quick Bar (YouTube / Telegram / WhatsApp)
    const socialBar = document.getElementById("home-social-bar");
    if (socialBar) {
      const links = [];
      if (cfg.ytChannelUrl && String(cfg.ytChannelUrl).trim()) {
        links.push(`<a href="${window.AB.escapeHtml(cfg.ytChannelUrl.trim())}" target="_blank" rel="noopener noreferrer" class="social-quick-btn yt">▶️ YouTube</a>`);
      }
      if (cfg.tgChannelUrl && String(cfg.tgChannelUrl).trim()) {
        links.push(`<a href="${window.AB.escapeHtml(cfg.tgChannelUrl.trim())}" target="_blank" rel="noopener noreferrer" class="social-quick-btn tg">✈️ Telegram</a>`);
      }
      if (cfg.waGroupUrl && String(cfg.waGroupUrl).trim()) {
        links.push(`<a href="${window.AB.escapeHtml(cfg.waGroupUrl.trim())}" target="_blank" rel="noopener noreferrer" class="social-quick-btn wa">💬 WhatsApp</a>`);
      }

      if (cfg.showSocialBar && links.length > 0) {
        socialBar.innerHTML = links.join("");
        socialBar.classList.remove("hidden");
      } else {
        socialBar.innerHTML = "";
        socialBar.classList.add("hidden");
      }
    }

    // 6. Custom Footer Branding
    setTextAll("[data-cms-footer-prefix]", cfg.footerPrefix || "Designed & Developed with 💖 by");
    setTextAll("[data-cms-footer-brand]", cfg.footerBrandName || "Sabir Ansari");
    document.querySelectorAll("[data-cms-footer-link]").forEach((a) => {
      const url = (cfg.footerBrandUrl || "").trim();
      if (url) {
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      } else {
        a.href = "#";
        a.removeAttribute("target");
      }
    });

    // 7. Maintenance Mode Overlay (Affects Student App ONLY, never Admin/Teacher)
    const maintEl = document.getElementById("maintenance-overlay");
    if (maintEl) {
      const isMaint = !!cfg.maintenanceMode;
      maintEl.classList.toggle("hidden", !isMaint);
      const mt = document.getElementById("maint-title-text");
      const mm = document.getElementById("maint-msg-text");
      if (mt) mt.textContent = cfg.maintenanceTitle || "🛠️ App Update Chal Raha Hai";
      if (mm) mm.textContent = cfg.maintenanceMsg || "Kripya kuch der baad wapas aayein!";
    }
  }

  function applyBranding(cfg) {
    currentConfig = Object.assign({}, window.AB.DEFAULT_CONFIG, cfg || {});

    const accent = currentConfig.accentColor || "#00f0ff";
    document.documentElement.style.setProperty("--accent", accent);
    document.documentElement.style.setProperty("--accent-rgb", hexToRgb(accent));

    setTextAll("[data-cms-appname]", currentConfig.appName || "AskBoard Arena");
    setTextAll("[data-cms-tagline]", currentConfig.tagline || "Inter Board 2027 • Live OMR & 1v1 Battle");

    document.querySelectorAll("[data-cms-logo]").forEach((el) => {
      if (currentConfig.logoUrl && String(currentConfig.logoUrl).trim()) {
        el.innerHTML = `<img src="${window.AB.escapeHtml(currentConfig.logoUrl)}" alt="Logo">`;
      } else {
        const initials = (currentConfig.appName || "AB")
          .split(/\s+/)
          .map((w) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase();
        el.textContent = initials || "AB";
      }
    });

    // Notice Ticker
    const ticker = document.getElementById("notice-ticker");
    const marquee = document.getElementById("notice-marquee-text");
    if (ticker && marquee) {
      const hasNotice = currentConfig.noticeActive !== false && String(currentConfig.noticeText || "").trim().length > 0;
      ticker.classList.toggle("hidden", !hasNotice);
      if (hasNotice) marquee.textContent = String(currentConfig.noticeText).trim();
    }

    // Promo Modal
    const pTitle = document.getElementById("promo-title");
    const pSub = document.getElementById("promo-subtitle");
    const pPrice = document.getElementById("promo-price");
    const pOld = document.getElementById("promo-old-price");
    const pImgWrap = document.getElementById("promo-img-wrap");
    const pImg = document.getElementById("promo-img");
    const pBtn = document.getElementById("promo-cta-btn");

    if (pTitle) pTitle.textContent = currentConfig.promoTitle || "लक्ष्य बैच 2027";
    if (pSub) pSub.textContent = currentConfig.promoSubtitle || "";
    if (pPrice) pPrice.textContent = currentConfig.promoPrice || "";
    if (pOld) {
      pOld.textContent = currentConfig.promoOldPrice || "";
      pOld.classList.toggle("hidden", !currentConfig.promoOldPrice);
    }
    if (pImgWrap && pImg) {
      const hasImg = !!(currentConfig.promoImageUrl && String(currentConfig.promoImageUrl).trim());
      pImgWrap.classList.toggle("hidden", !hasImg);
      if (hasImg) pImg.src = currentConfig.promoImageUrl;
    }
    if (pBtn) {
      pBtn.textContent = currentConfig.promoBtnText || "Batch Join Karein";
      pBtn.href = currentConfig.promoLink || "#";
    }

    const promoModal = document.getElementById("promo-modal");
    if (
      promoModal &&
      currentConfig.promoActive &&
      !currentConfig.maintenanceMode &&
      !promoAutoShown &&
      sessionStorage.getItem("ab_promo_seen") !== "1" &&
      window.AB.getStudentProfile()
    ) {
      promoAutoShown = true;
      sessionStorage.setItem("ab_promo_seen", "1");
      setTimeout(() => {
        const authModal = document.getElementById("auth-modal");
        if (!authModal || authModal.classList.contains("hidden")) {
          promoModal.classList.remove("hidden");
        }
      }, 2200);
    }

    applyStudentCustomization(currentConfig);
    renderBannerSlider();
    renderAllCourseAdSlots();

    // Sync Daily VVI 30/50 Challenge Module with latest Admin config
    if (window.AB.DailyVVI && typeof window.AB.DailyVVI.onConfigUpdate === "function") {
      window.AB.DailyVVI.onConfigUpdate(currentConfig);
    }
  }

  function openPromo() {
    const modal = document.getElementById("promo-modal");
    if (modal) {
      window.AB.sfx.click();
      modal.classList.remove("hidden");
    }
  }

  // =========================================================================
  // HOME BANNER SLIDER
  // =========================================================================
  function renderBannerSlider() {
    const wrap = document.getElementById("banner-slider-wrap");
    const track = document.getElementById("banner-track");
    const dots = document.getElementById("banner-dots");
    if (!wrap || !track || !dots) return;

    if (bannerTimer) {
      clearInterval(bannerTimer);
      bannerTimer = null;
    }

    if (currentConfig.showBannerSlider === false || !bannersList.length) {
      wrap.classList.add("hidden");
      return;
    }

    wrap.classList.remove("hidden");
    bannerIndex = 0;

    track.innerHTML = bannersList
      .map((b) => {
        const tag = b.link ? "a" : "div";
        const hrefAttr = b.link ? `href="${window.AB.escapeHtml(b.link)}" target="_blank" rel="noopener noreferrer"` : "";
        return `
          <${tag} class="banner-slide" ${hrefAttr}>
            <img src="${window.AB.escapeHtml(b.imageUrl)}" alt="${window.AB.escapeHtml(b.title || "Course Banner")}">
            ${b.title ? `<div class="banner-caption">${window.AB.escapeHtml(b.title)}</div>` : ""}
          </${tag}>
        `;
      })
      .join("");

    dots.innerHTML = bannersList
      .map((_, i) => `<button type="button" class="banner-dot ${i === 0 ? "active" : ""}" data-bdot="${i}"></button>`)
      .join("");

    const goTo = (idx) => {
      bannerIndex = (idx + bannersList.length) % bannersList.length;
      track.style.transform = `translateX(-${bannerIndex * 100}%)`;
      dots.querySelectorAll(".banner-dot").forEach((d, i) => d.classList.toggle("active", i === bannerIndex));
    };

    dots.querySelectorAll(".banner-dot").forEach((d) => {
      d.addEventListener("click", () => goTo(Number(d.getAttribute("data-bdot"))));
    });

    if (bannersList.length > 1) bannerTimer = setInterval(() => goTo(bannerIndex + 1), 4500);
  }

  // =========================================================================
  // MULTI-PLACEMENT COURSE ADS RENDERER
  // =========================================================================
  function trackAdClick(adId) {
    if (!adId || !window.AB.db || !window.AB.isConfigured) return;
    window.AB.db.ref(`${window.AB.PATHS.courseAds}/${adId}/clicks`).transaction((cur) => (Number(cur) || 0) + 1).catch(() => {});
  }

  function buildCourseAdCardHtml(ad) {
    const themeCls = ad.theme && ad.theme !== "gold" ? `theme-${window.AB.escapeHtml(ad.theme)}` : "";
    const hasImg = !!(ad.imageUrl && String(ad.imageUrl).trim());
    const hasPrice = !!(ad.price && String(ad.price).trim());
    const hasOld = !!(ad.oldPrice && String(ad.oldPrice).trim());
    const btnText = ad.btnText && String(ad.btnText).trim() ? ad.btnText : "Join Batch →";
    const link = ad.link && String(ad.link).trim() ? ad.link : "";

    return `
      <div class="course-ad-card ${themeCls}" data-course-ad-id="${window.AB.escapeHtml(ad.id)}">
        ${hasImg ? `<img class="course-ad-img" src="${window.AB.escapeHtml(ad.imageUrl)}" alt="${window.AB.escapeHtml(ad.title)}">` : ""}
        <div class="course-ad-body">
          <div class="course-ad-top">
            <span class="course-ad-badge">${window.AB.escapeHtml(ad.badge || "🔥 COURSE OFFER")}</span>
            <span class="course-ad-sponsor">Featured</span>
          </div>
          <div class="course-ad-title">${window.AB.escapeHtml(ad.title || "Special Batch 2027")}</div>
          ${ad.subtitle ? `<div class="course-ad-sub">${window.AB.escapeHtml(ad.subtitle)}</div>` : ""}
          <div class="course-ad-foot">
            <div class="course-ad-pricing">
              ${hasPrice ? `<span class="course-ad-price">${window.AB.escapeHtml(ad.price)}</span>` : ""}
              ${hasOld ? `<span class="course-ad-old">${window.AB.escapeHtml(ad.oldPrice)}</span>` : ""}
            </div>
            ${
              link
                ? `<a href="${window.AB.escapeHtml(link)}" target="_blank" rel="noopener noreferrer" class="course-ad-cta" data-ad-cta="${window.AB.escapeHtml(ad.id)}">${window.AB.escapeHtml(btnText)}</a>`
                : `<button type="button" class="course-ad-cta" data-ad-cta="${window.AB.escapeHtml(ad.id)}" data-open-promo="1">${window.AB.escapeHtml(btnText)}</button>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderAllCourseAdSlots() {
    const slots = document.querySelectorAll("[data-ad-slot]");
    if (!slots.length) return;

    if (currentConfig.adsEnabled === false) {
      slots.forEach((slot) => { slot.innerHTML = ""; });
      return;
    }

    const activeAds = courseAdsList.filter((a) => a && a.active !== false && a.title);

    slots.forEach((slot) => {
      const slotName = slot.getAttribute("data-ad-slot") || "home";
      const matching = activeAds.filter((ad) => {
        const p = String(ad.placement || "home");
        if (p === slotName) return true;
        if (p === "all" && slotName !== "screen") return true;
        return false;
      });

      if (!matching.length) {
        slot.innerHTML = "";
        return;
      }

      slot.innerHTML = matching.map(buildCourseAdCardHtml).join("");
      slot.querySelectorAll("[data-ad-cta]").forEach((btn) => {
        btn.addEventListener("click", () => {
          trackAdClick(btn.getAttribute("data-ad-cta"));
          if (btn.getAttribute("data-open-promo") === "1") openPromo();
        });
      });
    });
  }

  // =========================================================================
  // LIGHTWEIGHT ONLINE & TOTAL COUNTERS
  // =========================================================================
  function bindLightweightCounters() {
    if (!window.AB.db || !window.AB.isConfigured) return;

    window.AB.db.ref(window.AB.PATHS.presence).on("value", (snap) => {
      const count = Object.keys(snap.val() || {}).length;
      document.querySelectorAll("[data-live-online-count]").forEach((el) => { el.textContent = count; });
    });

    window.AB.db.ref(`${window.AB.PATHS.stats}/totalStudents`).on("value", (snap) => {
      const val = Number(snap.val()) || 0;
      document.querySelectorAll("[data-total-students-count]").forEach((el) => { el.textContent = val; });
    });
  }

  // =========================================================================
  // BOOT CMS SYNC (WAITS FOR SILENT AUTH)
  // =========================================================================
  async function initCMS() {
    if (!window.AB) return;

    document.getElementById("close-promo-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      document.getElementById("promo-modal")?.classList.add("hidden");
    });

    applyBranding(window.AB.DEFAULT_CONFIG);

    if (!window.AB.db || !window.AB.isConfigured) return;
    await window.AB.authReady;

    window.AB.db.ref(window.AB.PATHS.config).on("value", (snap) => applyBranding(snap.val()));

    window.AB.db.ref(window.AB.PATHS.banners).on("value", (snap) => {
      const raw = snap.val() || {};
      bannersList = Object.entries(raw)
        .map(([id, val]) => ({ id, ...val }))
        .filter((b) => b && b.imageUrl)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      renderBannerSlider();
    });

    window.AB.db.ref(window.AB.PATHS.courseAds).on("value", (snap) => {
      const raw = snap.val() || {};
      courseAdsList = Object.entries(raw)
        .map(([id, val]) => ({ id, ...val }))
        .filter((a) => a && a.title)
        .sort((a, b) => (Number(a.priority) || 99) - (Number(b.priority) || 99) || (b.updatedAt || 0) - (a.updatedAt || 0));
      renderAllCourseAdSlots();
    });

    bindLightweightCounters();
  }

  document.addEventListener("DOMContentLoaded", initCMS);

  window.AB = window.AB || {};
  window.AB.CMS = {
    getConfig: () => currentConfig,
    openPromo,
    renderAllCourseAdSlots
  };
})();
