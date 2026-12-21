/* Multi-page Starship tracker. Pages set body[data-page]; shared.js provides Starship.*. */
(function () {
  var S = window.Starship;
  if (!S) {
    document.getElementById("main").innerHTML = '<p class="loading">Could not load scripts.</p>';
    return;
  }

  var PAGE = document.body.getAttribute("data-page") || "home";
  var ASSET_V = "20261221e";
  var openNotesBtn = null;
  var notesHoverTimer = null;

  var NAV = [
    { id: "home", href: "index.html", label: "Home" },
    { id: "flights", href: "flights.html", label: "Flights" },
    { id: "compare", href: "compare.html", label: "Compare" },
    { id: "costs", href: "costs.html", label: "Costs" },
    { id: "about", href: "about.html", label: "About" },
  ];

  redirectLegacyHash();

  S.loadData()
    .then(function (data) {
      paintChrome(data);
      try {
        if (PAGE === "home") renderHome(data);
        else if (PAGE === "flights") renderFlights(data);
        else if (PAGE === "flight") renderFlight(data);
        else if (PAGE === "compare") renderCompare(data);
        else if (PAGE === "costs") renderCosts(data);
        else if (PAGE === "about") renderAbout(data);
        else renderHome(data);
      } catch (err) {
        console.error(err);
        document.getElementById("main").innerHTML = '<p class="loading">Something went wrong rendering this page.</p>';
      }
      S.bindStickyOffsets();
      bindTimelineDelegation();
      bindNavToggle();
      bindNotesPopovers();
    })
    .catch(function (err) {
      console.error(err);
      var main = document.getElementById("main");
      if (main) main.innerHTML = '<p class="loading">Could not load flight data.</p>';
    });

  function redirectLegacyHash() {
    if (PAGE !== "home") return;
    var hash = (location.hash || "").toLowerCase();
    var map = {
      "#flights": "flights.html",
      "#next": "index.html",
      "#compare": "compare.html",
      "#costs": "costs.html",
      "#later": "about.html#roadmap",
      "#notes": "about.html",
      "#credits": "about.html#photography",
      "#overview": "index.html",
      "#next-detail": "index.html",
    };
    if (map[hash]) {
      location.replace(map[hash]);
    }
  }

  function paintChrome(data) {
    var top = document.getElementById("topbar");
    if (!top) return;
    var active = PAGE === "flight" ? "flights" : PAGE;
    var links = NAV.map(function (item) {
      var isActive = item.id === active;
      return '<a href="' + item.href + '"' + (isActive ? ' aria-current="page" class="is-active"' : "") + ">" +
        S.esc(item.label) + "</a>";
    }).join("");
    top.innerHTML =
      '<a class="wordmark" href="index.html">Starship</a>' +
      '<button type="button" class="nav-toggle" aria-expanded="false" aria-controls="site-nav">Menu</button>' +
      '<nav class="topnav" id="site-nav" aria-label="Site">' + links + "</nav>" +
      '<p class="updated" id="updated"></p>';
    var stamp = document.getElementById("updated");
    if (stamp) stamp.textContent = "Last updated " + (data.lastUpdatedLabel || data.lastUpdated || "");
    if (data.title) {
      var titles = {
        home: data.title,
        flights: "Flights · " + data.title,
        flight: "Flight · " + data.title,
        compare: "Compare · " + data.title,
        costs: "Costs · " + data.title,
        about: "About · " + data.title,
      };
      document.title = titles[PAGE] || data.title;
    }
  }

  function bindNavToggle() {
    var btn = document.querySelector(".nav-toggle");
    var nav = document.getElementById("site-nav");
    if (!btn || !nav) return;
    btn.addEventListener("click", function () {
      var open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      nav.classList.toggle("is-open", open);
      btn.textContent = open ? "Close" : "Menu";
    });
  }

  function bindTimelineDelegation() {
    var main = document.getElementById("main");
    if (!main) return;
    main.addEventListener("click", function (event) {
      var expandAllBtn = event.target.closest(".tl-expand-all");
      if (expandAllBtn) {
        var timeline = expandAllBtn.closest(".timeline");
        if (!timeline) return;
        var open = expandAllBtn.getAttribute("data-expanded") !== "true";
        timeline.querySelectorAll(".tl-summary[aria-expanded]").forEach(function (btn) {
          S.setTimelineRow(btn, open);
        });
        expandAllBtn.setAttribute("data-expanded", open ? "true" : "false");
        expandAllBtn.textContent = open ? "Collapse all" : "Expand all";
        return;
      }
      var tlSummary = event.target.closest(".tl-summary[aria-expanded]");
      if (tlSummary) {
        var next = tlSummary.getAttribute("aria-expanded") !== "true";
        S.setTimelineRow(tlSummary, next);
        S.syncTimelineExpandAll(tlSummary.closest(".timeline"));
      }
    });
  }

  function resultClass(result) {
    if (result === "Failure") return " failure";
    if (result === "In progress") return " in-progress";
    return "";
  }

  function notesItems(flight) {
    return (flight && flight.uncertain) || [];
  }

  function notesInfoHtml(flight) {
    var items = notesItems(flight);
    if (!items.length) return "";
    var id = "notes-pop-" + flight.n;
    var list = items.map(function (item) { return "<li>" + S.esc(item) + "</li>"; }).join("");
    return '<span class="notes-wrap">' +
      '<button type="button" class="notes-info" aria-label="Notes about this flight" aria-expanded="false" aria-controls="' + id + '" data-flight="' + flight.n + '">' +
      '<span class="notes-info-glyph" aria-hidden="true">ⓘ</span></button>' +
      '<div class="notes-popover" id="' + id + '" role="dialog" aria-label="Notes" hidden>' +
      '<p class="notes-popover-title">Notes</p><ul class="notes-popover-list">' + list + "</ul></div></span>";
  }

  function outcomePairHtml(flight) {
    return '<span class="outcome-pair">' +
      '<span class="tag' + resultClass(flight.result) + '">' + S.esc(flight.result) + "</span>" +
      notesInfoHtml(flight) +
      "</span>";
  }

  function closeNotesPopover() {
    if (!openNotesBtn) return;
    var wrap = openNotesBtn.closest(".notes-wrap");
    var pop = wrap && wrap.querySelector(".notes-popover");
    openNotesBtn.setAttribute("aria-expanded", "false");
    if (pop) {
      pop.hidden = true;
      pop.classList.remove("is-fixed");
      pop.style.top = "";
      pop.style.left = "";
      pop.style.right = "";
      pop.style.bottom = "";
    }
    openNotesBtn = null;
  }

  function positionNotesPopover(btn, pop) {
    pop.classList.add("is-fixed");
    pop.style.visibility = "hidden";
    pop.hidden = false;
    var pad = 12;
    var br = btn.getBoundingClientRect();
    var pr = pop.getBoundingClientRect();
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var top = br.bottom + 8;
    if (top + pr.height > vh - pad) {
      top = Math.max(pad, br.top - pr.height - 8);
    }
    var left = br.right - pr.width;
    if (left < pad) left = pad;
    if (left + pr.width > vw - pad) left = Math.max(pad, vw - pad - pr.width);
    pop.style.top = Math.round(top) + "px";
    pop.style.left = Math.round(left) + "px";
    pop.style.visibility = "";
  }

  function openNotesPopover(btn) {
    if (openNotesBtn && openNotesBtn !== btn) closeNotesPopover();
    var wrap = btn.closest(".notes-wrap");
    var pop = wrap && wrap.querySelector(".notes-popover");
    if (!pop) return;
    openNotesBtn = btn;
    btn.setAttribute("aria-expanded", "true");
    positionNotesPopover(btn, pop);
  }

  function toggleNotesPopover(btn) {
    if (openNotesBtn === btn) closeNotesPopover();
    else openNotesPopover(btn);
  }

  function bindNotesPopovers() {
    var main = document.getElementById("main");
    if (!main || main.getAttribute("data-notes-bound") === "1") return;
    main.setAttribute("data-notes-bound", "1");

    main.addEventListener("click", function (event) {
      var btn = event.target.closest(".notes-info");
      if (btn) {
        event.preventDefault();
        event.stopPropagation();
        toggleNotesPopover(btn);
        return;
      }
      if (openNotesBtn && !event.target.closest(".notes-wrap")) closeNotesPopover();
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeNotesPopover();
    });

    main.addEventListener("mouseover", function (event) {
      var wrap = event.target.closest(".notes-wrap");
      if (!wrap) return;
      var btn = wrap.querySelector(".notes-info");
      if (!btn) return;
      if (notesHoverTimer) clearTimeout(notesHoverTimer);
      notesHoverTimer = setTimeout(function () { openNotesPopover(btn); }, 80);
    });

    main.addEventListener("mouseout", function (event) {
      var wrap = event.target.closest(".notes-wrap");
      if (!wrap) return;
      var next = event.relatedTarget;
      if (next && wrap.contains(next)) return;
      if (notesHoverTimer) clearTimeout(notesHoverTimer);
      notesHoverTimer = setTimeout(function () {
        if (openNotesBtn && wrap.contains(openNotesBtn)) closeNotesPopover();
      }, 160);
    });

    window.addEventListener("resize", closeNotesPopover);
    window.addEventListener("scroll", function () {
      if (openNotesBtn) positionNotesPopover(openNotesBtn, openNotesBtn.closest(".notes-wrap").querySelector(".notes-popover"));
    }, true);
  }

  function livestreamHtml(flight, detail) {
    var live = S.liveWatchHtml(flight, detail, { compact: true });
    if (live) return live;
    var v = detail && detail.video;
    if (!v) return "";
    var href = v.url || v.missionPage || "";
    if (!href) {
      return '<p class="home-stream muted">Webcast not posted yet — usually ~30 minutes before liftoff on spacex.com / X.</p>';
    }
    var label = v.url ? "Watch livestream" : "Flight page / webcast";
    return '<p class="home-stream"><a class="btn" href="' + S.esc(href) + '" target="_blank" rel="noopener noreferrer">' +
      label + "</a></p>";
  }

  function renderHome(data) {
    S.resetMediaClaims();
    var upcoming = S.upcomingFlight(data);
    var active = S.inProgressFlight(data);
    var last = S.lastFlownFlight(data);
    var activeDetail = active ? S.detailOf(active) : null;
    var liveActive = !!(activeDetail && activeDetail.live && activeDetail.live.active);
    var main = document.getElementById("main");

    // Live / in-progress: keep the existing featured-hero treatment.
    if (liveActive) {
      renderLiveHome(data, active, activeDetail, last);
      return;
    }

    // Between flights: last-flight hero + moments + next-up.
    renderBetweenFlightsHome(data, last, upcoming);
  }

  function renderLiveHome(data, featured, detail, last) {
    var photo = S.SITE_PHOTOS[0];
    S.claimMedia(photo.src);
    var brief = data.next && Number(data.next.aboutFlight) === featured.n ? data.next : null;
    var goals = (featured.achieved || featured.goals || []).slice(0, 3);
    var vehicles = (featured.boosterShort || featured.booster || "") + " / " + (featured.shipShort || featured.ship || "");
    var faa = (brief && brief.status) || featured.faa || "FAA status not published";
    var lastBelow = (last && last.n !== featured.n) ? lastCard(last) : "";
    var main = document.getElementById("main");

    main.innerHTML =
      '<section class="home-hero">' +
      S.heroPhotoHtml(photo) +
      '<div class="hero-shade"></div>' +
      '<div class="hero-copy wrap-hero">' +
      '<p class="eyebrow">In progress</p>' +
      '<h1 class="hero-flight"><span>Flight</span> ' + S.esc(featured.n) + "</h1>" +
      '<p class="hero-date">Launched ' + S.esc(featured.dateLocal) + "</p>" +
      '<p class="hero-tz">' + S.esc((brief && brief.plan) || featured.shipOutcome || "Mission still in progress") + "</p>" +
      '<p class="status-line">' + S.esc(faa) + "</p>" +
      '<p class="hero-vehicles">' + S.esc(vehicles) +
      (featured.version ? " · " + S.esc(featured.version) : "") +
      (featured.pad ? " · " + S.esc(featured.pad) : "") +
      "</p>" +
      (goals.length
        ? '<ul class="home-goals">' + goals.map(function (g) { return "<li>" + S.esc(g) + "</li>"; }).join("") + "</ul>"
        : "") +
      livestreamHtml(featured, detail) +
      '<p class="hero-actions"><a class="text-link" href="flight.html?n=' + featured.n + '">Full flight details</a></p>' +
      "</div>" +
      '<p class="hero-credit">' + S.shortCredit(photo) +
      (photo.href ? ' <a href="' + S.esc(photo.href) + '">Source</a>.' : "") +
      "</p>" +
      "</section>" +
      (lastBelow ? '<section class="home-below wrap">' + lastBelow + "</section>" : "");
  }

  function homeHeadlineFor(flight) {
    if (!flight) return "";
    if (flight.homeHeadline) return flight.homeHeadline;
    if (flight.firsts && flight.firsts.length) return flight.firsts[0];
    return flight.shipOutcome || flight.summary || "";
  }

  function homeMomentsFor(flight, detail) {
    if (flight && flight.homeMoments && flight.homeMoments.length) return flight.homeMoments.slice(0, 4);
    var moments = [];
    if (flight && flight.dateLocal) moments.push({ label: "Liftoff", time: flight.dateLocal });
    var timeline = (detail && detail.timeline) || [];
    function findEvent(re) {
      for (var i = 0; i < timeline.length; i += 1) {
        var ev = timeline[i];
        if (re.test(ev.event || "") && (ev.actual || ev.planned)) {
          return { label: ev.event, time: ev.actual || ev.planned };
        }
      }
      return null;
    }
    var orbit = findEvent(/orbit|starlink|payload deploy/i);
    if (orbit) moments.push(orbit);
    else if (flight && flight.achieved) {
      for (var a = 0; a < flight.achieved.length; a += 1) {
        if (/starlink|orbit/i.test(flight.achieved[a])) {
          moments.push({ label: "Orbit / payload", time: flight.achieved[a] });
          break;
        }
      }
    }
    if (flight && flight.boosterOutcome) {
      moments.push({ label: "Booster", time: flight.boosterOutcome });
    }
    var catchEv = findEvent(/ship caught|mechazilla|landing burn shutdown and catch/i);
    if (catchEv) moments.push({ label: catchEv.label, time: catchEv.time });
    else if (flight && flight.shipOutcome) {
      moments.push({ label: "Ship", time: flight.shipOutcome });
    }
    return moments.slice(0, 4);
  }

  function lastFlightHeroMediaHtml(hero) {
    if (!hero || !hero.url) return "";
    S.claimFlightHero(hero);
    if (hero.type === "video") {
      var sources = (hero.sources && hero.sources.length)
        ? hero.sources
        : [{ src: hero.url, type: "video/mp4" }];
      var sourceTags = sources.map(function (s) {
        return '<source src="' + S.esc(s.src) + '"' +
          (s.type ? ' type="' + S.esc(s.type) + '"' : "") +
          (s.media ? ' media="' + S.esc(s.media) + '"' : "") +
          ">";
      }).join("");
      return '<div class="home-hero-stage" aria-hidden="true">' +
        '<video class="flight-hero-video home-hero-video" muted autoplay loop playsinline webkit-playsinline' +
        ' preload="metadata" tabindex="-1" disablePictureInPicture disableRemotePlayback' +
        (hero.poster ? ' poster="' + S.esc(hero.poster) + '"' : "") +
        ">" + sourceTags + "</video></div>";
    }
    return '<div class="home-hero-stage" aria-hidden="true">' +
      '<img class="home-hero-img" src="' + S.esc(hero.url) + '" alt="' + S.esc(hero.caption || "Last flight") +
      '" loading="eager" decoding="async"></div>';
  }

  function lastFlightHeroCreditHtml(hero) {
    if (!hero) return "";
    var caption = hero.caption || "";
    var credit = hero.credit || "© SpaceX";
    var creditUrl = hero.creditUrl || hero.page || "";
    return '<p class="hero-credit">' +
      (caption ? S.esc(caption) + ". " : "") +
      (creditUrl
        ? '<a href="' + S.esc(creditUrl) + '" target="_blank" rel="noopener noreferrer">' + S.esc(credit) + "</a>"
        : S.esc(credit)) +
      ".</p>";
  }

  function momentsHtml(moments) {
    if (!moments || !moments.length) return "";
    return '<ul class="home-moments">' + moments.map(function (m) {
      return '<li class="home-moment">' +
        '<p class="home-moment-label">' + S.esc(m.label) + "</p>" +
        '<p class="home-moment-time">' + S.esc(m.time) + "</p>" +
        "</li>";
    }).join("") + "</ul>";
  }

  function nextUpWebcastHref(detail) {
    var live = detail && detail.live;
    // Prefer the live X broadcast while coverage is active.
    if (live && live.active && live.xBroadcast) return live.xBroadcast;
    if (live && live.missionPage) return live.missionPage;
    if (live && live.xBroadcast) return live.xBroadcast;
    var video = detail && detail.video;
    if (video && (video.url || video.missionPage)) return video.url || video.missionPage;
    return "";
  }

  function nextUpCardHtml(data, upcoming) {
    if (!upcoming) {
      return '<article class="next-up is-empty">' +
        '<p class="eyebrow">Next up</p>' +
        "<h2>Not announced yet</h2>" +
        '<p class="lede">No upcoming flight is listed. Check back when SpaceX names the next one.</p>' +
        '<p class="hero-actions"><a class="text-link" href="flights.html">All flights</a></p>' +
        "</article>";
    }
    var detail = S.detailOf(upcoming);
    var brief = data.next && Number(data.next.aboutFlight) === upcoming.n ? data.next : null;
    var vehiclesExpected = !!upcoming.vehiclesExpected;
    var vehicles = (upcoming.boosterShort || upcoming.booster || "") +
      (upcoming.shipShort || upcoming.ship ? " / " + (upcoming.shipShort || upcoming.ship) : "");
    var dateLine = upcoming.dateLocal || "Date not announced yet";
    var webcast = nextUpWebcastHref(detail);
    var tonight = /\btonight\b/i.test((brief && brief.callout) || "") ||
      /\btonight\b/i.test((brief && brief.status) || "");
    var thumb = "";
    var images = (detail && detail.images) || [];
    for (var i = 0; i < images.length; i += 1) {
      var reserved = S.reservePhoto(images[i]);
      if (!reserved) continue;
      thumb = '<div class="next-up-media photo-frame">' +
        S.photoImgHtml({
          src: reserved.src,
          fallback: reserved.fallback,
          page: reserved.page,
          alt: images[i].alt || images[i].caption || ("Flight " + upcoming.n),
          loading: "lazy",
        }) +
        "</div>";
      break;
    }
    var actions = '<a class="text-link" href="flight.html?n=' + upcoming.n + '">Flight details</a>';
    if (webcast) {
      actions =
        '<a class="btn" href="' + S.esc(webcast) + '" target="_blank" rel="noopener noreferrer">Watch webcast</a> ' +
        actions;
    }
    return '<article class="next-up' + (tonight ? " is-tonight" : "") + '">' +
      thumb +
      '<div class="next-up-copy">' +
      '<p class="eyebrow">' + (tonight ? "Tonight" : "Next up") + "</p>" +
      "<h2>Flight " + S.esc(upcoming.n) + "</h2>" +
      '<p class="next-up-date">' + S.esc(dateLine) + "</p>" +
      (vehicles
        ? '<p class="next-up-vehicles">' + S.esc(vehicles) +
          (vehiclesExpected ? ' <span class="expected-mark">expected</span>' : "") +
          "</p>"
        : '<p class="next-up-vehicles">Vehicles not announced yet</p>') +
      (upcoming.pad ? '<p class="next-up-pad">' + S.esc(upcoming.pad) + "</p>" : "") +
      (brief && brief.callout ? '<p class="next-up-note">' + S.esc(brief.callout) + "</p>" : "") +
      '<div id="countdown" class="home-countdown" hidden></div>' +
      '<p class="hero-actions">' + actions + "</p>" +
      "</div></article>";
  }

  function renderBetweenFlightsHome(data, last, upcoming) {
    var main = document.getElementById("main");
    if (!last) {
      main.innerHTML =
        '<section class="home-rest wrap">' +
        nextUpCardHtml(data, upcoming) +
        "</section>";
      if (upcoming) S.startCountdown(upcoming);
      return;
    }
    var detail = S.detailOf(last);
    var hero = detail && detail.hero;
    var headline = homeHeadlineFor(last);
    var moments = homeMomentsFor(last, detail);
    var media = lastFlightHeroMediaHtml(hero);
    if (!media) {
      var photo = S.SITE_PHOTOS[0];
      S.claimMedia(photo.src);
      media = S.heroPhotoHtml(photo);
    }

    main.innerHTML =
      '<section class="home-hero home-hero-last' + (hero && hero.type === "video" ? " is-video" : "") + '">' +
      media +
      '<div class="hero-shade"></div>' +
      '<div class="hero-copy wrap-hero">' +
      '<p class="eyebrow">Last flight</p>' +
      '<h1 class="hero-flight"><span>Flight</span> ' + S.esc(last.n) + "</h1>" +
      '<p class="hero-date">' + S.esc(last.dateLocal) + "</p>" +
      '<p class="home-result-line">' + outcomePairHtml(last) + "</p>" +
      (headline ? '<p class="home-headline">' + S.esc(headline) + "</p>" : "") +
      "</div>" +
      lastFlightHeroCreditHtml(hero) +
      "</section>" +
      '<section class="home-rest wrap">' +
      '<div class="home-moments-block">' +
      '<div class="home-moments-head">' +
      "<h2>Key moments</h2>" +
      '<a class="text-link" href="flight.html?n=' + last.n + '">Flight details</a>' +
      "</div>" +
      momentsHtml(moments) +
      "</div>" +
      nextUpCardHtml(data, upcoming) +
      "</section>";

    S.mountFlightHeroVideos(main);
    if (upcoming) S.startCountdown(upcoming);
  }

  function lastCard(last) {
    if (!last) return "";
    return '<div class="last-flight">' +
      '<a class="last-flight-link" href="flight.html?n=' + last.n + '">' +
      '<p class="eyebrow">Last flight</p>' +
      '<p class="last-n">Flight ' + S.esc(last.n) + "</p>" +
      '<p class="last-meta">' + S.esc(last.dateLocal) + "</p>" +
      "</a>" +
      '<p class="last-result">' + outcomePairHtml(last) + "</p>" +
      "</div>";
  }

  function thumbForFlight(flight) {
    var detail = S.detailOf(flight);
    var images = (detail && detail.images) || [];
    for (var i = 0; i < images.length; i += 1) {
      var reserved = S.reservePhoto(images[i]);
      if (!reserved) continue;
      return '<div class="flight-thumb photo-frame">' +
        S.photoImgHtml({
          src: reserved.src,
          fallback: reserved.fallback,
          page: reserved.page,
          alt: images[i].alt || ("Flight " + flight.n),
          loading: "lazy",
        }) +
        "</div>";
    }
    return '<div class="flight-thumb is-empty" aria-hidden="true"></div>';
  }

  function renderFlights(data) {
    S.resetMediaClaims();
    S.reserveHeroMedia();
    var list = S.sortedFlights(data, true);
    var rows = list.map(function (flight) {
      return '<article class="flight-row">' +
        '<a class="flight-row-link" href="flight.html?n=' + flight.n + '" aria-label="Flight ' + S.esc(flight.n) + '">' +
        thumbForFlight(flight) +
        '<span class="flight-row-n">' + S.esc(flight.n) + "</span>" +
        '<span class="flight-row-main">' +
        '<span class="flight-row-date">' + S.esc(flight.dateLocal) + "</span>" +
        '<span class="flight-row-sub">' + S.esc(flight.boosterShort) + " / " + S.esc(flight.shipShort) +
        " · " + S.esc(flight.era) + "</span></span></a>" +
        '<span class="flight-row-marks">' + outcomePairHtml(flight) + "</span></article>";
    }).join("");

    document.getElementById("main").innerHTML =
      '<section class="page-band">' +
      '<div class="wrap">' +
      '<header class="page-head band-head"><h1>Flights</h1>' +
      '<p class="lede">Every integrated flight. Open one for timeline, photos and sources.</p></header>' +
      '<div class="flight-index">' + rows + "</div>" +
      "</div></section>";
  }

  function renderFlight(data) {
    S.resetMediaClaims();
    S.reserveHeroMedia();
    S.state.expandAll = true;
    var params = new URLSearchParams(location.search);
    var n = Number(params.get("n"));
    var flight = S.flightByN(data, n);
    var main = document.getElementById("main");
    if (!flight) {
      main.innerHTML = '<section class="page-band"><div class="wrap"><h1>Flight not found</h1>' +
        '<p class="lede"><a href="flights.html">Back to all flights</a></p></div></section>';
      return;
    }
    document.title = "Flight " + flight.n + " · " + (data.title || "Starship");
    var uncertain = flight.uncertain && flight.uncertain.length;
    var goalsTitle = flight.result === "Upcoming" ? "Planned goals" : "Mission goals";
    var lessonsTitle = flight.result === "Upcoming"
      ? "Preparation so far"
      : flight.result === "In progress"
        ? "Notes so far"
        : "Lessons and changes afterwards";
    var sorted = S.sortedFlights(data, false);
    var idx = sorted.findIndex(function (f) { return f.n === flight.n; });
    var prev = idx > 0 ? sorted[idx - 1] : null;
    var next = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null;

    var detail = S.detailOf(flight);
    var windowLine = "";
    if (detail && detail.launchWindow) {
      var lw = detail.launchWindow;
      windowLine = S.prop(
        "Launch window",
        (lw.windowMinutes != null ? lw.windowMinutes + "-minute window · " : "") +
          "opens " + (lw.netLocal || "") +
          (lw.netCT ? " / " + lw.netCT : "") +
          (lw.windowCloseLocal ? " · closes " + lw.windowCloseLocal : "")
      );
    }
    var body =
      '<p class="launch-outcome">' + outcomePairHtml(flight) + "</p>" +
      '<p class="summary">' + S.esc(flight.summary) + "</p>" +
      S.liveWatchHtml(flight, detail) +
      (flight.result === "Upcoming" ? '<div id="countdown" class="home-countdown flight-countdown" hidden></div>' : "") +
      S.estimateBlock(flight.costEstimate, flight.cost) +
      '<dl class="facts">' +
      S.prop("Liftoff", (flight.dateLocal || "") + (flight.utc ? " (" + flight.utc + ")" : "")) +
      windowLine +
      S.prop("Booster / ship", (flight.booster || "") + " / " + (flight.ship || "")) +
      S.prop("Version", flight.version) +
      S.prop("Launch pad", flight.pad) +
      S.prop("Booster outcome", flight.boosterOutcome) +
      S.prop("Ship outcome", flight.shipOutcome) +
      S.prop("FAA", flight.faa) +
      "</dl>" +
      S.bullets(goalsTitle, flight.goals) +
      S.splitBlock(flight.achieved, flight.failed) +
      S.bullets(lessonsTitle, flight.lessons) +
      (uncertain
        ? '<section class="uncertain notes-block"><h4>Notes</h4><ul>' +
          flight.uncertain.map(function (item) { return "<li>" + S.esc(item) + "</li>"; }).join("") +
          "</ul></section>"
        : "") +
      S.detailsPanel(flight) +
      S.sourceList(flight.sources, "Sources");

    var hero = S.flightHeroHtml(flight, detail);
    main.innerHTML =
      hero +
      '<section class="page-band flight-detail">' +
      '<div class="wrap">' +
      '<header class="page-head band-head flight-sticky-title">' +
      '<p class="eyebrow"><a href="flights.html">All flights</a></p>' +
      "<h1>Flight " + S.esc(flight.n) + "</h1>" +
      '<p class="hero-date">' + S.esc(flight.dateLocal) + "</p>" +
      '<p class="flight-sub">' + S.esc(flight.boosterShort) + " / " + S.esc(flight.shipShort) +
      " · " + S.esc(flight.era) + "</p>" +
      "</header>" +
      '<div class="flight-detail-body">' + body + "</div>" +
      '<nav class="flight-pager" aria-label="Adjacent flights">' +
      (prev
        ? '<a class="pager-link" href="flight.html?n=' + prev.n + '"><span class="pager-label">Previous</span><span class="pager-n">Flight ' +
          S.esc(prev.n) + "</span></a>"
        : '<span></span>') +
      (next
        ? '<a class="pager-link next" href="flight.html?n=' + next.n + '"><span class="pager-label">Next</span><span class="pager-n">Flight ' +
          S.esc(next.n) + "</span></a>"
        : '<span></span>') +
      "</nav>" +
      "</div></section>";
    S.mountFlightHeroVideos(main);
    if (flight.result === "Upcoming") S.startCountdown(flight);
  }

  function renderCompare(data) {
    S.resetMediaClaims();
    S.state.compareA = S.state.compareA || 14;
    S.state.compareB = S.state.compareB || 15;
    var options = data.flights.map(function (f) {
      return '<option value="' + f.n + '">Flight ' + f.n + " · " + S.esc(f.result) + "</option>";
    }).join("");
    document.getElementById("main").innerHTML =
      '<section class="page-band"><div class="wide wrap-wide">' +
      '<header class="page-head band-head"><h1>Compare</h1>' +
      '<p class="lede">Text and stats only — no photos or webcasts.</p></header>' +
      '<div class="compare-picks">' +
      '<label class="field"><span class="lbl">Flight A</span><select id="compare-a">' + options + "</select></label>" +
      '<label class="field"><span class="lbl">Flight B</span><select id="compare-b">' + options + "</select></label>" +
      '</div><div id="compare-out"></div></div></section>';
    document.getElementById("compare-a").value = String(S.state.compareA);
    document.getElementById("compare-b").value = String(S.state.compareB);
    document.getElementById("compare-out").innerHTML = S.compareTable(data);
    document.getElementById("compare-a").addEventListener("change", function (event) {
      S.state.compareA = Number(event.target.value);
      document.getElementById("compare-out").innerHTML = S.compareTable(data);
    });
    document.getElementById("compare-b").addEventListener("change", function (event) {
      S.state.compareB = Number(event.target.value);
      document.getElementById("compare-out").innerHTML = S.compareTable(data);
    });
  }

  function renderCosts(data) {
    S.resetMediaClaims();
    var html = S.costsHtml(data);
    // costsHtml already wraps in a band with h2 — restyle via page class
    document.getElementById("main").innerHTML = '<div class="page-costs">' + html + "</div>";
  }

  function renderAbout(data) {
    S.resetMediaClaims();
    var notes = (data.notes || []).map(function (note) { return "<li>" + S.esc(note) + "</li>"; }).join("");
    document.getElementById("main").innerHTML =
      '<section class="page-band" id="notes"><div class="wrap">' +
      '<header class="page-head band-head"><h1>About</h1>' +
      '<p class="lede">' + S.esc(data.intro || "") + "</p></header>" +
      (data.timezoneNote ? '<p class="timezone">' + S.esc(data.timezoneNote) + "</p>" : "") +
      "<h2>Notes</h2>" +
      '<ul class="about-notes">' + notes + "</ul>" +
      S.sourceList(data.indexLinks, "Further reading") +
      "</div></section>" +
      S.laterHtml(data).replace('id="later"', 'id="roadmap"') +
      S.creditsHtml().replace('id="credits"', 'id="photography"');
  }
})();
