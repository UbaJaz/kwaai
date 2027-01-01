const { html, raw } = require('./html');
const { QUALITY, SCALES, TAGS, MAX_TAGS, MAX_BODY, MAX_TIP, MIN_FOR_RANKING, FREE_COMMENTS, RANKINGS } = require('./ratings');
const { REPORT_REASONS, HIDE_AFTER_REPORTS } = require('./moderation');
const { ordinal, entryStatus } = require('./planner');
const Marks = require('../public/marks-math');
const Study = require('./study');
const Classes = require('./classes');
const Ranks = require('./ranks');
const { MARK_NAMES, nextMark } = Classes;

// "Tuts: can miss 1 more" and the like, for a DP status from Classes.dpStatus
const DP_KIND = { tut: 'Tuts', prac: 'Pracs' };
const dpText = (kind, d) => (d.state === 'lost' ? `${DP_KIND[kind]}: DP out of reach` : d.canMiss === 0 ? `${DP_KIND[kind]}: can't miss another` : `${DP_KIND[kind]}: can miss ${d.canMiss} more`);
const NEXT_MARK = Object.fromEntries(Object.keys(MARK_NAMES).map((m) => [m, nextMark(m)]));

const fmt = (n) => (n == null ? '–' : Number(n).toFixed(1));
const month = (iso) => new Date(iso.replace(' ', 'T') + 'Z').toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- layout ----------

const DEFAULT_DESCRIPTION = 'Course ratings, workload scores and tips from South African university students, starting at UCT. Unofficial and not affiliated with any university.';

// Sign-in links remember the page you were on, so you land back there afterwards.
const loginHref = (back) => (back && back !== '/' && !back.startsWith('/login') && !back.startsWith('/auth') ? `/login?next=${encodeURIComponent(back)}` : '/login');

// Phones get an app-style tab bar at the bottom instead of the top nav: four tabs for the daily things and a More
// sheet for the rest. Icons are 24px line drawings in the text colour.
const TAB_ICONS = {
  today: html`<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><circle cx="12" cy="15.5" r="1.6"/>`,
  study: html`<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>`,
  week: html`<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M9 9v12M15 9v12"/>`,
  courses: html`<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19"/>`,
  plan: html`<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17"/>`,
  classes: html`<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5a3 3 0 0 1 0 6M18 14c2 .7 3.5 2.6 3.5 5"/>`,
  more: html`<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>`,
};
// Students: the planner and courses lead; Study (timer and friends) is a secondary link in More.
const TABS = [['/today', 'Today', 'today'], ['/plan', 'Planner', 'plan'], ['/week', 'Week', 'week'], ['/courses', 'Courses', 'courses']];
// Lecturers (staff accounts) get none of the student tabs.
const STAFF_TABS = [['/classes', 'Classes', 'classes'], ['/courses', 'Courses', 'courses']];
const icon = (name) => html`<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">${TAB_ICONS[name]}</svg>`;

function tabBar({ user, isMod, isAdmin, testTools, here }) {
  const on = (href) => here === href || here.startsWith(`${href}/`);
  const staff = user?.role === 'staff';
  const tail = [...(isMod ? [['/mod', 'Moderation']] : []), ...(isAdmin && testTools ? [['/admin/tools', 'Test tools']] : []), ['/about', 'About Kwaai']];
  // three headed lists (N5): Study, Courses, Account
  const groups = (staff
    ? [['Courses', [['/rankings', 'Course rankings']]], ['Account', [['/account', 'Account'], ...tail]]]
    : [
      ['Study', [['/study', 'Study timer'], ['/cards', 'Flashcards'], ['/study/leaderboards', 'Study leaderboards'], ['/groups', 'Study groups']]],
      ['Courses', [['/marks', 'Marks and DP'], ['/year', 'Your year'], ['/rankings', 'Course rankings']]],
      ['Account', [...(user ? [['/classes', 'Classes'], ['/account', 'Account'], ['/account/profile', 'Leaderboard settings']] : []), ...tail]],
    ]);
  const more = groups.flatMap(([, links]) => links);
  // a page in the More list (like /study/leaderboards) lights More, not the tab its path starts with
  const moreOn = more.some(([href]) => on(href));
  return html`<nav class="tabbar" aria-label="App">
    ${(staff ? STAFF_TABS : TABS).map(([href, label, name]) => html`<a href="${href}" class="tab" ${on(href) && !moreOn ? html`aria-current="page"` : ''}>${icon(name)}<span>${label}</span></a>`)}
    <details class="tab tab-more" data-tab-more>
      <summary ${moreOn ? html`aria-current="page"` : ''}>${icon('more')}<span>More</span></summary>
      <div class="more-sheet">
        ${groups.map(([head, links]) => html`<p class="more-head">${head}</p>${links.map(([href, label]) => html`<a href="${href}" ${on(href) ? html`aria-current="page"` : ''}>${label}</a>`)}`)}
      </div>
    </details>
  </nav>`;
}

// Course info and planning lead; Study (timer, friends) is the last, optional link. Staff see their own short list.
const NAV = [['/courses', 'Courses'], ['/plan', 'Planner'], ['/week', 'My week'], ['/marks', 'Marks'], ['/rankings', 'Rankings'], ['/study', 'Study']];
const STAFF_NAV = [['/classes', 'Classes'], ['/courses', 'Courses'], ['/about', 'About']];

// description and path feed the link preview WhatsApp and other apps show when someone pastes a link.
// uni sets the accent colour for the university being browsed; the Kwaai brand colours never change.
function layout({ title, user, isMod, isAdmin, testTools, hasSamples = false, demoMode = false, flash, site = {}, uni, here = '', description = DEFAULT_DESCRIPTION, path }, body) {
  const fullTitle = title ? `${title} · Kwaai` : 'Kwaai: find out if a course is kwaai before you register';
  const on = (href) => (here === href || here.startsWith(`${href}/`) ? 'page' : null);
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${fullTitle}</title>
<meta name="description" content="${description}">
<meta property="og:site_name" content="Kwaai">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_ZA">
<meta property="og:title" content="${fullTitle}">
<meta property="og:description" content="${description}">
${path && site.origin ? html`<meta property="og:url" content="${site.origin}${path}"><link rel="canonical" href="${site.origin}${path}">` : ''}
${site.origin ? html`<meta property="og:image" content="${site.origin}/og-card.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Kwaai: is your course kwaai or nah?">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#151d2b">
<link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/bricolage-grotesque-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<link rel="icon" href="/kwaai-icon.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/kwaai-icon-180.png">
<script src="/app.js" defer></script>
</head>
<body${uni ? html` style="--uni:${uni.accent};--uni-soft:${uni.soft}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
<div class="notice">${demoMode ? html`<strong>Demo.</strong> Every lecturer, student, course and review here is made up. ` : ''}Unofficial student project. Not affiliated with ${uni ? uni.short : 'any university'}.${hasSamples ? html` Reviews marked <span class="badge sample">Sample</span> are demo data.` : ''}</div>
<header class="site-header">
  <div class="wrap header-row">
    <a class="logo" href="/"><img src="/kwaai-icon.svg" alt="" width="30" height="30"><span>kwaai</span></a>
    <nav class="nav" aria-label="Main">
      ${(user?.role === 'staff' ? STAFF_NAV : NAV).map(([href, label]) => html`<a href="${href}" ${on(href) ? html`aria-current="page"` : ''}>${label}</a>`)}
      ${user?.role === 'staff' ? html`<a href="/account" ${on('/account') ? html`aria-current="page"` : ''}>Account</a>` : user ? html`<a href="/classes" ${on('/classes') ? html`aria-current="page"` : ''}>Classes</a><a href="/account" ${on('/account') ? html`aria-current="page"` : ''}>Account</a>` : ''}
      ${isMod ? html`<a href="/mod" class="nav-mod">Moderation</a>` : ''}
      ${isAdmin && testTools ? html`<a href="/admin/tools" class="nav-mod">Test tools</a>` : ''}
    </nav>
    <div class="header-end">
      ${uni ? html`<a class="uni-chip" href="/universities" aria-label="${uni.name}. Change university"><i aria-hidden="true"></i>${uni.short}</a>` : ''}
      ${user
        ? html`<form method="post" action="/logout" class="inline"><button class="link-btn" title="${user.email}">Sign out</button></form>`
        : html`<a class="btn btn-small btn-outline" href="${loginHref(here)}">Sign in</a>`}
    </div>
  </div>
</header>
<div class="uni-band"></div>
<main class="wrap" id="main">
${testTools && user?.is_test && !user.is_admin ? html`<div class="flash flash-info test-banner" role="status">You're signed in as a test student (${user.email}). <a href="/admin/login">Sign in as admin again</a></div>` : ''}
${flash ? html`<div class="flash flash-${flash.type}" role="status">${flash.text}</div>` : ''}
${body}
</main>
<footer class="site-footer">
  <div class="wrap footer-row">
    <p class="footer-brand"><img src="/kwaai-icon.svg" alt="" width="22" height="22"> kwaai</p>
    <p>Kwaai is made by two UCT students, <a href="https://ubayd.me">Ubayd Hattas</a> and <a href="https://jaswin.me">Jaswin Chinthala</a>. It isn't affiliated with, endorsed by or run by any university. Reviews are students' personal opinions.</p>
    <p><a href="/about">About us</a> · <a href="/universities">Universities</a> · <a href="/rules">House rules</a> · <a href="/takedown">Report or request removal</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
  </div>
</footer>
<aside class="install-banner card" data-install hidden aria-label="Add Kwaai to your home screen">
  <img src="/kwaai-icon-192.png" alt="" width="44" height="44">
  <div><strong>Add Kwaai to your home screen</strong><p class="meta" data-install-text>It opens like an app, and Today and your week work without a connection.</p></div>
  <div class="install-actions"><button type="button" class="btn btn-small" data-install-add>Add</button><button type="button" class="btn btn-small btn-quiet" data-install-later>Not now</button></div>
</aside>
${tabBar({ user, isMod, isAdmin, testTools, here })}
</body>
</html>`;
}

// ---------- small components ----------

// A score is always a number with five small bars filled to the nearest half point.
const segs = (n) => {
  const v = Math.round(n * 2) / 2;
  return html`<span class="seg" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => html`<i class="${v >= i ? 'f' : v >= i - 0.5 ? 'h' : ''}"></i>`)}</span>`;
};
// toned colours the number by how good it is; off for scores where high isn't better (workload, exam difficulty)
const tone = (n) => (n >= 3.8 ? 'score-good' : n >= 2.8 ? 'score-mid' : 'score-low');
const chip = (n, big, toned = true) => html`<span class="score ${big ? 'score-big' : ''} ${toned && n != null ? tone(n) : ''}" role="img" aria-label="${n == null ? 'No rating yet' : `${fmt(n)} out of 5`}"><b>${fmt(n)}</b>${n == null ? '' : segs(n)}</span>`;
const sampleBadge = (on) => (on ? html`<span class="badge sample" title="Demo data, not a real student's review">Sample</span>` : '');

function bars(stats) {
  return html`<div class="bars">
    ${QUALITY.map((c) => html`<div class="bar-row"><span class="bar-label">${c.label}</span><span class="bar"><span style="width:${(stats[c.key] || 0) * 20}%"></span></span><span class="bar-num">${fmt(stats[c.key])}</span></div>`)}
    ${SCALES.map((c) => html`<div class="bar-row scale"><span class="bar-label">${c.label}</span><span class="bar"><span style="width:${(stats[c.key] || 0) * 20}%"></span></span><span class="bar-num">${stats[c.key] == null ? '–' : `${fmt(stats[c.key])}/5`}</span></div>`)}
  </div>`;
}

function courseCard(c) {
  return html`<a class="card course-card" href="/courses/${c.code}">
    <div class="course-card-top"><span class="code">${c.code}</span><span>${sampleBadge(c.has_sample)} ${chip(c.overall)}</span></div>
    <div class="course-title">${c.title}</div>
    <div class="meta">${c.dept_name}${c.credits ? ` · ${c.credits} credits` : ''} · ${c.n ? plural(c.n, 'review') : 'No reviews yet'}</div>
  </a>`;
}

function reviewCard(r, { user, uni, lecturerLink = true, courseLink = false, hideBody = false } = {}) {
  const tags = r.tags ? r.tags.split('|') : [];
  const mine = user && r.user_id === user.id;
  return html`<article class="card review" id="review-${r.id}">
    <div class="review-head">
      ${chip(r.overall, true)}
      <div>
        <div class="review-who">
          ${courseLink ? html`<a href="/courses/${r.course}">${r.course}</a> · ` : ''}
          ${r.lecturer_id
            ? lecturerLink ? html`<a href="/lecturers/${r.lecturer_id}">${r.lecturer_name}</a>` : r.lecturer_name
            : html`<span class="muted">Lecturer not listed</span>`}
          · ${r.year}
        </div>
      </div>
      ${sampleBadge(r.is_sample)}
    </div>
    <dl class="mini">
      ${QUALITY.map((c) => html`<div><dt>${c.label}</dt><dd>${r[c.key]}</dd></div>`)}
      ${SCALES.map((c) => html`<div class="scale"><dt>${c.label}</dt><dd>${r[c.key]}/5</dd></div>`)}
    </dl>
    ${tags.length ? html`<div class="tags">${tags.map((t) => html`<span class="tag">${t}</span>`)}</div>` : ''}
    ${r.body ? hideBody ? html`<p class="review-body locked"><span aria-hidden="true">🔒</span> Comment hidden. <a href="#gate">How to read it</a></p>` : html`<p class="review-body">${r.body}</p>` : ''}
    <div class="review-foot">
      <span class="muted">A ${uni?.short ?? 'UCT'} student, verified by email · ${month(r.created_at)}</span>
      <span class="review-actions">
        ${mine ? html`<form method="post" action="/reviews/${r.id}/delete" class="inline" data-confirm="Delete your review? This can't be undone."><button class="link-btn">Delete mine</button></form>` : ''}
        <details class="report">
          <summary><span aria-hidden="true">⚑</span> Report</summary>
          <form method="post" action="/reviews/${r.id}/report" class="report-form">
            <p class="report-title">What's wrong with this review?</p>
            ${REPORT_REASONS.map((x, i) => html`<label class="radio"><input type="radio" name="reason" value="${x.key}" ${i === 0 ? 'required' : ''}> ${x.label}</label>`)}
            <textarea name="details" maxlength="500" rows="2" placeholder="Anything we should know? (optional)"></textarea>
            <button class="btn btn-small">Send report</button>
            <p class="fine">Serious reports hide the review straight away until a moderator checks it. Are you the person this is about? <a href="/takedown?review=${r.id}">Request removal</a>.</p>
          </form>
        </details>
      </span>
    </div>
  </article>`;
}

// Percent of students who voted kwaai, once there are enough votes to mean something.
const kwaaiPct = (votes) => (votes.n >= MIN_FOR_RANKING ? Math.round((votes.lekker / votes.n) * 100) : null);

// One line with the numbers, used for the link preview.
function courseSummary(c, stats, votes) {
  const pct = kwaaiPct(votes);
  const parts = [];
  if (pct != null) parts.push(`${pct}% of ${votes.n} students say kwaai`);
  if (stats.n) parts.push(`Exam difficulty ${fmt(stats.difficulty)}/5`, `Workload ${fmt(stats.workload)}/5`, plural(stats.n, 'review'));
  if (!parts.length) parts.push("No votes yet. Took it? Say if it's kwaai or nah");
  return `${c.code} ${c.title}. ${parts.join(' · ')}.`;
}

function whatsappLink(c, votes, origin) {
  const pct = kwaaiPct(votes);
  const text = pct != null
    ? `Is ${c.code} kwaai or nah? ${pct}% of students say kwaai. ${origin}/courses/${c.code}`
    : `Is ${c.code} kwaai or nah? Took it? Vote here: ${origin}/courses/${c.code}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function verdictBox(ctx, { c, votes, myVerdict, years }) {
  const pct = kwaaiPct(votes);
  const mine = myVerdict && myVerdict.status !== 'removed' ? myVerdict : null;
  return html`<section class="card verdict-box" id="verdict">
    <div class="verdict-head">
      <h2>Took ${c.code}? Kwaai or nah?</h2>
      ${pct != null
        ? html`<div><p class="verdict-result"><strong>${pct}%</strong> say kwaai <span class="meta">from ${plural(votes.n, 'vote')}</span></p>
          <div class="verdict-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
          <p class="verdict-split fine"><span>${pct}% kwaai</span><span>${100 - pct}% nah</span></p></div>`
        : html`<p class="meta">${votes.n ? `${plural(votes.n, 'vote')} so far. The result shows from ${MIN_FOR_RANKING} votes.` : 'No votes yet.'}</p>`}
    </div>
    ${ctx.user
      ? html`${mine ? html`<p class="meta">You voted <strong>${mine.lekker ? 'kwaai' : 'nah'}</strong> (${mine.year}).${mine.status === 'held' ? ' It counts once a moderator has checked your tip.' : ''} Vote again to change it.</p>` : ''}
        <form method="post" action="/courses/${c.code}/verdict" class="verdict-form">
          <details class="verdict-extra" ${mine?.tip ? 'open' : ''}>
            <summary>Add a tip for next year <span class="hint">optional</span></summary>
            <div class="form-row two">
              <label>Tip for next year's class <span class="hint">Max ${MAX_TIP} characters</span>
                <input name="tip" maxlength="${MAX_TIP}" value="${mine?.tip ?? ''}" placeholder="e.g. Start the assignments the day they come out">
              </label>
              <label>Year you took it
                <select name="year">${years.map((y) => html`<option ${String(mine?.year ?? years[0]) === String(y) ? 'selected' : ''}>${y}</option>`)}</select>
              </label>
            </div>
          </details>
          <div class="verdict-buttons">
            <button class="btn btn-big btn-kwaai" name="lekker" value="1">Kwaai</button>
            <button class="btn btn-big btn-nah" name="lekker" value="0">Nah</button>
          </div>
          <p class="fine">Votes are anonymous. Tips follow the <a href="/rules">house rules</a>, and any that might break them wait for a moderator. Want to say more? <a href="/courses/${c.code}/review">Write a full review</a>.</p>
        </form>
        ${mine ? html`<form method="post" action="/verdicts/${mine.id}/delete" class="inline" data-confirm="Delete your vote on ${c.code}?"><button class="link-btn fine">Delete my vote</button></form>` : ''}`
      : html`<div class="verdict-buttons">
          <a class="btn btn-big btn-kwaai" href="${loginHref(`/courses/${c.code}#verdict`)}">Kwaai</a>
          <a class="btn btn-big btn-nah" href="${loginHref(`/courses/${c.code}#verdict`)}">Nah</a>
        </div>
        <p class="fine">Sign in with your @myuct.ac.za email to vote. Votes are anonymous.</p>`}
  </section>`;
}

function tipList(tips, locked) {
  return html`<ul class="tips">${tips.map((t, i) => locked && i >= FREE_COMMENTS
    ? html`<li class="card tip"><span class="tip-verdict ${t.lekker ? 'yes' : 'no'}">${t.lekker ? 'Kwaai' : 'Nah'}</span><p class="tip-text locked"><span aria-hidden="true">🔒</span> Tip hidden. <a href="#gate">How to read it</a></p></li>`
    : html`<li class="card tip" id="tip-${t.id}">
    <span class="tip-verdict ${t.lekker ? 'yes' : 'no'}">${t.lekker ? 'Kwaai' : 'Nah'}</span>
    <div>
      <p class="tip-text">${t.tip}</p>
      <div class="review-foot tip-foot">
        <span class="muted">Took it in ${t.year}</span>
        <form method="post" action="/verdicts/${t.id}/report" class="inline" data-confirm="Report this tip? It will be hidden until a moderator checks it."><button class="link-btn"><span aria-hidden="true">⚑</span> Report</button></form>
      </div>
    </div>
  </li>`)}</ul>`;
}

// Marks which review comments a reader who hasn't contributed can't see: everything after the first few.
function hideAfterFree(reviews, locked) {
  let shown = 0;
  return reviews.map((r) => {
    if (!r.body || !locked) return { r, hideBody: false };
    shown += 1;
    return { r, hideBody: shown > FREE_COMMENTS };
  });
}

function gateNotice(ctx, hidden) {
  if (!hidden) return '';
  return html`<div class="card gate" id="gate">
    <p><strong>${plural(hidden, 'more comment')} on this page.</strong> Vote kwaai or nah on any course you've taken and you can read every comment on the site. It takes about ten seconds.</p>
    ${ctx.user ? html`<a class="btn" href="/courses">Find a course you've taken</a>` : html`<a class="btn" href="${loginHref(ctx.here)}">Sign in with your student email</a>`}
  </div>`;
}

function rankList(rows, toned = true) {
  if (!rows.length) return html`<p class="empty">Not enough reviews yet. Things need reviews from at least ${MIN_FOR_RANKING} students to be ranked.</p>`;
  return html`<ol class="rank-list">
    ${rows.map((r, i) => html`<li>
      <span class="rank-pos">${i + 1}</span>
      <a href="/courses/${r.code}" class="rank-name">
        <span class="code">${r.code}</span> ${r.title}
        ${sampleBadge(r.is_sample)}
        <span class="meta">${r.dept_name} · ${plural(r.n, 'review')}</span>
      </a>
      <span class="rank-score">${chip(r.score, false, toned)}</span>
    </li>`)}
  </ol>`;
}

// ---------- pages ----------

// The two things to do on Kwaai. Rating comes first from the end of exams until registration opens in January
// (that's when 2026 courses are fresh in students' minds); planning comes first the rest of the year.
const pathCard = (p) => html`<a class="card path" href="${p.href}">
  <span class="label">${p.when}</span>
  <h2>${p.title}</h2>
  <p>${p.text}</p>
  <span class="path-go">${p.action} →</span>
</a>`;

function homePaths(ctx, ratingSeason) {
  const rate = {
    href: ctx.user ? '/courses' : '/login?next=%2Fcourses',
    when: 'Took a course this year?',
    title: 'Rate it kwaai or nah',
    text: "One tap and an optional tip for next year's class. It takes ten seconds, and you can then read every comment and tip on the site.",
    action: ctx.user ? 'Find a course you took' : 'Sign in with your student email',
  };
  const planner = {
    href: '/plan',
    when: 'Choosing courses for next year?',
    title: 'Plan your semesters',
    text: 'Add the courses you are considering. Kwaai flags lecture clashes, checks entry requirements and shows how much of your mark rides on exams. Your week then shows lectures, tuts and tests.',
    action: 'Open the planner',
  };
  return ratingSeason ? [rate, planner] : [planner, rate];
}

// Below the student hub: the two other things Kwaai does, each for a different person.
function homeMore(ctx) {
  return [
    {
      href: ctx.user ? '/classes' : '/login?next=%2Fclasses',
      when: 'For lecturers and tutors',
      title: 'Set up a class',
      text: 'Students join with a link. Take lecture and tut attendance, send announcements, see live tut attendance and spot students who are falling behind.',
      action: ctx.user ? 'Open Classes' : 'Sign in with your staff email',
    },
    {
      href: '/study',
      when: 'Optional, for fun',
      title: 'Study timer and friends',
      text: 'Time your study, keep a streak and compete with friends on a leaderboard. No sign-in needed to try the timer.',
      action: 'Try the timer',
    },
  ];
}

// The streak count with its flame. The flame is lit once today counts. data-celebrate (today's date) tells
// public/app.js to play the once-a-day celebration, bigger on a milestone; it plays once per device per day.
function streakBadge(s) {
  const today = Study.saDay(Date.now());
  return html`<span class="streak${s.todayDone ? ' is-lit' : ''}" data-streak="${s.current}" ${s.todayDone ? html`data-celebrate="${today}" data-milestone="${Study.milestone(s.current) || ''}"` : ''}><span class="flame" aria-hidden="true">🔥</span><span class="streak-n">${s.current}</span> ${s.current === 1 ? 'day' : 'days'}</span>`;
}

// ---- weekly quests (src/quests.js) ----
const questProgress = (x) => (x.unit === 'min' ? `${Study.hoursText(x.value)} of ${Study.hoursText(x.target)}` : `${x.value} of ${x.target}`);
// what just got finished, in a sentence: "Quest done: Study twice in one day." and a full week when it's all three
function questNews(qs) {
  if (!qs.news.length) return '';
  const all = qs.quests.every((x) => x.done);
  return html`<p class="quest-news" role="status"><strong>${qs.news.length === 1 ? 'Quest done' : 'Quests done'}:</strong> ${qs.news.map((x) => x.title).join('; ')}.${all ? ' That\'s all three: a full week.' : ''}</p>`;
}
// the week's three quests with progress bars, on Study and the rank page
function questCard(qs) {
  const done = qs.quests.filter((x) => x.done).length;
  return html`<section class="card panel quests" id="quests" aria-labelledby="quests-title">
    <h2 id="quests-title">This week's quests</h2>
    ${questNews(qs)}
    <p class="meta">${done === qs.quests.length ? 'All three done. A full week.' : `${done} of ${qs.quests.length} done.`} New quests every Monday.</p>
    <ul class="plain quest-list">${qs.quests.map((x) => html`<li class="quest${x.done ? ' is-done' : ''}">
      <span class="quest-tick" aria-hidden="true">${x.done ? '✓' : ''}</span>
      <div>
        <p class="quest-title">${x.title}${x.done ? html`<span class="sr-only"> (done)</span>` : ''}</p>
        <span class="quest-bar" aria-hidden="true"><i style="width:${Math.round((x.value / x.target) * 100)}%"></i></span>
        <span class="meta">${questProgress(x)}</span>
      </div>
    </li>`)}</ul>
  </section>`;
}
// one line on Today: what was just finished, or the unfinished quest that's closest to done
function questStrip(qs) {
  const open = qs.quests.filter((x) => !x.done).sort((a, b) => b.value / b.target - a.value / a.target)[0];
  return html`<a class="card today-strip quest-strip" href="/study#quests">
    <strong>${open ? 'Quest' : 'Quests'}</strong>
    <span>${open ? html`${open.title} · ${questProgress(open)}` : 'All three done this week. New ones on Monday.'}</span>
    ${qs.news.length ? html`<span class="quest-news-inline" role="status">Just done: ${qs.news.map((x) => x.title).join('; ')}</span>` : ''}
  </a>`;
}

// ---- study ranks (src/ranks.js) ----
// A rank's emblem: one shape per tier, filled with the tier colour from CSS (.tier-gold and so on), and one chevron
// per division. Drawn inline, so there are no image files to download.
const EMBLEM_SHAPES = {
  shield: 'M20 3 L35 9 V22 C35 30 28 35 20 38 C12 35 5 30 5 22 V9 Z',
  crest: 'M20 2 L26 8 L35 6 V22 C35 30 28 35 20 38 C12 35 5 30 5 22 V6 L14 8 Z',
  gem: 'M12 4 H28 L37 15 L20 38 L3 15 Z',
  star: 'M20 2 L25 13 L37 14 L28 23 L31 37 L20 30 L9 37 L12 23 L3 14 L15 13 Z',
};
const TIER_SHAPE = { bronze: 'shield', silver: 'shield', gold: 'shield', platinum: 'crest', diamond: 'gem', kwaai: 'star' };
function emblem(r, size = 'sm') {
  const d = EMBLEM_SHAPES[TIER_SHAPE[r.tier] || 'shield'];
  const chevrons = r.division == null ? [] : Array.from({ length: r.division + 1 }, (_, i) => 15 + i * 5);
  return html`<svg class="emblem emblem-${size} tier-${r.tier || 'none'}" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <path class="emblem-body" d="${d}"></path>
    <path class="emblem-inset" d="${d}" transform="translate(4 4) scale(.8)"></path>
    ${chevrons.map((y) => html`<path class="emblem-mark" d="M14 ${y} L20 ${y + 4} L26 ${y}"></path>`)}
    ${r.tier === 'kwaai' ? html`<circle class="emblem-mark" cx="20" cy="21" r="3"></circle>` : ''}
  </svg>`;
}
// "Gold II" with its emblem, small enough for a line of text
const rankChip = (r) => html`<span class="rank-chip tier-${r.tier || 'none'}">${emblem(r)}<span>${r.label}</span></span>`;
// what the next step needs, in words: "4 h 20 min to Gold III"
const rankNext = (r) => (r.next ? `${Study.hoursText(r.toNextMin)} to ${r.next.label}` : 'The top rank. Nothing higher to reach.');
// a progress bar towards the next step
const rankBar = (r, label) => html`<span class="rank-bar tier-${r.tier || 'none'}" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(r.progress * 100)}"><i style="width:${(r.progress * 100).toFixed(1)}%"></i></span>`;

// the rank card on the Study page: lifetime rank, the way to the next step, and this semester's season
function rankCard(rank) {
  const { lifetime: l, season: s } = rank;
  return html`<section class="card panel rank-card tier-${l.tier || 'none'}" aria-labelledby="rank-card">
    <div class="rank-head">
      ${emblem(l, 'lg')}
      <div>
        <p class="eyebrow">Your rank</p>
        <h2 id="rank-card">${l.label}</h2>
        <p class="meta">${Study.hoursText(l.minutes)} of timed study, all time</p>
      </div>
    </div>
    ${rankBar(l, `Progress to ${l.next?.label ?? 'the top'}`)}
    <p class="rank-next">${rankNext(l)}</p>
    <div class="rank-season">
      <p class="label">This season: ${s.name}</p>
      <p class="rank-season-row">${rankChip(s)} <span class="meta">${Study.hoursText(s.minutes)}</span></p>
      ${rankBar(s, `Season progress to ${s.next?.label ?? 'the top'}`)}
      <p class="meta">${s.next ? `${rankNext(s)}. ` : ''}The season starts again on ${fmtDate(Study.addDay(s.to, 1))}.</p>
    </div>
    <p class="meta rank-more"><a href="/study/rank">See every rank and what it unlocks</a></p>
  </section>`;
}

// /study/rank: the rank in full, this season, and the whole ladder with what each tier unlocks
const FX_TEXT = {
  bronze: 'The rank badge next to your name',
  silver: 'Your name in silver',
  gold: 'A gold gradient on your name',
  platinum: 'A slow shimmer across your name',
  diamond: 'A glint that sweeps across your name',
  kwaai: 'A moving glow on your name, for the few who get here',
};
function rankPage(ctx, { rank, streak, quests = null }) {
  const { lifetime: l, season: s, lastSeason: last } = rank;
  const hoursOf = (steps, tier) => steps.filter((x) => x[0] === tier).map((x) => `${x[2]} h`).join(', ');
  const reached = (tier) => l.tier && Ranks.TIERS.indexOf(tier) <= Ranks.TIERS.indexOf(l.tier);
  return layout({ ...ctx, title: 'Your rank', here: '/study', path: '/study/rank' }, html`
  <h1 class="page-title">Your rank</h1>
  <p class="lede small">Ranks come from the hours you time on Kwaai. Your all-time rank never drops. Your season rank starts again each semester, so everyone gets a fresh go.</p>
  <section class="card panel rank-card rank-hero tier-${l.tier || 'none'}" aria-labelledby="rank-now">
    <div class="rank-head">
      ${emblem(l, 'xl')}
      <div>
        <p class="eyebrow">All time</p>
        <h2 id="rank-now">${l.label}</h2>
        <p class="meta">${Study.hoursText(l.minutes)} of timed study</p>
      </div>
    </div>
    ${rankBar(l, `Progress to ${l.next?.label ?? 'the top'}`)}
    <p class="rank-next">${rankNext(l)}</p>
  </section>
  <section class="card panel rank-card tier-${s.tier || 'none'}" aria-labelledby="rank-season">
    <div class="rank-head">
      ${emblem(s, 'lg')}
      <div>
        <p class="eyebrow">This season: ${s.name}</p>
        <h2 id="rank-season">${s.label}</h2>
        <p class="meta">${Study.hoursText(s.minutes)} this season · ${s.daysLeft === 0 ? 'last day' : `${plural(s.daysLeft, 'day')} left`}</p>
      </div>
    </div>
    ${rankBar(s, `Season progress to ${s.next?.label ?? 'the top'}`)}
    <p class="rank-next">${rankNext(s)}</p>
    <p class="meta">${last ? html`Last season, ${last.name}, you finished ${rankChip(last)} with ${Study.hoursText(last.minutes)}.` : 'Your first season on Kwaai.'}${streak?.best ? ` Your best streak in the last year: ${plural(streak.best, 'day')}.` : ''}</p>
  </section>
  ${quests ? html`${questCard(quests)}
  <p class="meta rank-quests">Quests done so far: <strong>${quests.history.done}</strong> · Full weeks (all three): <strong>${quests.history.fullWeeks}</strong></p>` : ''}
  <section class="card panel" aria-labelledby="rank-ladder">
    <h2 id="rank-ladder">Every rank</h2>
    <p class="meta">Each tier has three steps, I to III, except Kwaai at the top. The hours are timed study: all time, or within one semester for the season.</p>
    <ol class="plain ladder">${[...Ranks.TIERS].reverse().map((tier) => html`<li class="ladder-row tier-${tier}${reached(tier) ? ' is-reached' : ''}${l.tier === tier ? ' is-current' : ''}">
      ${emblem({ tier, division: tier === 'kwaai' ? null : l.tier === tier ? l.division : 2 }, 'lg')}
      <div>
        <h3>${Ranks.TIER_NAMES[tier]}${l.tier === tier ? html` <span class="badge">You</span>` : ''}</h3>
        <p class="meta"><span>All time: ${hoursOf(Ranks.LIFETIME, tier)}</span><span>A season: ${hoursOf(Ranks.SEASON, tier)}</span></p>
        <p class="ladder-unlock">${reached(tier) ? 'Unlocked: ' : 'Unlocks: '}${FX_TEXT[tier]}</p>
      </div>
    </li>`)}</ol>
  </section>
  <p><a class="btn" href="/study/rank/card">Get your rank card</a> <span class="meta">Sized for a phone screenshot, like Wrapped.</span></p>
  <p class="fine">Only timer sessions count, with the same rules as the leaderboards: a session counts at most 5 minutes past its length and a day at most 14 hours. Ranks only change how your name looks. They never add hours.</p>
  <p class="meta"><a href="/study">Back to Study</a></p>`);
}

// A new rank, shown once on the next Study, Today or home page (see celebrateRank in src/app.js). public/app.js adds
// confetti in the tier's colour, unless the student prefers less motion.
function rankUpCard(up, origin) {
  const title = up.kind === 'intro' ? `Ranks are here. You're ${up.label}.` : up.kind === 'season' ? `Season rank: ${up.label}` : `New rank: ${up.label}`;
  const hours = Study.hoursText(up.minutes);
  const unlock = (up.kind === 'intro' || up.newTier) && up.tier !== 'bronze' ? FX_TEXT[up.tier] : null;
  const shareText = up.kind === 'season' ? `I'm ${up.label} this season on Kwaai: ${hours} of timed study.` : `I'm ${up.label} on Kwaai: ${hours} of timed study.`;
  return html`<section class="card panel rankup tier-${up.tier}" data-rankup role="status" aria-labelledby="rankup-title">
    ${emblem(up, 'xl')}
    <div>
      <h2 id="rankup-title">${title}</h2>
      <p>${up.kind === 'season' ? `${hours} of timed study this season.` : `${hours} of timed study, all time.`}${up.kind === 'intro' ? ' Every hour you time counts toward the next rank.' : ''}</p>
      ${unlock ? html`<p class="meta">Unlocked: ${unlock}.</p>` : ''}
      <p class="rankup-actions"><a class="btn btn-small" href="/study/rank">See your rank</a> <button class="btn btn-small btn-quiet" type="button" data-share hidden data-share-title="My rank on Kwaai" data-share-text="${shareText}" data-share-url="${origin}/study">Share</button></p>
    </div>
  </section>`;
}

// A name on a board, a group or a class: the rank emblem, then the name in the style the student picked (only once
// their rank unlocks it; see nameLooks in src/app.js). Screen readers hear the rank after the name.
function nameTag(r) {
  if (!r.badge && !r.fx) return r.name;
  const name = html`<span class="board-who${r.fx ? ` name-fx fx-${r.fx}` : ''}">${r.name}</span>`;
  if (!r.badge) return name;
  return html`${emblem(r.badge)}${name}<span class="sr-only">, ${r.badge.label}</span>`;
}

// the rank card: a phone-screenshot card like Wrapped, framed in the tier's colour. Only the signed-in student sees
// it; their display name shows only if they chose one for the leaderboards.
function rankShareCard(ctx, { rank, name, streak, quests }) {
  const { lifetime: l, season: s } = rank;
  const hours = Math.floor(l.minutes / 60);
  return layout({ ...ctx, title: 'Your rank card', here: '/study', path: '/study/rank/card' }, html`
  <div class="wrapped-page">
    <article class="wrapped-card rank-share tier-${l.tier || 'none'}" aria-labelledby="rank-share-title">
      <p class="wrapped-kicker">kwaai · ${ctx.uni.short}</p>
      <p class="rank-share-name">${name}</p>
      <div class="rank-share-emblem">${emblem(l, 'xl')}</div>
      <h1 id="rank-share-title">${l.label}</h1>
      <p class="wrapped-sub">${hours === 1 ? '1 hour' : `${hours} hours`} of timed study</p>
      <dl class="wrapped-stats">
        <div><dt>This season</dt><dd>${s.label}</dd></div>
        <div><dt>Best streak</dt><dd>${plural(streak?.best || 0, 'day')}</dd></div>
        <div><dt>Quests done</dt><dd>${quests.history.done}</dd></div>
      </dl>
      <p class="wrapped-foot">Only timed study counts · kwaai</p>
    </article>
    <div class="wrapped-actions">
      <button class="btn" type="button" data-share hidden data-share-title="My rank on Kwaai" data-share-text="${`I'm ${l.label} on Kwaai: ${hours} hours of timed study.`}" data-share-url="${ctx.site.origin}/study">Share</button>
      <p class="meta">Take a screenshot for your story. The card shows ${name === `A ${ctx.uni.short} student` ? 'no name' : 'your display name'}, never your email.</p>
      <p class="meta"><a href="/study/rank">Back to your rank</a></p>
    </div>
  </div>`);
}

// the test tools' rank gallery: every step's emblem and chip side by side, to check them by eye
function rankGallery(ctx) {
  const steps = [Ranks.rankOf(0), ...Ranks.LIFETIME.map((x) => Ranks.rankOf(x[2] * 60))];
  return layout({ ...ctx, title: 'Rank gallery', here: '/admin/tools' }, html`
  <h1 class="page-title">Rank gallery</h1>
  <p class="lede small">Every rank's emblem and chip, for checking how they look. <a href="/admin/tools#ranks">Back to the test tools</a></p>
  <ul class="plain rank-gallery">${steps.map((r) => html`<li class="card tier-${r.tier || 'none'}">${emblem(r, 'xl')}${rankChip(r)}<span class="meta">${r.minutes ? `${r.minutes / 60} h` : 'under 1 h'}</span></li>`)}</ul>`);
}

// the streak in a sentence: whether today counts yet, or how many minutes would keep it
function streakNote(s) {
  if (s.todayDone) return `Today counts.${s.best > s.current ? ` Your best is ${plural(s.best, 'day')}.` : ''}`;
  if (s.vacation) return "It's the vacation, so your streak is paused. Studying today still adds a day.";
  return `Study ${s.needed} more minutes today to ${s.current ? 'keep it going' : 'start one'}.`;
}

// The top of the home page for a student who's back: a greeting, today's progress towards the 30 minutes that keep
// a streak, the streak, one big way to start studying, the next class and the next test.
function yourDay(t, streak, rank = null) {
  const now = new Date(Date.now() + 2 * 3_600_000); // South African time
  const hour = now.getUTCHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const date = now.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const todayMin = streak ? (streak.todayDone ? Study.STREAK_MIN : Study.STREAK_MIN - streak.needed) : 0;
  const next = t && (t.weekend ? null : t.next);
  return html`<section class="card your-day" aria-labelledby="your-day">
    <p class="eyebrow">${date}</p>
    <h1 id="your-day">${greeting}.</h1>
    <div class="day-row">
      ${streak ? html`<div class="day-goal" style="--p:${(todayMin / Study.STREAK_MIN).toFixed(3)}" role="img" aria-label="${todayMin} of ${Study.STREAK_MIN} minutes studied today"><span>${todayMin}<small>/${Study.STREAK_MIN} min</small></span></div>` : ''}
      <div class="day-text">
        ${streak ? html`<p class="day-streak">${streakBadge(streak)} study streak ${rank ? rankChip(rank.lifetime) : ''}</p><p class="meta">${streakNote(streak)}</p>` : html`<p class="meta">Study 30 minutes a day to start a streak.</p>`}
        <a class="btn btn-big" href="/study">Start studying</a>
      </div>
    </div>
    ${t ? html`<ul class="plain day-list">
      <li>${next ? html`<strong>Next class:</strong> ${next.code || next.label} at ${next.start}` : t.weekend ? `It's the weekend: ${t.classes ? `${`${t.classes} ${t.classes === 1 ? 'class' : 'classes'}`} on Monday` : 'no classes on Monday'}.` : t.classes ? `${`${t.classes} ${t.classes === 1 ? 'class' : 'classes'}`} on your timetable today, all done.` : 'No classes today.'}</li>
      ${t.soon ? html`<li><strong>Coming up:</strong> ${t.soon.code} ${t.soon.title}, ${fmtDate(t.soon.date)}</li>` : ''}
    </ul>` : ''}
    <p class="meta"><a href="/today">Your day, deadlines and DP →</a></p>
  </section>`;
}

function home(ctx, { counts, topCourses, heaviest, ratingSeason = false, today: t = null, streak = null, rank = null, studyingNow = 0, recentTips = [] }) {
  const { uni } = ctx;
  const n = (v) => v.toLocaleString('en-ZA');
  // back again (a plan on this device or a streak): the page opens on your day, and the pitch makes way
  const back = !!(t || streak);
  return layout({ ...ctx, path: '/' }, html`
  ${rank?.up ? rankUpCard(rank.up, ctx.site.origin) : ''}
  ${back ? yourDay(t, streak, rank) : ''}
  <section class="hero${back ? ' hero-back' : ''}">
    <div class="hero-main">
      <p class="eyebrow"><b>${uni.name}</b> · ${plural(counts.courses, 'course')}</p>
      ${back ? html`<h2 class="hero-again">Look up a course</h2>` : html`<h1>Find out if a course is <em class="hl">kwaai</em> before you register.</h1>
      <p class="lede">Your student hub: ratings, workload scores and tips from students who already took a course, and a planner that checks your semester against the handbook.</p>`}
      <form class="search" action="/courses" role="search">
        <input type="search" name="q" placeholder="Code or name, e.g. CSC1015F" aria-label="Search courses" autocomplete="off" data-suggest="go">
        <button class="btn btn-ink">Search</button>
      </form>
      ${studyingNow ? html`<p class="live-note"><i class="live-dot" aria-hidden="true"></i>${studyingNow} ${uni.short} students are studying on Kwaai right now. <a href="/study">Join them →</a></p>` : ''}
    </div>
    <aside class="pulse" aria-labelledby="pulse-title">
      <h2 class="label" id="pulse-title">So far at ${uni.short}</h2>
      <dl>
        <div><dt>Courses listed</dt><dd>${n(counts.courses)}</dd></div>
        ${counts.reviews ? html`<div><dt>Full reviews</dt><dd>${n(counts.reviews)}</dd></div>` : ''}
        ${counts.votes ? html`<div><dt>Kwaai-or-nah votes</dt><dd>${n(counts.votes)}</dd></div>` : ''}
        ${counts.tips ? html`<div><dt>Tips shared</dt><dd>${n(counts.tips)}</dd></div>` : ''}
      </dl>
    </aside>
  </section>

  <h2 class="label">Student hub</h2>
  <section class="paths" aria-label="Choose courses and plan your semester">
    ${homePaths(ctx, ratingSeason).map(pathCard)}
  </section>
  <h2 class="label">And also</h2>
  <section class="paths paths-more" aria-label="For lecturers, and the study timer">
    ${homeMore(ctx).map(pathCard)}
  </section>

  <section class="lists">
    <div>
      <h2 class="label">Highest rated</h2>
      ${rankList(topCourses)}
      <a class="more" href="/rankings?cat=best">All rankings →</a>
    </div>
    <div>
      <h2 class="label">Heaviest workload</h2>
      ${rankList(heaviest, false)}
      <a class="more" href="/rankings?cat=workload">All rankings →</a>
    </div>
  </section>

  ${recentTips.length ? html`<section class="recent-tips">
    <h2 class="label">Fresh tips from students</h2>
    <ul class="tips">${recentTips.map((t) => html`<li class="card tip">
      <span class="tip-verdict ${t.lekker ? 'yes' : 'no'}">${t.lekker ? 'Kwaai' : 'Nah'}</span>
      <div><p class="tip-text">${t.tip}</p><a class="meta" href="/courses/${t.course}#tip-${t.id}">${t.course} ${t.title} →</a></div>
    </li>`)}</ul>
  </section>` : ''}

  <p class="browse-all"><a class="btn btn-quiet" href="/courses">Browse all ${n(counts.courses)} courses by department</a></p>

  <section class="how">
    <div><h3>Rate what matters</h3><p>Four scores make up a rating: teaching, how engaging the lectures are, exam fairness and how approachable the lecturer is. Difficulty and workload are scored separately, because a hard course isn't a bad course.</p></div>
    <div><h3>Real students, no names</h3><p>You sign in with your student email, so every review comes from a real student. Your name and email never appear next to anything you post.</p></div>
    <div><h3>About the course, not the person</h3><p>No personal attacks and no allegations. Anyone can report a review, and serious reports hide it straight away. <a href="/rules">Read the house rules</a>.</p></div>
  </section>`);
}

const courseRow = (c) => html`<li><a class="course-row" href="/courses/${c.code}">
    <span class="code">${c.code}</span><span class="course-row-title">${c.title}</span>
    <span class="meta">${c.credits ? `${c.credits} cr` : ''}</span><span>${sampleBadge(c.has_sample)} ${c.n ? chip(c.overall) : html`<span class="meta">No reviews yet</span>`}</span>
  </a></li>`;

// Courses are browsed one layer at a time: faculty, then department, then year folders that open to show courses.
function courses(ctx, { mode, list, q, years, dept, deptName, faculty, facultyName, total, popular = [] }) {
  const search = html`<form class="search search-inline course-filter" action="/courses" role="search">
    <input type="search" name="q" value="${q || ''}" placeholder="Search code or name" aria-label="Search courses" autocomplete="off" data-suggest="go">
    <button class="btn">Search</button>
  </form>`;
  const crumbs = html`<nav class="crumbs"><a href="/courses">Courses</a>${faculty && mode !== 'faculties' ? html` / <a href="/courses?faculty=${faculty}">${facultyName}</a>` : ''}${mode === 'dept' ? html` / ${deptName}` : ''}</nav>`;
  let body;
  if (mode === 'search') {
    body = html`<p class="meta">${list.length ? plural(list.length, 'course') : ''}</p>
      ${list.length ? html`<div class="course-grid">${list.map(courseCard)}</div>` : html`<p class="empty">No courses found. Try the course code from your handbook, like CSC1015F, or part of the name.</p>`}`;
  } else if (mode === 'faculties') {
    body = html`<p class="meta">Pick a faculty, then a department, then a year. Or search above.</p>
      <div class="layer-grid">${list.map((f) => html`<a class="card layer-card" href="/courses?faculty=${f.key}"><strong>${f.name}</strong><span class="meta">${plural(f.depts, 'department')} · ${plural(f.courses, 'course')}</span></a>`)}</div>
      ${popular.length ? html`<h2 class="label browse-popular">Most reviewed</h2><div class="course-grid">${popular.map(courseCard)}</div>` : ''}`;
  } else if (mode === 'faculty') {
    body = html`<h2 class="layer-title">${facultyName}</h2><div class="layer-grid">${list.map((d) => html`<a class="card layer-card" href="/courses?faculty=${faculty}&dept=${d.code}"><strong>${d.name}</strong><span class="meta">${d.code} · ${plural(d.courses, 'course')}</span></a>`)}</div>`;
  } else {
    body = html`<h2 class="layer-title">${deptName}</h2><p class="meta">${plural(total, 'course')}. Open a year to see its courses.</p>
      ${years.map((y, i) => html`<details class="year-folder" ${i === 0 ? 'open' : ''}><summary><span>${y.label}</span><span class="meta">${plural(y.list.length, 'course')}</span></summary>
        <ul class="plain course-rows">${y.list.map(courseRow)}</ul></details>`)}`;
  }
  return layout({ ...ctx, title: 'Courses' }, html`
  <h1 class="page-title">Courses</h1>
  ${search}
  ${mode === 'faculties' || mode === 'search' ? '' : crumbs}
  ${body}`);
}

const personLink = (l) => (l.id ? html`<a href="/lecturers/${l.id}">${l.name}</a>` : l.name);

// ---------- course details from students (src/facts.js) ----------
const FACT_KIND = { lecture: 'Lecture', tut: 'Tutorial', prac: 'Practical' };
const EVENT_TYPE = { test: 'Class test', assignment: 'Assignment due', prac: 'Prac or lab due', exam: 'Exam', other: 'Other' };
function factLabel(kind, d) {
  if (FACT_KIND[kind]) return `${FACT_KIND[kind]} ${d.day} ${d.start}–${d.end}`;
  if (kind === 'topic') return `Week ${d.week}: ${d.text}`;
  return `${d.title} on ${fmtDate(d.date)}${d.time ? ` at ${d.time}` : ''}`;
}
const agreeText = (f) => (f.confirmed ? `${f.n} students confirmed` : `${f.n} student${f.n === 1 ? '' : 's'} so far, needs one more to confirm`);

// The buttons next to a fact: confirm it (send the same fact) or take yours back, and report it.
function factActions(ctx, c, kind, data, f) {
  if (!ctx.user) return '';
  const hidden = html`<input type="hidden" name="kind" value="${kind}">${Object.entries(data).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}`;
  return html`<span class="fact-actions">
    ${f.mine
      ? html`<form method="post" action="/courses/${c.code}/facts/withdraw" class="inline"><input type="hidden" name="key" value="${f.key}"><button class="link-btn">Remove mine</button></form>`
      : html`<form method="post" action="/courses/${c.code}/facts" class="inline">${hidden}<button class="btn btn-small btn-quiet">That's right</button></form>`}
    <form method="post" action="/courses/${c.code}/facts/report" class="inline"><input type="hidden" name="key" value="${f.key}"><button class="link-btn" aria-label="Report this as wrong or abusive">Report</button></form>
  </span>`;
}

const dayOptions = () => html`${WEEK_DAYS.map((d) => html`<option>${d}</option>`)}`;
function courseWeek(ctx, c, facts, topics, official = []) {
  const slots = ['lecture', 'tut', 'prac'].flatMap((k) => facts[k].map((f) => ({ kind: k, f })));
  const today = new Date().toISOString().slice(0, 10);
  const events = facts.event.filter((e) => e.date >= today);
  const signIn = html`<p class="meta"><a href="${loginHref(`/courses/${c.code}`)}">Sign in with your UCT email</a> to add or confirm details.</p>`;
  return html`<section class="course-week" id="course-week" aria-labelledby="course-week-head">
    <h2 class="section-title" id="course-week-head">This course's week</h2>
    <p class="meta">What the handbook leaves out, filled in by students taking ${c.code}. A detail counts as confirmed once two students agree, and only then does it go on other students' timetables.</p>

    <h3>When it happens</h3>
    ${slots.length ? html`<ul class="plain fact-list">${slots.map(({ kind, f }) => html`<li>
      <span>${factLabel(kind, f)} <span class="meta">${agreeText(f)}</span></span>${factActions(ctx, c, kind, { day: f.day, start: f.start, end: f.end }, f)}</li>`)}</ul>`
      : html`<p class="meta">${c.lectures ? `The handbook says: “${c.lectures}”.` : "The handbook doesn't give times."} No times from students yet.</p>`}
    ${ctx.user ? html`<details class="fact-add"><summary>Add a time</summary>
      <form method="post" action="/courses/${c.code}/facts" class="place-form">
        <label>What <select name="kind"><option value="lecture">Lecture</option><option value="tut">Tutorial</option><option value="prac">Practical</option></select></label>
        <label>Day <select name="day">${dayOptions()}</select></label>
        <label>From <select name="start">${timeOptions('14:00')}</select></label>
        <label>To <select name="end">${timeOptions('15:00')}</select></label>
        <button class="btn btn-small">Add</button>
      </form></details>` : ''}

    <h3>Week by week</h3>
    ${topics.length ? html`<ol class="plain topic-list">${topics.map((t) => html`<li>
      <span><strong>Week ${t.week}</strong> ${t.text} <span class="meta">${t.source === 'handbook' ? 'rough guide from the handbook' : agreeText(t)}</span></span>
      ${t.source === 'students' ? factActions(ctx, c, 'topic', { week: t.week, text: t.text }, t) : ''}</li>`)}</ol>`
      : html`<p class="meta">No weekly topics yet.</p>`}
    ${ctx.user ? html`<details class="fact-add"><summary>Add or correct a week's topic</summary>
      <form method="post" action="/courses/${c.code}/facts" class="place-form">
        <input type="hidden" name="kind" value="topic">
        <label>Week <select name="week">${Array.from({ length: 14 }, (_, i) => html`<option>${i + 1}</option>`)}</select></label>
        <label>What it covers <input type="text" name="text" maxlength="80" required placeholder="e.g. Limits and continuity"></label>
        <button class="btn btn-small">Save</button>
      </form></details>` : ''}

    <h3>Coming up</h3>
    ${official.length ? html`<ul class="plain fact-list official-dates">${official.map((d) => html`<li><span><strong>${d.title}</strong> · ${fmtDate(d.date)}${d.time ? ` ${d.time}` : ''} <span class="badge badge-official">From the ${d.official}</span></span></li>`)}</ul>` : ''}
    ${events.length ? html`<ul class="plain fact-list">${events.map((e) => html`<li>
      <span><strong>${factLabel('event', e)}</strong> <span class="meta">${agreeText(e)}</span></span>${factActions(ctx, c, 'event', { type: e.type, title: e.title, date: e.date, time: e.time }, e)}</li>`)}</ul>`
      : html`<p class="meta">No tests or deadlines added yet.</p>`}
    ${ctx.user ? html`<details class="fact-add"><summary>Add a test, deadline or exam</summary>
      <form method="post" action="/courses/${c.code}/facts" class="place-form">
        <input type="hidden" name="kind" value="event">
        <label>What <select name="type">${Object.entries(EVENT_TYPE).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label>
        <label>Name <input type="text" name="title" maxlength="60" placeholder="e.g. Test 1"></label>
        <label>Date <input type="date" name="date" required></label>
        <label>Time (optional) <input type="time" name="time"></label>
        <button class="btn btn-small">Add</button>
      </form></details>` : signIn}
  </section>`;
}

// Below commentsFrom, a course shows its scores but not what was written: in a small class a comment can give away who
// wrote it. This says how many more are needed.
const closedNote = (count, commentsFrom, what) => html`<p class="empty">${plural(count, what)} so far. ${what === 'tip' ? 'Tips' : 'Written comments'} show once there are ${commentsFrom}, so nobody in a small class can tell who wrote what: ${plural(commentsFrom - count, `more ${what}`)} to go.</p>`;

function course(ctx, { c, stats, offerings, reviews, topTags, myHeld, votes, tips, closedTips = 0, commentsFrom = 5, myVerdict, years, locked, conveners = [], staff = [], facts = { lecture: [], tut: [], prac: [], topic: [], event: [] }, weekTopics = [], studyingNow = 0, realHours = null, creditHours = null, officialDates = [] }) {
  const cards = hideAfterFree(reviews, locked);
  const hidden = cards.filter((x) => x.hideBody).length + (locked ? Math.max(0, tips.length - FREE_COMMENTS) : 0);
  return layout({ ...ctx, title: `${c.code} ${c.title}`, description: courseSummary(c, stats, votes), path: `/courses/${c.code}` }, html`
  <nav class="crumbs"><a href="/courses">Courses</a> / <a href="/courses?dept=${c.dept}">${c.dept_name}</a> / ${c.code}</nav>
  <section class="course-hero">
    <div>
      <span class="code code-big">${c.code}</span>
      <h1>${c.title}</h1>
      <p class="meta">${c.dept_name}${c.credits ? ` · ${c.credits} NQF credits` : ''}${c.nqf ? ` · NQF level ${c.nqf}` : ''}</p>
      ${studyingNow ? html`<p class="live-note"><i class="live-dot" aria-hidden="true"></i>${studyingNow} students are studying ${c.code} on Kwaai right now</p>` : ''}
      ${conveners.length ? html`<p class="meta">${conveners.length > 1 ? 'Conveners' : 'Convener'}: ${conveners.map((l, i) => html`${i ? ', ' : ''}${personLink(l)}`)} <span class="src">(source: ${c.source})</span></p>` : ''}
      ${staff.length ? html`<details class="dept-staff">
        <summary>Teaching staff in ${c.dept_name} (${staff.length})</summary>
        <p class="meta">From the 2026 handbook's staff list. The handbook names only the convener for each course, so these are people in the department, not necessarily lecturers on ${c.code}.</p>
        <ul class="plain">${staff.map((l) => html`<li>${personLink(l)} <span class="meta">${l.role}</span></li>`)}</ul>
      </details>` : ''}
    </div>
    <div class="hero-actions">
      <a class="btn btn-quiet" href="/plan?add=${c.code}">Add to my plan</a>
      <a class="btn btn-quiet" href="/study?course=${c.code}">Study this course</a>
      <a class="btn btn-quiet" href="${whatsappLink(c, votes, ctx.site.origin)}" target="_blank" rel="noopener">Share on WhatsApp</a>
      <a class="btn btn-quiet" href="/courses/${c.code}/review">Write a full review</a>
    </div>
  </section>

  ${verdictBox(ctx, { c, votes, myVerdict, years })}
  ${!stats.n && !votes.n ? html`<section class="card first-rate">
    <h2>Be the first to rate ${c.code}</h2>
    <p>Next year's class is choosing courses with no one to ask. Took it? Tap kwaai or nah above. Didn't? Ask someone who did.</p>
    <a class="btn btn-quiet" href="${whatsappLink(c, votes, ctx.site.origin)}" target="_blank" rel="noopener">Ask a classmate on WhatsApp</a>
  </section>` : ''}

  ${myHeld ? html`<div class="flash flash-info">Your review for this course is waiting for a moderator. We check comments that might break the rules before they go live.</div>` : ''}

  <section class="course-layout">
    <aside class="card score-panel">
      ${stats.n
        ? html`<div class="overall">${chip(stats.overall, true)}<div class="meta">${plural(stats.n, 'review')} ${sampleBadge(stats.has_sample)}</div></div>
          ${bars(stats)}
          ${topTags.length ? html`<div class="tags">${topTags.map(([t, n]) => html`<span class="tag">${t} <b>${n}</b></span>`)}</div>` : ''}`
        : html`<div class="empty-score"><p class="big-emoji">🫥</p><p>No full reviews yet.</p><a class="btn" href="/courses/${c.code}/review">Write the first one</a></div>`}
      ${offerings.length ? html`<h3>Who taught it</h3>
        <table class="offerings"><thead><tr><th>Lecturer</th><th>Year</th><th>Rating</th></tr></thead><tbody>
        ${offerings.map((o) => html`<tr><td>${o.lecturer_id ? html`<a href="/lecturers/${o.lecturer_id}">${o.lecturer_name}</a>` : html`<span class="muted">Not listed</span>`}</td><td>${o.year}</td><td>${chip(o.overall)} <span class="meta">(${o.n})</span></td></tr>`)}
        </tbody></table>` : ''}
      ${studyHours(c, realHours, creditHours)}
      ${handbookFacts(c)}
    </aside>
    <div class="reviews">
      ${gateNotice(ctx, hidden)}
      ${tips.length ? html`<h2 class="section-title" id="tips">Tips from students who took it</h2>${tipList(tips, locked)}`
        : closedTips ? html`<h2 class="section-title" id="tips">Tips from students who took it</h2>${closedNote(closedTips, commentsFrom, 'tip')}` : ''}
      ${courseWeek(ctx, c, facts, weekTopics, officialDates)}
      <h2 class="section-title">Reviews</h2>
      ${reviews.length ? cards.map(({ r, hideBody }) => reviewCard(r, { ...ctx, hideBody }))
        : stats.n ? closedNote(stats.reviewers, commentsFrom, 'reviewer')
          : html`<p class="empty">Nothing here yet. Took ${c.code}? Tell the next class what it's really like.</p>`}
    </div>
  </section>`);
}

// Real study time from students who time this course on Kwaai, next to the hours its credits suggest
function studyHours(c, real, credit) {
  if (!real && !credit) return '';
  return html`<h3>Time it takes</h3>
    ${real ? html`<p class="study-hours"><strong>About ${real.hours} h a week</strong> of timed study, from ${real.students} students who track ${c.code} on Kwaai (the middle figure, over the last 16 weeks).</p>`
      : html`<p class="meta">No timed study figure yet. It shows once ${Study.HOURS_MIN_STUDENTS} students have timed ${c.code} for two weeks. <a href="/study?course=${c.code}">Time yours</a>.</p>`}
    ${credit ? html`<p class="meta">Its ${c.credits} credits suggest about ${credit} h a week in total, lectures, tuts and pracs included. The timer only sees study that students time, so read the first figure as the least it takes.</p>` : ''}`;
}

function handbookFacts(c) {
  const status = html`${c.not_offered ? html`<p class="plan-note">The handbook says ${c.code} is not offered in ${c.not_offered}.</p>` : ''}
    ${c.table_only ? html`<p class="meta">The 2026 handbooks list ${c.code} in degree tables but don't describe it. Check with the department.</p>` : ''}`;
  if (!c.outline && !c.entry && !c.dp && !c.assessment && !c.lectures) return c.not_offered || c.table_only ? html`<h3>From the 2026 handbook</h3>${status}` : '';
  return html`<h3>From the 2026 handbook</h3>
    ${status}
    <dl class="handbook">
      ${c.outline ? html`<dt>What it covers</dt><dd>${c.outline}</dd>` : ''}
      ${c.entry ? html`<dt>Entry requirements</dt><dd>${c.entry}</dd>` : ''}
      ${c.lectures ? html`<dt>Lecture times</dt><dd>${c.lectures}</dd>` : ''}
      ${c.dp ? html`<dt>DP (to be allowed to write the exam)</dt><dd>${c.dp}</dd>` : ''}
      ${c.assessment ? html`<dt>Assessment</dt><dd>${c.exam_weight != null ? html`<strong>About ${c.exam_weight}% final exam.</strong> ` : ''}${c.assessment}</dd>` : ''}
    </dl>`;
}

function reviewForm(ctx,{ c, conveners, others, years, values = {}, error }) {
  const v = (k, d) => values[k] ?? d;
  const pickedTags = [values.tags ?? []].flat();
  return layout({ ...ctx, title: `Rate ${c.code}` }, html`
  <nav class="crumbs"><a href="/courses/${c.code}">${c.code}</a> / Rate</nav>
  <h1 class="page-title">Rate ${c.code}: ${c.title}</h1>
  <p class="lede small">You're rating the course <em>as taught by</em> one lecturer in one year. Took it more than once? Leave one review per lecturer per year.</p>
  ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
  <form method="post" class="card form review-form" action="/courses/${c.code}/review">
    <div class="form-row two">
      <label>Lecturer
        <select name="lecturer_id" required>
          <option value="">Choose…</option>
          ${conveners.length ? html`<optgroup label="Course convener (handbook)">${conveners.map((l) => html`<option value="${l.id}" ${String(v('lecturer_id')) === String(l.id) ? 'selected' : ''}>${l.name}</option>`)}</optgroup>` : ''}
          ${others.length ? html`<optgroup label="Others in ${c.dept_name}">${others.map((l) => html`<option value="${l.id}" ${String(v('lecturer_id')) === String(l.id) ? 'selected' : ''}>${l.name}${l.is_sample ? ' (sample)' : ''}</option>`)}</optgroup>` : ''}
          <option value="none" ${v('lecturer_id') === 'none' ? 'selected' : ''}>Not listed / not sure</option>
        </select>
        <span class="hint">Lecturers often change between blocks. Pick the one you mostly had. Not in the list? <a href="/courses/${c.code}/suggest-lecturer">Suggest a lecturer</a>.</span>
      </label>
      <label>Year you took it
        <select name="year" required>${years.map((y) => html`<option ${String(v('year', years[0])) === String(y) ? 'selected' : ''}>${y}</option>`)}</select>
      </label>
    </div>

    <fieldset>
      <legend>The star rating <span class="hint">These four make up the overall score</span></legend>
      ${QUALITY.map((c2) => slider(c2.key, c2.label, c2.hint, 'Poor', 'Excellent', v(c2.key)))}
    </fieldset>
    <fieldset>
      <legend>What to expect <span class="hint">Not counted in the stars</span></legend>
      ${SCALES.map((s) => slider(s.key, s.label, '', s.low, s.high, v(s.key)))}
    </fieldset>

    <fieldset>
      <legend>Tags <span class="hint">Pick up to ${MAX_TAGS}</span></legend>
      <div class="tag-picker" data-max="${MAX_TAGS}">
        ${TAGS.map((t) => html`<label class="tag-option"><input type="checkbox" name="tags" value="${t}" ${pickedTags.includes(t) ? 'checked' : ''}><span>${t}</span></label>`)}
      </div>
    </fieldset>

    <label>Short comment <span class="hint">Optional · max ${MAX_BODY} characters</span>
      <textarea name="body" maxlength="${MAX_BODY}" rows="3" data-counter placeholder="What should next year's class know? e.g. 'Do every past paper. Tuts are where it clicks.'">${v('body', '')}</textarea>
      <span class="counter" aria-live="polite"></span>
    </label>
    <div class="rules-box">
      <strong>Before you post:</strong> keep it about the teaching, the course and the exams. No insults, nothing about looks or personal life, no allegations (report those to UCT's proper channels instead), and no names of students. Comments that might break these rules wait for a moderator. <a href="/rules" target="_blank">Full rules</a>
    </div>
    <label class="check"><input type="checkbox" name="agree" value="1" required> My review is my honest opinion, follows the <a href="/rules" target="_blank">house rules</a> and <a href="/terms" target="_blank">terms</a>, and is about my own experience of this course.</label>
    <button class="btn btn-big">Post review</button>
  </form>`);
}

// Nothing is picked until the reviewer taps a number (N6), so doing nothing can't post a middle rating.
function slider(key, label, hint, low, high, value) {
  return html`<div class="slider" role="radiogroup" aria-labelledby="f-${key}">
    <div class="slider-top"><span id="f-${key}" class="slider-label">${label}</span></div>
    ${hint ? html`<span class="hint">${hint}</span>` : ''}
    <div class="scale-pick">${[1, 2, 3, 4, 5].map((n) => html`<label class="scale-opt"><input type="radio" name="${key}" value="${n}" ${String(value) === String(n) ? 'checked' : ''} required><span>${n}</span></label>`)}</div>
    <div class="slider-ends"><span>${low}</span><span>${high}</span></div>
  </div>`;
}

function lecturer(ctx, { l, stats, courses: taught, reviews, locked, commentsFrom = 5 }) {
  const cards = hideAfterFree(reviews, locked);
  return layout({ ...ctx, title: l.name }, html`
  <nav class="crumbs"><a href="/courses?dept=${l.dept}">${l.dept_name}</a> / ${l.name}</nav>
  <section class="course-hero">
    <div>
      <span class="code code-big">${l.dept}</span>
      <h1>${l.name} ${sampleBadge(l.is_sample)}</h1>
      <p class="meta">${l.role ? `${l.role}, ` : ''}${l.dept_name}</p>
      ${l.is_sample ? html`<p class="meta">This is a made-up lecturer used to demo the site. Not a real person.</p>` : ''}
      <p class="meta lecturer-note">Is this you? Staff signed in with a @uct.ac.za email can <a href="/takedown">ask for a review to be removed</a>. A request from a signed-in staff account hides the review at once.</p>
    </div>
  </section>
  <section class="course-layout">
    <aside class="card score-panel">
      ${stats.n
        ? html`<div class="overall">${chip(stats.overall, true)}<div class="meta">${plural(stats.n, 'review')}</div></div>${bars(stats)}`
        : html`<div class="empty-score"><p class="big-emoji">🫥</p><p>No reviews yet.</p></div>`}
      ${taught.length ? html`<h3>Courses</h3><ul class="plain">${taught.map((c) => html`<li><a href="/courses/${c.code}"><span class="code">${c.code}</span> ${c.title}</a> ${c.n ? html`<span class="meta">${chip(c.overall)} (${c.n})</span>` : ''}</li>`)}</ul>` : ''}
    </aside>
    <div class="reviews">
      ${gateNotice(ctx, cards.filter((x) => x.hideBody).length)}
      <h2 class="section-title">Reviews</h2>
      ${reviews.length ? cards.map(({ r, hideBody }) => reviewCard(r, { ...ctx, lecturerLink: false, courseLink: true, hideBody })) : stats.n ? '' : html`<p class="empty">No reviews yet.</p>`}
      ${stats.n > reviews.length ? html`<p class="meta">${plural(stats.n - reviews.length, 'review')} from courses with fewer than ${commentsFrom} reviewers ${stats.n - reviews.length === 1 ? 'counts' : 'count'} in the scores above, but ${stats.n - reviews.length === 1 ? 'isn\'t' : 'aren\'t'} shown, so nobody in a small class can tell who wrote what.</p>` : ''}
    </div>
  </section>`);
}

function rankings(ctx, { rows, depts, dept, rank }) {
  const link = (o) => {
    const p = new URLSearchParams({ cat: rank.key, ...(dept ? { dept } : {}), ...o });
    return `/rankings?${p}`;
  };
  return layout({ ...ctx, title: 'Course rankings' }, html`
  <h1 class="page-title">Course rankings</h1>
  <p class="lede small">Only courses reviewed by at least ${MIN_FOR_RANKING} students are ranked, so a single review cannot decide a ranking. Lecturers are never ranked.</p>
  <div class="chips">${RANKINGS.map((r) => html`<a class="chip ${r.key === rank.key ? 'on' : ''}" href="${link({ cat: r.key })}">${r.label}</a>`)}</div>
  <form class="dept-filter" action="/rankings">
    <input type="hidden" name="cat" value="${rank.key}">
    <label>Department
      <select name="dept" data-autosubmit>
        <option value="">All departments</option>
        ${depts.map((d) => html`<option value="${d.code}" ${dept === d.code ? 'selected' : ''}>${d.name}</option>`)}
      </select>
    </label>
    <noscript><button class="btn btn-small">Go</button></noscript>
  </form>
  <div class="card panel">
    <h2>${rank.label}${dept ? ` · ${depts.find((d) => d.code === dept)?.name || dept}` : ''}</h2>
    ${rankList(rows, !['difficulty', 'workload'].includes(rank.column))}
  </div>`);
}

const PERIOD_TIMES = { 0: '13:00', 1: '08:00', 2: '09:00', 3: '10:00', 4: '11:00', 5: '12:00', 6: '14:00', 7: '15:00', 8: '16:00', 9: '17:00' };
const periodName = (p) => (p === 0 ? 'meridian' : `${ordinal(p)} period`);
const periodList = (ps, joiner = 'or') => ps.map((p) => `${periodName(p)} (${PERIOD_TIMES[p]})`).join(` ${joiner} `);

// The whole semester in one line, for WhatsApp and link previews.
function planSummary(plan) {
  const parts = plan.terms.filter((t) => t.courses.length).map((t) => `${t.label}: ${t.courses.map((c) => c.code).join(', ')}${t.load.load != null ? ` (${t.load.label.toLowerCase()}, ${fmt(t.load.load)}/5)` : ''}`);
  return parts.join('. ');
}

function planWarnings(plan) {
  const items = [];
  for (const t of plan.terms) {
    for (const x of t.timetable.clashes) items.push(html`<li><strong>${t.label} clash:</strong> ${x.a} and ${x.b} both lecture in the ${periodList(x.periods, 'and')}, and neither has another lecture group.</li>`);
    if (t.timetable.squeezed?.length) items.push(html`<li><strong>${t.label}:</strong> ${t.timetable.squeezed.join(', ')} can't all fit. Whichever lecture groups you pick, two of them overlap.</li>`);
  }
  for (const [code, e] of Object.entries(plan.entry)) for (const r of e.tooLate) items.push(html`<li><strong>Order:</strong> ${code} lists ${r} in its entry requirements, but ${r} isn't finished before ${code} starts in your plan.</li>`);
  for (const [a, b] of plan.twice) items.push(html`<li><strong>Same course twice:</strong> ${a} and ${b} are the same course in different semesters. You only need one.</li>`);
  for (const c of plan.notOffered) items.push(html`<li><strong>Not running:</strong> the handbook says ${c.code} is not offered in ${c.not_offered}.</li>`);
  for (const code of plan.alreadyPassed) items.push(html`<li><strong>Already passed:</strong> you said you've passed ${code} (or the same course in another semester).</li>`);
  for (const [code, e] of Object.entries(plan.entry)) if (e.noneMet) items.push(html`<li><strong>Entry:</strong> ${code}'s entry requirements mention ${e.refs.slice(0, 5).join(', ')}${e.refs.length > 5 ? '…' : ''}. None of them is in your passed courses or earlier in your plan.</li>`);
  return items;
}

function planCourse(c, entry, picks, link) {
  const pct = kwaaiPct({ n: c.votes || 0, lekker: c.lekker || 0 });
  const pick = picks.find((p) => p.code === c.code);
  const facts = [
    c.periodList.length ? `Lectures ${c.period_choice ? periodList(c.periodList) : periodList(c.periodList, 'and')}` : 'Lecture time not in the handbook',
    c.exam_weight != null ? `about ${c.exam_weight}% final exam` : null,
    c.credits ? `${c.credits} credits` : null,
  ].filter(Boolean);
  return html`<li class="plan-course">
    <div class="plan-course-head">
      <a href="/courses/${c.code}" class="plan-course-name"><span class="code">${c.code}</span> ${c.title}</a>
      <a class="plan-remove" href="${link({ remove: c.code })}" aria-label="Remove ${c.code} from the plan">Remove</a>
    </div>
    <p class="plan-facts">${facts.join(' · ')}</p>
    <p class="plan-facts">
      ${c.n ? html`Students rate the workload <strong>${fmt(c.workload)}/5</strong> and exams <strong>${fmt(c.difficulty)}/5</strong> ${sampleBadge(c.has_sample)}` : html`<span class="muted">No full reviews yet</span>`}
      ${pct != null ? html` · <strong>${pct}%</strong> say kwaai` : ''}
      ${c.tips ? html` · <a href="/courses/${c.code}#tips">${plural(c.tips, 'tip')} from students</a>` : ''}
    </p>
    ${pick ? html`<p class="plan-note ok">Pick the ${periodList(pick.periods)} lecture group so it doesn't clash with the rest of your semester.</p>` : ''}
    ${entry.inPlan.length ? html`<p class="plan-note ok">Entry requirement in your plan: ${entry.inPlan.join(', ')}.</p>` : ''}
    ${entry.met.length ? html`<p class="plan-note ok">Entry requirement passed: ${entry.met.join(', ')}.</p>` : ''}
    ${c.entry || c.dp || c.assessment ? html`<details class="plan-details">
      <summary>Entry requirements, DP and assessment</summary>
      <dl>
        ${c.entry ? html`<dt>Entry requirements</dt><dd>${c.entry}</dd>` : ''}
        ${c.corequisites ? html`<dt>Take at the same time</dt><dd>${c.corequisites}</dd>` : ''}
        ${c.dp ? html`<dt>DP (to be allowed to write the exam)</dt><dd>${c.dp}</dd>` : ''}
        ${c.assessment ? html`<dt>Assessment</dt><dd>${c.assessment}</dd>` : ''}
        ${c.lectures ? html`<dt>Lecture times</dt><dd>${c.lectures}</dd>` : ''}
      </dl>
    </details>` : ''}
  </li>`;
}

function planTerm(t, plan, link) {
  const tt = t.timetable;
  const clashCount = tt.clashes.length + (tt.squeezed?.length ? 1 : 0);
  return html`<section class="card plan-term" aria-labelledby="term-${t.key}">
    <header class="plan-term-head">
      <div>
        <h2 id="term-${t.key}">${t.label}</h2>
        <p class="meta">${t.when} · ${plural(t.courses.length, 'course')} · ${t.credits} credits</p>
      </div>
      ${t.load.load != null ? html`<p class="plan-label">${t.load.label}</p>` : ''}
    </header>
    <dl class="plan-stats">
      <div><dt>Workload and exam difficulty</dt><dd>${t.load.load != null ? html`${fmt(t.load.load)}<small>/5</small>` : html`<span class="muted">No reviews yet</span>`}</dd>
        <p class="meta">${t.load.load != null ? `${t.load.advice} From student reviews of ${t.load.rated} of these courses.` : 'Shows once students review these courses.'}</p></div>
      <div><dt>Marks from final exams</dt><dd>${t.examShare != null ? html`${t.examShare}<small>%</small>` : html`<span class="muted">Unknown</span>`}</dd>
        <p class="meta">${t.examShare != null ? `Weighted by credits, from the handbook's assessment rules for ${t.examKnown} of these courses.` : "The handbook doesn't give exam weights for these courses."}</p></div>
      <div><dt>Lecture clashes</dt><dd>${tt.timed < 2 ? html`<span class="muted">Can't check</span>` : clashCount ? html`<span class="bad">${clashCount}</span>` : 'None'}</dd>
        <p class="meta">${tt.timed < 2 ? 'Needs lecture periods for at least two courses.' : `Checked ${tt.timed} courses with lecture periods in the handbook.`}${tt.untimed.length ? ` No period listed for ${tt.untimed.join(', ')}: check the timetable.` : ''}</p></div>
    </dl>
    <ul class="plan-courses">${t.courses.map((c) => planCourse(c, plan.entry[c.code], tt.picks, link))}</ul>
  </section>`;
}

const YEARS = ['1st', '2nd', '3rd', '4th', '5th'];
const termName = (code) => ({ F: 'Semester 1', S: 'Semester 2', W: 'whole year', H: 'whole year' })[code.slice(-1)] || 'other term';

// "About you": faculty, majors, year and passed courses. Everything is optional; the answers live in the plan's link.
function profileCard(profile, { programmeOptions, facultyOptions, needs, state, known }) {
  const set = profile.faculty || profile.majors.length || profile.year || profile.done.length;
  const majorName = (key) => programmeOptions.flatMap((f) => f.items).find((i) => i.key === key)?.name;
  // courses from the chosen majors' earlier years, to tick off instead of typing
  const earlier = profile.year ? [...new Set(needs.flatMap((n) => n.years.filter((y) => y.year < profile.year).flatMap((y) => y.groups.flatMap((g) => g.options.flatMap((o) => o.codes)))))].filter((c) => !c.includes('x') && known.has(c)) : [];
  const typed = profile.done.filter((c) => !earlier.includes(c));
  const select = (name, value, label, optional) => html`<label>${label}
    <select name="${name}">
      <option value="">${optional ? 'None' : 'Pick one'}</option>
      ${programmeOptions.map((f) => html`<optgroup label="${f.name}">${f.items.map((i) => html`<option value="${i.key}" ${value === i.key ? 'selected' : ''}>${i.name}</option>`)}</optgroup>`)}
    </select></label>`;
  return html`<details class="card panel plan-about" ${set ? '' : 'open'}>
    <summary>
      <strong>About you</strong>
      <span class="meta">${set
        ? [profile.year ? `${YEARS[profile.year - 1]} year` : null, profile.faculty && facultyOptions.find((f) => f.key === profile.faculty)?.name, ...profile.majors.map(majorName), profile.done.length ? `${plural(profile.done.length, 'course')} passed` : null].filter(Boolean).join(' · ')
        : 'Tell us your faculty, major and year to see credit checks and what your major still needs.'}</span>
    </summary>
    <form action="/plan" class="form plan-about-form">
      <input type="hidden" name="about" value="1">
      <input type="hidden" name="c" value="${state.c || ''}">
      <div class="form-row two">
        <label>Faculty
          <select name="f">
            <option value="">Pick one</option>
            ${facultyOptions.map((f) => html`<option value="${f.key}" ${profile.faculty === f.key ? 'selected' : ''}>${f.name}</option>`)}
          </select></label>
        <label>Year you're planning
          <select name="y">
            <option value="">Pick one</option>
            ${YEARS.map((y, i) => html`<option value="${i + 1}" ${profile.year === i + 1 ? 'selected' : ''}>${y} year</option>`)}
          </select></label>
      </div>
      <div class="form-row two">
        ${select('m1', profile.majors[0], 'Major or programme')}
        ${select('m2', profile.majors[1], 'Second major (optional)', true)}
      </div>
      ${earlier.length ? html`<fieldset class="plan-passed">
        <legend>Which of these have you passed?</legend>
        ${earlier.map((c) => html`<label class="check"><input type="checkbox" name="done" value="${c}" ${profile.done.includes(c) ? 'checked' : ''}> <span class="code">${c}</span> ${known.get(c).title}</label>`)}
      </fieldset>` : ''}
      <label>${earlier.length ? 'Other courses you\'ve passed' : 'Courses you\'ve passed'}
        <input type="text" name="more" value="${typed.join(', ')}" placeholder="e.g. CSC1015F, MAM1031F" autocomplete="off">
        <span class="meta">Course codes, separated by commas. They count towards entry requirements and credits.</span>
      </label>
      <div class="form-actions">
        <button class="btn btn-ink">Save</button>
        ${set ? html`<a class="btn btn-quiet" href="/plan?${new URLSearchParams({ c: state.c || '', about: 'clear' })}">Clear my answers</a>` : ''}
      </div>
      <p class="fine">Saved on this device and in the plan's link. Nothing is linked to your account.</p>
    </form>
  </details>`;
}

// One course the student could add for their major: semester, credits, entry status and an Add link.
function neededCourse(c, { known, passed, codes, link }) {
  const row = known.get(c);
  if (!row) return html`<li><span class="code">${c}</span> <span class="muted">not in the 2026 handbooks</span></li>`;
  const e = entryStatus(row.entry, passed);
  const inPlan = codes.includes(c);
  return html`<li class="need-course">
    <a href="/courses/${c}"><span class="code">${c}</span> ${row.title}</a>
    <span class="meta">${termName(c)}${row.credits ? ` · ${row.credits} credits` : ''}${row.not_offered ? ` · not offered in ${row.not_offered}` : ''}</span>
    ${e.met.length ? html`<span class="meta ok-text">Entry: you've passed ${e.met.join(', ')}</span>` : e.refs.length ? html`<span class="meta">Entry mentions ${e.refs.slice(0, 4).join(', ')}${e.refs.length > 4 ? '…' : ''}</span>` : ''}
    ${inPlan ? html`<span class="badge">In your plan</span>` : html`<a class="btn btn-small" href="${link({ add: c })}" aria-label="Add ${c} to the plan">Add</a>`}
  </li>`;
}

const PICK = ['', 'one', 'two', 'three', 'four', 'five'];
function majorCard(n, ctx) {
  const { profile, expanded } = ctx;
  const upTo = profile.year || 1;
  const optionText = (o) => o.codes.map((c) => (c.includes('x') ? `any ${c.slice(0, 7)} course` : c)).join(' and ');
  return html`<section class="card plan-major" aria-labelledby="major-${n.key}">
    <h3 id="major-${n.key}">${n.name}</h3>
    ${!n.open.length
      ? html`<p class="plan-note ok">Everything ${n.name} lists up to ${YEARS[Math.min(upTo, 4) - 1]} year is passed or in your plan.</p>`
      : html`<p class="meta">Still needed up to ${YEARS[Math.min(upTo, 4) - 1]} year, from the 2026 handbook's table:</p>
      <ul class="plain need-groups">${n.open.map((g) => html`<li>
        <p class="need-label"><strong>Year ${g.year}${g.options.length > 1 ? `: ${PICK[g.pick] || g.pick} of` : ''}</strong>
          ${g.options.length > 1 ? html` <span class="meta">${[...new Set(g.options.map(optionText))].join(' / ')}</span>` : ''}</p>
        <ul class="plain">${g.options.filter((o) => o.state === 'todo').flatMap((o) => o.codes.filter((c) => !profile.done.includes(c)))
          .flatMap((c) => (c.includes('x') ? (expanded[c] || []).slice(0, 6).map((x) => x.code) : [c]))
          .map((c) => neededCourse(c, ctx))}</ul>
      </li>`)}</ul>`}
    ${n.years.flatMap((y) => y.electives.map((e) => html`<p class="meta">Year ${y.year} also has ${plural(e.count, 'approved elective')}${e.credits ? ` (${e.credits} credits)` : ''}.</p>`))}
    ${n.years.flatMap((y) => (y.recommended.length ? [html`<p class="meta">Recommended in year ${y.year}: ${y.recommended.join(', ')}.</p>`] : []))}
  </section>`;
}

// Credits for the year against the programme or faculty rules, re-registration minimums and progress to the degree.
function creditCard(a) {
  if (!a) return '';
  const items = [];
  if (a.target) {
    const range = a.target.min === a.target.max ? `${a.target.min}` : `${a.target.min} to ${a.target.max}`;
    if (!a.plannedCredits) items.push(html`<li>Add courses to see how your ${YEARS[a.year - 1]} year compares with the ${range} credits from ${a.target.from}.</li>`);
    else items.push(html`<li class="${a.load === 'ok' ? 'ok-text' : 'bad'}"><strong>${a.load === 'under' ? 'Under-loaded' : a.load === 'over' ? 'Overloaded' : 'Full load'}:</strong> ${a.plannedCredits} credits planned for ${YEARS[a.year - 1]} year. The expected load is ${range} credits (${a.target.from}).${a.load === 'under' ? ' Add a course or an elective.' : a.load === 'over' ? ' Check that you can carry this, and whether the faculty needs to approve it.' : ''}</li>`);
  }
  for (const s of a.semesters.filter((x) => x.over)) items.push(html`<li class="bad"><strong>${s.label}:</strong> ${s.credits} credits. ${a.faculty.name} allows at most ${a.faculty.semesterMax} credits a semester unless the faculty agrees to more.</li>`);
  if (a.readmit) {
    const short = a.readmit.have < a.readmit.need;
    items.push(html`<li class="${short ? 'bad' : 'ok-text'}"><strong>Re-registration:</strong> you need ${a.readmit.need} ${a.readmit.unit} by the end of year ${a.year} to carry on. Passed plus planned: ${a.readmit.have}.${short ? ' You\'re short even if you pass everything planned.' : ''}</li>`);
  }
  if (a.total) items.push(html`<li><strong>Degree:</strong> ${a.passedCredits} of ${a.total} credits passed${a.plannedCredits ? `, ${a.plannedCredits} more planned` : ''}.${a.senior != null && a.faculty.seniorCredits ? ` At level ${a.faculty.seniorLevel} or higher: ${a.senior} of the ${a.faculty.seniorCredits} you need, counting this plan.` : ''}</li>`);
  return html`<section class="card plan-credits" aria-labelledby="credits-head">
    <h2 id="credits-head">Credits</h2>
    <ul class="plain">${items}</ul>
    <p class="fine">From the 2026 <a href="${a.faculty.handbook}">${a.faculty.name} handbook</a>: ${a.faculty.rules}. Passed credits only count the courses you listed.</p>
  </section>`;
}

function plan(ctx, { courses: list, plan: p, matches, add, codes, profile, needs, advice, known, expanded, passed, programmeOptions, facultyOptions, state, shared = false }) {
  const link = (o) => `/plan?${new URLSearchParams({ ...state, ...o })}`;
  const url = `${ctx.site.origin}/plan?c=${codes.join(',')}`;
  const summary = planSummary(p);
  const warnings = planWarnings(p);
  const description = list.length
    ? `${summary || codes.join(', ')}. Plan your own semester on Kwaai.`
    : 'Plan your UCT semesters: lecture clashes, entry requirements, exam weight and how heavy students say each course is.';
  return layout({ ...ctx, title: 'Semester planner', here: '/plan', description, path: codes.length ? `/plan?c=${codes.join(',')}` : '/plan' }, html`
  <h1 class="page-title">Plan your semesters</h1>
  ${shared ? html`<div class="shared-plan card panel" role="status"><p><strong>This plan came from a link.</strong> Your week, Today and Study use the plan saved on this device, so they won't show these courses yet.</p><form method="post" action="/plan/adopt"><input type="hidden" name="plan" value="${new URLSearchParams(state).toString()}"><button class="btn">Make this my plan</button></form></div>` : ''}
  <p class="lede small">Add the courses you're thinking of taking. Kwaai checks them against the 2026 handbook and what students say, and splits them into Semester 1 and Semester 2.</p>

  ${profileCard(profile, { programmeOptions, facultyOptions, needs, state, known })}

  <form class="search search-inline plan-add" action="/plan" role="search">
    ${Object.entries({ c: '', ...state }).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}
    <input type="search" name="add" value="${add}" placeholder="Code or name, e.g. CSC1015F" aria-label="Add a course by code or name" autocomplete="off" required data-suggest="fill">
    <button class="btn btn-ink">Add</button>
  </form>
  ${matches ? matches.length
    ? html`<div class="card panel plan-matches"><p class="meta">Pick the course you mean:</p><ul class="plain">${matches.map((m) => html`<li><a href="${link({ add: m.code })}"><span class="code">${m.code}</span> ${m.title}</a></li>`)}</ul></div>`
    : html`<p class="flash flash-error" role="alert">No course matches “${add}”. Try the course code from your handbook, like MAM1031F.</p>` : ''}

  ${advice || needs.length ? html`<div class="plan-degree">
    ${creditCard(advice)}
    ${needs.map((n) => majorCard(n, { profile, expanded, known, passed: profile.done, codes, link }))}
  </div>` : ''}

  ${list.length ? html`
  ${warnings.length ? html`<section class="card plan-warnings" role="status"><h2>Check these before you register</h2><ul>${warnings}</ul></section>` : ''}
  <div class="plan-terms">
    ${p.terms.filter((t) => t.courses.length).map((t) => planTerm(t, p, link))}
  </div>
  ${p.other.length ? html`<section class="card plan-term"><h2>Other terms</h2><p class="meta">Summer, winter or non-standard courses. They're not counted in either semester.</p>
    <ul class="plan-courses">${p.other.map((c) => planCourse(c, p.entry[c.code], [], link))}</ul></section>` : ''}
  <div class="plan-share">
    <a class="btn btn-ink" href="/week?${new URLSearchParams({ ...state })}">See your week</a>
    <a class="btn btn-quiet" href="https://wa.me/?text=${encodeURIComponent(`My plan on Kwaai. ${summary}. How cooked is yours? ${url}`)}" target="_blank" rel="noopener">Share on WhatsApp</a>
    <span class="meta">Your plan is saved on this device. The link works for anyone you send it to.</span>
  </div>
  <p class="fine">Lecture periods, entry requirements and assessment come from UCT's 2026 handbooks and can change. Check the official timetable before you register. Student scores average every review of the course, across lecturers and years.</p>`
  : html`<div class="card panel plan-empty">
      <p><strong>Your plan is empty.</strong> Add the courses you're considering for next year, from both semesters. You'll see:</p>
      <ul>
        <li>lecture clashes, and which lecture group to pick to avoid them</li>
        <li>entry requirements, and whether you've planned them in the right order</li>
        <li>how much of each semester's marks ride on final exams</li>
        <li>what it takes to get DP for each course</li>
        <li>how heavy students say each semester is</li>
        <li>with your faculty, major and year filled in above: whether your credits are under or over the load, what you need to re-register, and which courses your major still needs</li>
      </ul>
      <p class="meta">Try it with <a href="/plan?c=CSC1015F,MAM1031F,STA1000F,CSC1016S,MAM1032S">a first-year computer science plan</a>.</p>
    </div>`}`);
}

// ---------- the week view ----------
const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const KIND_LABEL = { lecture: 'Lecture', tut: 'Tutorial', prac: 'Practical', own: '', set: '', study: 'Study' };
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fmtDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// side-by-side lanes for events that overlap on one day
function lanes(events) {
  const sorted = [...events].sort((a, b) => mins(a.start) - mins(b.start) || mins(b.end) - mins(a.end));
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const ends = [];
    for (const e of cluster) {
      let lane = ends.findIndex((end) => end <= mins(e.start));
      if (lane < 0) lane = ends.length;
      ends[lane] = mins(e.end);
      out.push({ e, lane });
    }
    for (const x of out.slice(out.length - cluster.length)) x.of = ends.length;
  };
  for (const e of sorted) {
    if (cluster.length && mins(e.start) >= clusterEnd) { flush(); cluster = []; clusterEnd = -1; }
    cluster.push(e);
    clusterEnd = Math.max(clusterEnd, mins(e.end));
  }
  if (cluster.length) flush();
  return out;
}

function eventName(e) {
  if (e.kind === 'own' || e.kind === 'set') return e.label;
  return `${e.code} ${KIND_LABEL[e.kind].toLowerCase()}`;
}

function weekGrid(wk, colour) {
  const from = 8 * 60;
  const to = Math.max(18 * 60, ...wk.events.map((e) => mins(e.end)));
  const span = to - from;
  const hours = [];
  for (let h = from; h < to; h += 60) hours.push(h);
  return html`<div class="week-grid" role="img" aria-label="Your week as a timetable. The same classes are listed day by day below." style="--hours:${hours.length}">
    <div class="week-times" aria-hidden="true">${hours.map((h) => html`<span>${String(h / 60).padStart(2, '0')}:00</span>`)}</div>
    ${WEEK_DAYS.map((day) => html`<div class="week-day">
      <p class="week-day-name">${day.slice(0, 3)}</p>
      <div class="week-col">
        ${lanes(wk.events.filter((e) => e.day === day)).map(({ e, lane, of }) => html`<div class="week-ev ev-${e.kind}${e.suggested ? ' ev-suggested' : ''}" style="top:${((mins(e.start) - from) / span) * 100}%;height:${((mins(e.end) - mins(e.start)) / span) * 100}%;left:${(lane / of) * 100}%;width:${100 / of}%${e.code && e.kind !== 'own' ? `;--c:${colour(e.code)}` : ''}" title="${eventName(e)}, ${e.start} to ${e.end}">
          <strong>${e.kind === 'own' || e.kind === 'set' ? e.label : e.code}</strong>
          <span>${e.kind === 'own' || e.kind === 'set' ? '' : KIND_LABEL[e.kind]}${e.suggested ? ' (suggested)' : ''}${e.venue ? ` · ${e.venue}` : ''}</span>
          <span>${e.start}–${e.end}</span>
        </div>`)}
      </div>
    </div>`)}
  </div>`;
}

function weekAgenda(wk) {
  return html`<div class="week-agenda">${WEEK_DAYS.map((day) => {
    const today = wk.events.filter((e) => e.day === day).sort((a, b) => mins(a.start) - mins(b.start));
    return html`<section class="agenda-day">
      <h3>${day}</h3>
      ${today.length ? html`<ul class="plain">${today.map((e) => html`<li class="agenda-ev ev-${e.kind}">
        <span class="agenda-time">${e.start}–${e.end}</span>
        <span>${e.code && e.kind !== 'set' && e.kind !== 'own' ? html`<a href="/courses/${e.code}" class="code">${e.code}</a> ${KIND_LABEL[e.kind]}` : e.label}${e.suggested ? html` <span class="meta">(suggested)</span>` : ''}${e.group ? html` <span class="meta">· ${e.group}${e.venue ? `, ${e.venue}` : ''}</span>` : ''}${e.kind === 'study' && e.code ? html` · <a href="/study?course=${e.code}">Start the timer</a>` : ''}</span>
      </li>`)}</ul>` : html`<p class="meta">Nothing planned.</p>`}
    </section>`;
  })}</div>`;
}

const timeOptions = (selected) => {
  const out = [];
  for (let m = 7 * 60; m <= 21 * 60; m += 15) {
    const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    out.push(html`<option ${t === selected ? 'selected' : ''}>${t}</option>`);
  }
  return out;
};
// a small "when is it?" form: adds the item as one of the student's own blocks
function placeForm(state, { label = '', start = '14:00', end = '15:00', button = 'Add' } = {}) {
  return html`<form action="/week" class="place-form">
    ${Object.entries(state).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}
    <input type="hidden" name="add_block" value="1">
    ${label ? html`<input type="hidden" name="label" value="${label}">` : html`<label>What <input type="text" name="label" maxlength="30" placeholder="e.g. Job, gym, society" required></label>`}
    <label>Day <select name="day">${WEEK_DAYS.map((d, i) => html`<option value="${i}">${d}</option>`)}</select></label>
    <label>From <select name="start">${timeOptions(start)}</select></label>
    <label>To <select name="end">${timeOptions(end)}</select></label>
    <button class="btn btn-small">${button}</button>
  </form>`;
}

function upcomingList(upcoming) {
  if (!upcoming.length) return '';
  return html`<section class="card panel week-upcoming" aria-labelledby="upcoming-head">
    <h2 id="upcoming-head">Coming up in your courses</h2>
    <ul class="plain">${upcoming.map((e) => html`<li><a href="/courses/${e.code}#course-week" class="code">${e.code}</a> <strong>${e.title}</strong> · ${fmtDate(e.date)}${e.time ? ` at ${e.time}` : ''} <span class="meta">${e.confirmed ? `confirmed by ${e.n} students` : 'not confirmed yet'}</span></li>`)}</ul>
    <p class="fine">Added by students in each course. Missing one? Add it on the course page, and it shows up in everyone's calendar.</p>
  </section>`;
}

function week(ctx, { wk, week: w, codes, state, calendar, upcoming = [] }) {
  const link = (o) => `/week?${new URLSearchParams({ ...state, ...o })}`;
  const palette = ['#2f6fdf', '#c2410c', '#0f8a5f', '#8b3fd1', '#b8860b', '#d1365a', '#0e7490', '#6b7a1f'];
  const colour = (code) => palette[Math.max(0, wk.courses.findIndex((c) => c.code === code)) % palette.length];
  const termName = wk.term === 's1' ? 'Semester 1' : 'Semester 2';
  const credits = wk.courses.reduce((s, c) => s + (c.credits || 0) / ((/[WH]$/.test(c.code) ? 2 : 1)), 0);
  const webcal = calendar && calendar.replace(/^https?:/, 'webcal:');
  return layout({ ...ctx, title: 'Your week', here: '/week', path: '/week', description: 'Your UCT week: lectures, tutorials, practicals and study time from your semester plan, in your phone calendar.' }, html`
  <h1 class="page-title">Your week</h1>
  <p class="lede small">Built from <a href="/plan?${new URLSearchParams({ ...state })}">your semester plan</a> and UCT's 2026 handbooks.${wk.dates ? ` ${termName} ${wk.year} runs ${fmtDate(wk.dates.start)} to ${fmtDate(wk.dates.end)}.` : ''}</p>

  <nav class="chips" aria-label="Semester">
    <a class="chip ${wk.term === 's1' ? 'on' : ''}" href="${link({ term: 's1' })}" ${wk.term === 's1' ? 'aria-current="page"' : ''}>Semester 1</a>
    <a class="chip ${wk.term === 's2' ? 'on' : ''}" href="${link({ term: 's2' })}" ${wk.term === 's2' ? 'aria-current="page"' : ''}>Semester 2</a>
    <a class="chip" href="/year?${new URLSearchParams({ ...state })}">Whole year</a>
  </nav>

  ${!codes.length ? html`<div class="card panel"><p><strong>Your plan is empty.</strong> Add your courses in the <a href="/plan">semester planner</a> and your week builds itself: lectures, tutorials, practicals and time to study.</p></div>`
  : !wk.courses.length ? html`<div class="card panel"><p>None of your planned courses run in ${termName}. <a href="/plan">Add some in the planner</a> or switch semester above.</p></div>`
  : html`
  <section class="card panel week-hours" aria-labelledby="hours-head">
    <h2 id="hours-head">About ${wk.hours.total} hours of work a week</h2>
    <p>${Math.round(credits)} credits this semester. One credit is 10 hours of work (that's how South Africa's NQF counts it), spread over about ${wk.hours.weeks} weeks. About ${wk.hours.contact} of those hours are in lectures, tuts and pracs on this timetable; the rest is reading, assignments and studying on your own.</p>
    <p class="meta"><a href="${link({ study: w.study ? '0' : '1' })}">${w.study ? 'Hide the suggested study time' : 'Show suggested study time on the timetable'}</a>${w.study && wk.studyLeft ? ` · ${wk.studyLeft} more hours don't fit between 08:00 and 17:00, so they go to evenings or weekends.` : ''}</p>
  </section>

  ${wk.clashes.length ? html`<section class="card plan-warnings" role="status"><h2>Clashes</h2><ul>${wk.clashes.map(([a, b]) => html`<li><strong>${a.day}:</strong> ${eventName(a)} (${a.start}–${a.end}) overlaps ${eventName(b)} (${b.start}–${b.end}).</li>`)}</ul></section>` : ''}

  ${upcomingList(upcoming)}
  ${weekGrid(wk, colour)}
  ${weekAgenda(wk)}

  ${wk.choices.length ? html`<section class="card panel week-choices" aria-labelledby="choices-head">
    <h2 id="choices-head">Pick your groups</h2>
    <p class="meta">These run more than once a week and you go to one. Kwaai suggests one that fits; pick the group you're actually in.</p>
    <ul class="plain">${wk.choices.map((ch) => html`<li>
      <p><a href="/courses/${ch.code}" class="code">${ch.code}</a> ${KIND_LABEL[ch.kind].toLowerCase()}${ch.picked ? '' : html` <span class="meta">(suggested, not picked yet)</span>`}</p>
      <div class="chips">${ch.options.map((o) => html`<a class="chip ${o.value === ch.chosen ? 'on' : ''}" href="${link({ pick: `${ch.code}.${ch.key}`, opt: o.value })}" ${o.value === ch.chosen ? 'aria-current="true"' : ''}>${o.label}</a>`)}</div>
    </li>`)}</ul>
  </section>` : ''}

  ${wk.unplaced.length ? html`<section class="card panel week-unplaced" aria-labelledby="unplaced-head">
    <h2 id="unplaced-head">Not on the timetable yet</h2>
    <p class="meta">The handbook doesn't say when these happen. Add them once you know (your course site or first lecture will say).</p>
    <ul class="plain">${wk.unplaced.map((u) => html`<li>
      <p><a href="/courses/${u.code}" class="code">${u.code}</a> ${KIND_LABEL[u.kind].toLowerCase()}${u.text ? html` <span class="meta">Handbook: “${u.text}”</span>` : ''}</p>
      ${u.hints?.length ? html`<div class="chips">${u.hints.map((h) => html`<a class="chip" href="${link({ add_block: 1, day: WEEK_DAYS.indexOf(h.day), start: h.start, end: h.end, label: `${u.code} ${u.kind === 'lecture' ? 'lecture' : KIND_LABEL[u.kind].toLowerCase()}` })}">Use ${h.day.slice(0, 3)} ${h.start}–${h.end} <span class="meta">(${h.n} student${h.n === 1 ? '' : 's'} said)</span></a>`)}</div>` : ''}
      ${placeForm(state, { label: `${u.code} ${u.kind === 'lecture' ? 'lecture' : KIND_LABEL[u.kind].toLowerCase()}`, start: '08:00', end: '08:45' })}
    </li>`)}</ul>
  </section>` : ''}`}

  <section class="card panel week-own" aria-labelledby="own-head">
    <h2 id="own-head">Your own blocks</h2>
    <p class="meta">A job, sport, a society, travel time. They show on your timetable, and study time is planned around them.</p>
    ${w.blocks.length ? html`<ul class="plain">${w.blocks.map((b, i) => html`<li>${b.label} · ${b.day} ${b.start}–${b.end} · <a href="${link({ rm_block: i })}" aria-label="Remove ${b.label} on ${b.day}">Remove</a></li>`)}</ul>` : ''}
    ${placeForm(state)}
  </section>

  <section class="card panel week-calendar" id="calendar" aria-labelledby="cal-head">
    <h2 id="cal-head">Put it in your phone's calendar</h2>
    ${calendar ? html`
      <p>Your calendar link follows the plan on this device: change your courses or groups here and your calendar catches up within a few hours.</p>
      <p><a class="btn btn-ink" href="https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener">Add to Google Calendar</a>
         <a class="btn btn-quiet" href="${webcal}">Add to Apple or Outlook calendar</a></p>
      <label>Or copy the link into any calendar app <input type="text" readonly value="${calendar}" class="cal-link"></label>
      <form method="post" action="/week/unsubscribe" class="inline" data-confirm="Delete this calendar link? Calendars using it will stop updating."><button class="link-btn">Delete this calendar link</button></form>`
    : html`
      <p>Get a calendar link that keeps itself up to date, or download the year as a file. Weekly classes repeat from the first day of each semester to the last, with the vacations left out.</p>
      <form method="post" action="/week/subscribe" class="inline"><button class="btn btn-ink">Make my calendar link</button></form>
      <a class="btn btn-quiet" href="/week.ics?${new URLSearchParams({ ...state })}">Download as a file (.ics)</a>`}
    <form action="/week#calendar" class="reminder-form">
      ${Object.entries(state).filter(([k]) => k !== 'sr').map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}
      <label>Daily study reminder in the calendar
        <select name="sr" data-autosubmit>
          <option value="">None</option>
          ${['0700', '0800', '1200', '1400', '1600', '1700', '1800', '1900', '2000', '2100'].map((t) => html`<option value="${t}" ${w.reminder.replace(':', '') === t ? 'selected' : ''}>${t.slice(0, 2)}:${t.slice(2)}</option>`)}
        </select>
      </label>
      <button class="btn btn-small btn-quiet">Save</button>
    </form>
    <p class="meta">A 30-minute "Study for 30 minutes" event every day of the year's terms, with a notification, to keep your <a href="/study">study streak</a> going.</p>
    <p class="fine">The link holds your course codes and timetable choices under a random address, nothing else. Term dates are UCT's published ${wk.year} dates (<a href="https://uct.ac.za/students/calendar/terms" rel="noopener">source</a>); UCT doesn't publish a separate last day of lectures, so classes run to the end of each term. Times come from the 2026 handbooks: check your official timetable.</p>
  </section>`);
}

// ---------- the year ----------
const monthName = (key) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
function year(ctx, { year: y, today: now, semesters, revision, noExamDate, months, codes, state }) {
  const link = (path) => `${path}?${new URLSearchParams({ ...state })}`;
  return layout({ ...ctx, title: `Your ${y}`, here: '/week', path: '/year', description: 'Your UCT year: both semesters, term dates, tests, exams and when to start revising.' }, html`
  <h1 class="page-title">Your ${y}</h1>
  <p class="lede small">Both semesters from <a href="${link('/plan')}">your plan</a>, UCT's term dates, the tests and exams students have added for your courses, and when to start revising.</p>
  <nav class="chips" aria-label="View">
    <a class="chip" href="${link('/week')}&term=s1">Semester 1 week</a>
    <a class="chip" href="${link('/week')}&term=s2">Semester 2 week</a>
    <a class="chip on" href="${link('/year')}" aria-current="page">Whole year</a>
  </nav>
  ${!codes.length ? html`<div class="card panel"><p><strong>Your plan is empty.</strong> Add your courses in the <a href="/plan">planner</a> to see your year.</p></div>` : html`
  <div class="year-semesters">${semesters.map((s) => html`<section class="card panel" aria-labelledby="ys-${s.term}">
    <h2 id="ys-${s.term}">${s.term === 's1' ? 'Semester 1' : 'Semester 2'}</h2>
    ${s.dates ? html`<p class="meta">${fmtDate(s.dates.start)} to ${fmtDate(s.dates.end)} · ${s.dates.breaks.map(([a, b]) => `vacation ${fmtDate(a)} to ${fmtDate(b)}`).join(' · ')}</p>` : ''}
    ${s.courses.length ? html`<p><strong>${s.credits} credits</strong>, about ${s.hours} hours of work a week.</p>
      <ul class="plain">${s.courses.map((c) => html`<li><a href="/courses/${c.code}" class="code">${c.code}</a> ${c.title}${/[WH]$/.test(c.code) ? html` <span class="meta">(whole year)</span>` : ''}</li>`)}</ul>`
      : html`<p class="meta">No courses planned for this semester.</p>`}
  </section>`)}</div>

  <section class="card panel year-revision" aria-labelledby="revise-head">
    <h2 id="revise-head">Exams and when to start revising</h2>
    ${revision.length ? html`<ul class="plain">${revision.map((r) => html`<li>
      <p><a href="/courses/${r.code}" class="code">${r.code}</a> <strong>${r.title}</strong> on ${fmtDate(r.date)}${r.time ? ` at ${r.time}` : ''}${r.countdown != null && r.countdown >= 0 ? html` <span class="meta">${r.countdown === 0 ? 'today' : `in ${r.countdown} days`}</span>` : ''}${r.confirmed ? '' : html` <span class="meta">(date not confirmed yet)</span>`}</p>
      <p class="meta">Start revising on <strong>${fmtDate(r.start)}</strong>, ${r.days} days before${r.startIn != null && r.startIn > 0 ? ` (${r.startIn} days from now)` : r.startIn != null && r.startIn <= 0 && r.countdown >= 0 ? ' (that\'s now)' : ''}. Why: ${r.reasons.join('; ')}.</p>
    </li>`)}</ul>` : html`<p class="meta">No exam dates for your courses yet.</p>`}
    ${noExamDate.length ? html`<p class="meta">No exam date yet for ${noExamDate.map((c, i) => html`${i ? ', ' : ''}<a href="/courses/${c.code}#course-week">${c.code}</a>`)}. When UCT publishes the exam timetable, add the date on the course page and it shows up here and in your calendar for everyone in the course.</p>` : ''}
    <p class="fine">The revision start is a rule of thumb: a week as a base, more when the exam is a big share of the mark, more when students rate the exams as hard. Make your calendar link on <a href="${link('/week')}">Your week</a> and these dates go into your phone's calendar too.</p>
  </section>

  <section class="year-timeline" aria-labelledby="timeline-head">
    <h2 class="section-title" id="timeline-head">Month by month</h2>
    ${months.map((m) => html`<div class="year-month">
      <h3>${monthName(m.key)}</h3>
      <ul class="plain">${m.items.map((it) => html`<li class="ym-${it.kind}${it.date < now ? ' ym-past' : ''}"><span class="agenda-time">${fmtDate(it.date).replace(/ \d{4}$/, '')}</span> ${it.text}</li>`)}</ul>
    </div>`)}
  </section>
  <p class="fine">Term dates are UCT's published ${y} dates (<a href="https://uct.ac.za/students/calendar/terms" rel="noopener">source</a>), which UCT may change. Tests and exams are added by students in each course.</p>`}`);
}

// ---------- marks and DP tracker ----------
const resultLines = (r) => Marks.describe(r).map((l) => html`<li class="${l.tone === 'ok' ? 'ok-text' : l.tone === 'bad' ? 'bad' : ''}">${l.text}</li>`);
function marksCard(c) {
  const rows = [...c.items];
  while (rows.length < Math.min(12, c.items.length + 2)) rows.push({ name: '', weight: '', exam: false });
  const id = c.code || 'any';
  return html`<form method="post" action="/marks" class="card marks-card" data-marks="${id}" aria-labelledby="mk-${id}">
    <input type="hidden" name="code" value="${c.code}">
    <h2 id="mk-${id}">${c.code ? html`<a href="/courses/${c.code}" class="code">${c.code}</a> ` : ''}${c.title}</h2>
    <p class="meta">${c.fromHandbook ? 'Weights from the 2026 handbook. Change them if your course outline says otherwise.' : "There's no clear split in the handbook, so this starts at 40% class mark and 60% exam. Set it from your course outline."}</p>
    <table class="marks-table">
      <thead><tr><th scope="col">Part</th><th scope="col">Weight (%)</th><th scope="col">Exam</th><th scope="col">Your mark (%)</th></tr></thead>
      <tbody>${rows.map((it, i) => html`<tr>
        <td data-label="Part"><input type="text" name="n${i}" value="${it.name}" maxlength="40" aria-label="Part ${i + 1} name" placeholder="e.g. Test 2"></td>
        <td data-label="Weight (%)"><input type="number" name="w${i}" value="${it.weight}" min="0" max="100" step="0.1" inputmode="decimal" aria-label="Part ${i + 1} weight"></td>
        <td data-label="Final exam" class="marks-exam"><input type="checkbox" name="e${i}" value="1" ${it.exam ? 'checked' : ''} aria-label="Part ${i + 1} is a final exam"></td>
        <td data-label="Your mark (%)"><input type="number" name="m${i}" value="${c.marks?.[i] ?? ''}" min="0" max="100" step="0.1" inputmode="decimal" aria-label="Your mark for part ${i + 1}" placeholder="${it.exam ? 'later' : ''}"></td>
      </tr>`)}</tbody>
    </table>
    <div class="marks-rules">
      <label>DP minimum for the class mark (%) <input type="number" name="dp" value="${c.dpMin ?? ''}" min="0" max="100" inputmode="decimal"></label>
      <label>Exam subminimum (%) <input type="number" name="sub" value="${c.examSub ?? ''}" min="0" max="100" inputmode="decimal"></label>
    </div>
    <button class="btn btn-small marks-go">Work it out</button>
    <ul class="plain marks-result" aria-live="polite">${resultLines(c.result)}</ul>
    ${c.assessment || c.dp ? html`<details class="plan-details"><summary>What the handbook says</summary><dl>
      ${c.assessment ? html`<dt>Assessment</dt><dd>${c.assessment}</dd>` : ''}
      ${c.dp ? html`<dt>DP</dt><dd>${c.dp}</dd>` : ''}
    </dl></details>` : ''}
  </form>`;
}

function marks(ctx, { courses, planLink, hasPlan }) {
  return layout({ ...ctx, title: 'Marks and DP', here: '/marks', path: '/marks', description: 'Type in your marks: see your class mark, whether you have DP, and what you need in the exam to pass, get a 2:1 or a first.' }, html`
  <h1 class="page-title">Marks and DP</h1>
  <p class="lede small">Type in marks as you get them back. Kwaai works out your class mark, whether you're on track for DP, and what you need in the exam to pass, get a 2:1 or a first.</p>
  <p class="privacy-note"><strong>Your marks stay on this device.</strong> They're saved in this browser only and never sent to Kwaai. Clearing your browser data clears them.</p>
  ${hasPlan ? '' : html`<p class="meta">This is a quick calculator for any course. <a href="${planLink}">Add your courses to the planner</a> and each one gets its own card with the handbook's weights filled in.</p>`}
  <div class="marks-grid">${courses.map(marksCard)}</div>
  <p class="fine">Weights, DP rules and subminima come from UCT's 2026 handbooks where they're clear. Your course outline is the final word. Marks still to come are assumed to go like the ones you have.</p>
  <script src="/marks-math.js" defer></script>`);
}

// ---------- today ----------
function today(ctx, { cardsDue = 0, today: t, weekLink, streak = null, rank = null, quests = null, classes: myClasses = [], announcements = [], pulses = [], dpAlerts = [] }) {
  const dayDate = t ? new Date(`${t.date}T12:00:00Z`).toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : '';
  return layout({ ...ctx, title: 'Today', here: '/today', path: '/today' }, html`
  <h1 class="page-title">Today</h1>
  ${rank?.up ? rankUpCard(rank.up, ctx.site.origin) : ''}
  ${streak ? html`<a class="card today-strip" href="/study"><strong>${streakBadge(streak)} study streak</strong>${rank ? rankChip(rank.lifetime) : ''}<span>${streakNote(streak)}</span><span class="meta">Start studying →</span></a>` : ''}
  ${quests ? questStrip(quests) : ''}
  ${cardsDue ? html`<a class="card today-strip" href="/cards/review"><strong>${plural(cardsDue, 'flashcard')} due</strong><span>Review them →</span></a>` : ''}
  ${announcements.length ? html`<section class="card panel announce-today" aria-labelledby="today-announce">
    <h2 id="today-announce">From your classes</h2>
    <ul class="plain">${announcements.map((a) => html`<li>
      <p class="announce-body">${a.body}</p>
      <p class="meta"><a href="/c/${a.code}#announcements">${a.class_name}</a> · ${a.poster_name} · ${CLASS_ROLE[a.poster_role]} · ${fmtDate(Study.saDay(a.created_at))}</p>
      <form method="post" action="/announcements/${a.id}/read" class="inline"><button class="btn btn-small btn-quiet">Got it</button></form>
    </li>`)}</ul>
  </section>` : ''}
  ${dpAlerts.length ? html`<section class="card panel dp-today" aria-labelledby="today-dp">
    <h2 id="today-dp">Attendance and DP</h2>
    <ul class="plain">${dpAlerts.map((a) => html`<li><a href="/c/${a.code}"><strong>${a.name}</strong></a> <span class="dp-chip dp-${a.state}">${dpText(a.kind, a)}</span></li>`)}</ul>
    <p class="meta">From your tut and prac registers. If you missed one for a good reason, ask your tutor to mark it excused.</p>
  </section>` : ''}
  ${pulses.length ? html`<section class="card panel pulse-today" aria-labelledby="today-pulse">
    <h2 id="today-pulse">Quick ${pulses.length === 1 ? 'question' : 'questions'} from your classes</h2>
    ${pulses.map((p) => html`<div class="pulse-item"><p class="meta"><a href="/c/${p.code}#pulse">${p.class_name}</a></p>${pulseForm(p.code, p, 'today')}</div>`)}
  </section>` : ''}
  ${myClasses.length ? html`<section class="card panel class-today" aria-labelledby="today-classes-goal">
    <h2 id="today-classes-goal">Your classes this week</h2>
    <ul class="plain">${myClasses.map((c) => html`<li><a href="/c/${c.code}"><strong>${c.name}</strong></a>
      <span class="goal-track" aria-hidden="true"><i style="width:${Math.min(100, Math.round((c.weekMin / c.goal_week_min) * 100))}%"></i></span>
      <span class="meta">${Study.hoursText(c.weekMin)} of ${Study.hoursText(c.goal_week_min)}</span></li>`)}</ul>
  </section>` : ''}
  ${!t ? html`<div class="card panel"><p><strong>Nothing planned yet.</strong> Add your courses in the <a href="/plan">planner</a>, and this page shows your classes for the day, tests coming up and your DP status.</p></div>` : html`
  <p class="lede small">${dayDate}${t.note ? html` · ${t.note}` : ''}</p>
  <div class="today-grid">
    <section class="card panel" aria-labelledby="today-classes">
      <h2 id="today-classes">${t.weekend ? `It's the weekend. Here's ${t.dayName}` : 'Your classes'}</h2>
      ${t.classes.length ? html`<ul class="plain">${t.classes.map((e) => html`<li class="agenda-ev"><span class="agenda-time">${e.start}–${e.end}</span><span>${e.code && e.kind !== 'own' && e.kind !== 'set' ? html`<a href="/courses/${e.code}" class="code">${e.code}</a> ${KIND_LABEL[e.kind]}` : e.label}${e.suggested ? html` <span class="meta">(suggested group)</span>` : ''}${e.group ? html` <span class="meta">· ${e.group}${e.venue ? `, ${e.venue}` : ''}</span>` : ''}</span></li>`)}</ul>`
        : html`<p class="meta">No classes on your timetable today.</p>`}
      <p class="meta"><a href="${weekLink}">Your whole week</a></p>
    </section>
    <section class="card panel" aria-labelledby="today-soon">
      <h2 id="today-soon">Next two weeks</h2>
      ${t.upcoming.length ? html`<ul class="plain">${t.upcoming.map((e) => html`<li><a href="/courses/${e.code}#course-week" class="code">${e.code}</a> <strong>${e.title}</strong> · ${fmtDate(e.date)}${e.time ? ` ${e.time}` : ''}${e.official ? html` <span class="badge badge-official">From the ${e.official}</span>` : e.confirmed ? '' : html` <span class="meta">(not confirmed yet)</span>`}</li>`)}</ul>`
        : html`<p class="meta">No tests or deadlines added for your courses. Classmates add them on each course page.</p>`}
    </section>
    <section class="card panel" aria-labelledby="today-dp" data-dp-alerts data-courses="${JSON.stringify(t.marks.map((c) => ({ code: c.code, items: c.items, dpMin: c.dpMin, examSub: c.examSub })))}">
      <h2 id="today-dp">DP and marks</h2>
      <p class="meta dp-alerts-text">Your marks are saved on this device only. <a href="/marks">Open Marks</a> to type them in and see where you stand.</p>
    </section>
    <section class="card panel" aria-labelledby="today-study">
      <h2 id="today-study">Study</h2>
      ${t.study.length ? html`<p class="chips">${t.study.map((code) => html`<a class="chip" href="/study?course=${code}">${code}</a>`)}</p>` : ''}
      <p class="meta"><a href="/study">Start a study timer</a> and Kwaai logs the time against the course.</p>
    </section>
    ${t.tip ? html`<section class="card panel" aria-labelledby="today-tip">
      <h2 id="today-tip">From students who took ${t.tip.course}</h2>
      <p>“${t.tip.tip}”</p>
    </section>` : ''}
  </div>`}
  <script src="/marks-math.js" defer></script>`);
}

// ---------- study timer ----------
// Timer sounds (public/sounds.js): one for when focus ends, one for when a break ends, a volume, and vibration.
// Saved on the device by public/app.js; the defaults here are what a first visit gets.
const SOUND_CHOICES = [['bell', 'Bell'], ['birds', 'Birdsong'], ['chime', 'Chime'], ['marimba', 'Marimba'], ['beep', 'Soft beep'], ['none', 'No sound']];
function soundSettings() {
  const select = (name, label, chosen) => html`<label>${label}
    <span class="sound-row"><select name="${name}">${SOUND_CHOICES.map(([key, text]) => html`<option value="${key}" ${key === chosen ? 'selected' : ''}>${text}</option>`)}</select>
    <button type="button" class="btn btn-small btn-quiet" data-sound-preview="${name}">Play</button></span></label>`;
  return html`<details class="card panel sound-settings" data-sound-settings>
    <summary>Timer sounds</summary>
    <div class="sound-fields">
      ${select('focus', 'When focus ends', 'bell')}
      ${select('break', 'When a break ends', 'birds')}
      <label>Volume <input type="range" name="volume" min="0" max="100" value="70"></label>
      <label class="check"><input type="checkbox" name="vibrate" value="1" checked> Vibrate too (on phones that can)</label>
      <p class="meta">Saved on this device. Sounds are made by your browser, so nothing extra downloads.</p>
    </div>
  </details>
  <script src="/sounds.js" defer></script>`;
}

// the progress ring around the countdown: public/app.js sets --p (0 to 1) as time passes, and the check mark draws in
// when the session ends. The same markup is built in public/app.js for the signed-out timer.
const TIMER_RING = html`<svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="54"></circle><circle class="ring-fill" cx="60" cy="60" r="54" pathLength="100"></circle><path class="ring-check" d="M40 61 l14 14 l27 -29" pathLength="100"></path></svg>`;
const STUDY_PRESETS = [[25, '25 min', 'then a 5-minute break'], [50, '50 min', 'then a 10-minute break'], [90, '90 min', 'then a 15-minute break']];
const clock = (ms) => new Date(ms + 2 * 60 * 60 * 1000).toISOString().slice(11, 16); // South African time

function study(ctx, { cardsDue = 0, courses, pick, current, today, sessions, board, rank = null, quests = null, studyingNow = 0 }) {
  const signedIn = !!ctx.user;
  const courseName = (code) => (code ? `${code} ${courses.find((c) => c.code === code)?.title ?? ''}`.trim() : 'General study');
  return layout({ ...ctx, title: 'Study', here: '/study', path: '/study', description: 'A study timer for your courses. Kwaai logs the time so you can see how much you studied each day and for which course.' }, html`
  <h1 class="page-title">Study</h1>
  <p class="lede small">Pick a course, start the timer and work until it rings. Kwaai logs the time against the course.</p>
  ${ctx.user && ctx.user.role !== 'staff' ? html`<p class="meta"><a href="/cards">Flashcards</a>${cardsDue ? html` · <a href="/cards/review">${plural(cardsDue, 'card')} due today</a>` : ''}</p>` : ''}
  ${rank?.up ? rankUpCard(rank.up, ctx.site.origin) : ''}
  ${studyingNow ? html`<p class="live-note"><i class="live-dot" aria-hidden="true"></i>${plural(studyingNow, `${ctx.uni.short} student`)} ${studyingNow === 1 ? 'is' : 'are'} studying on Kwaai right now</p>` : ''}
  ${signedIn ? '' : html`<p class="privacy-note">The timer works without an account. <a href="${loginHref('/study')}">Sign in with your UCT email</a> to keep your hours.</p>`}
  ${signedIn ? '' : html`<div class="study-pair">`}
  ${current ? html`
  <section class="card panel study-timer" aria-labelledby="study-now" data-study="${JSON.stringify(current)}">
    <h2 id="study-now">Studying ${courseName(current.course)}</h2>
    <div class="timer-ring" data-ring data-total="${current.plannedMin * 60}">
      ${TIMER_RING}
      <p class="study-clock" role="timer" aria-live="off" data-clock>${current.plannedMin}:00</p>
    </div>
    <p class="sound-hint" data-sound-hint hidden>Tap anywhere on this page once so the timer can ring when it's done.</p>
    <p class="meta" data-study-status>Started at ${clock(current.startedAt)} for ${current.plannedMin} minutes. Keep this page open (another tab is fine) so the time counts.</p>
    <form method="post" action="/study/stop" class="form-actions" data-study-stop>
      <button class="btn btn-big btn-ink">Stop and log it</button>
    </form>
  </section>` : html`
  <section class="card panel study-timer" aria-labelledby="study-start">
    <h2 id="study-start">Start a session</h2>
    <p class="study-break" data-break hidden></p>
    <template data-ring-svg>${TIMER_RING}</template>
    <form method="post" action="/study/start" class="study-form" ${signedIn ? '' : html`data-study-local`}>
      <fieldset class="pick-group">
        <legend>What are you studying?</legend>
        <div class="picks">
          <label class="pick"><input type="radio" name="course" value="" ${pick ? '' : 'checked'}><span>General study</span></label>
          ${courses.map((c) => html`<label class="pick" title="${c.title}"><input type="radio" name="course" value="${c.code}" ${c.code === pick ? 'checked' : ''}><span>${c.code}</span></label>`)}
        </div>
        ${courses.length ? '' : html`<p class="meta">Your courses show here once you <a href="/plan">add them to the planner</a>.</p>`}
      </fieldset>
      <fieldset class="pick-group">
        <legend>How long?</legend>
        <div class="picks">
          ${STUDY_PRESETS.map(([min, label, note], i) => html`<label class="pick pick-length"><input type="radio" name="minutes" value="${min}" ${i === 0 ? 'checked' : ''}><span><strong>${label}</strong><small>${note.replace('then a ', '')}</small></span></label>`)}
          <label class="pick pick-length"><input type="radio" name="minutes" value="custom"><span><strong>Custom</strong><small>rounds and breaks</small></span></label>
        </div>
      </fieldset>
      <fieldset class="custom-timer" data-custom-timer>
        <legend class="sr-only">Custom timer</legend>
        <label>Focus <span class="hint">minutes</span><input type="number" name="focus" min="${Study.MIN_SESSION_MIN}" max="${Study.MAX_SESSION_MIN}" value="45" inputmode="numeric"></label>
        <label>Break <span class="hint">minutes</span><input type="number" name="break" min="1" max="30" value="10" inputmode="numeric"></label>
        <label>Rounds<input type="number" name="rounds" min="1" max="8" value="4" inputmode="numeric"></label>
        <label>Long break <span class="hint">every 4th round</span><input type="number" name="long" min="1" max="45" value="20" inputmode="numeric"></label>
        <label class="check"><input type="checkbox" name="auto" value="1" checked> Start the next round by itself when a break ends</label>
        <p class="meta">Each focus round is logged on its own. Your settings are remembered on this device.</p>
      </fieldset>
      <div class="form-actions">
        <button class="btn btn-big btn-start">${signedIn ? 'Start the timer' : 'Start without saving'}</button>
      </div>
    </form>
  </section>`}
  ${soundSettings()}
  ${signedIn ? '' : html`<section class="card panel study-perks" aria-labelledby="study-perks">
    <h2 id="study-perks">Sign in and your hours add up</h2>
    <ul class="plain">
      <li><span aria-hidden="true">🔥</span> A streak that grows every day you study 30 minutes</li>
      <li><span aria-hidden="true">🟩</span> A heatmap of your whole year, day by day</li>
      <li><span aria-hidden="true">🏆</span> Leaderboards for ${ctx.uni.short} and your faculty, if you want in</li>
      <li><span aria-hidden="true">👥</span> Study groups with friends, your res or your tut</li>
      <li><span aria-hidden="true">📱</span> A semester Wrapped card to share</li>
    </ul>
    <a class="btn btn-ink" href="${loginHref('/study')}">Sign in with your student email</a>
  </section></div>`}
  ${signedIn ? html`
  <section class="card panel study-timer" aria-labelledby="study-today">
    <h2 id="study-today">Today</h2>
    ${today ? html`<p><strong>${Study.hoursText(today.minutes)}</strong> studied today.</p>
    <ul class="plain">${sessions.map((s) => html`<li>${clock(s.started_at)} · ${s.course ? html`<a class="code" href="/courses/${s.course}">${s.course}</a>` : 'General study'} · ${Study.hoursText(Math.floor(s.credited_sec / 60))}</li>`)}</ul>`
      : html`<p class="meta">Nothing logged yet today.</p>`}
  </section>` : ''}
  ${rank ? rankCard(rank) : ''}
  ${quests ? questCard(quests) : ''}
  ${board ? studyBoard(board, ctx.uni.short) : ''}
  <p class="fine">How time counts: while the timer runs, this page checks in with Kwaai about once a minute. Time with the page closed or offline doesn't count, a session counts at most 5 minutes past its length, and a day counts at most 14 hours. There's no way to type hours in by hand, so everyone's numbers mean the same thing.</p>`);
}

// ---------- leaderboards ----------
const YEAR_NAMES = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
function profile(ctx, { profile: p, faculties, programmes, rank = null, error }) {
  const anon = !p || !Number(p.show_name);
  return layout({ ...ctx, title: 'Leaderboard settings', here: '/study' }, html`
  <h1 class="page-title">Leaderboard settings</h1>
  <p class="lede small">The study leaderboards show who timed the most study at UCT and in each faculty, today, this week and this month. Only students who join are on them.</p>
  ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
  <form method="post" action="/account/profile" class="form profile-form">
    <label class="check"><input type="checkbox" name="join" value="1" ${p ? 'checked' : ''}> Put me on the leaderboards</label>
    <p class="meta">Signed-in UCT students will see your display name or anonymous label, the faculty, major and year you give below, and your study minutes. Untick this and save to leave: you come off the boards straight away.</p>
    <fieldset>
      <legend>How you appear</legend>
      <label class="radio"><input type="radio" name="show" value="anon" ${anon ? 'checked' : ''}> Anonymously, as something like "2nd-year Computer Science student"</label>
      <label class="radio"><input type="radio" name="show" value="name" ${anon ? '' : 'checked'}> With a display name</label>
      <label>Display name <input type="text" name="display_name" maxlength="30" value="${p?.display_name ?? ''}" autocomplete="nickname"></label>
      <p class="meta">Your real name or a nickname, 2 to 30 characters. No contact details, insults or anyone else's name. Other students can report a name, and a moderator may remove it.</p>
    </fieldset>
    <fieldset>
      <legend>Name style</legend>
      <p class="meta">How your display name looks on the boards, in groups and in classes. Each rank unlocks a style: ${rank?.tier ? html`you're ${rankChip(rank)}.` : 'time an hour of study to get your first rank.'} <a href="/study/rank">See the ranks</a></p>
      <div class="fx-picks">
        <label class="radio fx-pick"><input type="radio" name="name_fx" value="" ${p?.name_fx ? '' : 'checked'}> <span class="board-who">Plain</span></label>
        ${Ranks.TIERS.slice(1).map((tier) => {
          const open = Ranks.unlockedFx(rank?.tier).includes(tier);
          return html`<label class="radio fx-pick${open ? '' : ' is-locked'}"><input type="radio" name="name_fx" value="${tier}" ${open ? '' : 'disabled'} ${p?.name_fx === tier ? 'checked' : ''}> <span class="board-who name-fx fx-${tier}">${p?.display_name || 'Your name'}</span> <span class="meta">${open ? Ranks.NAME_FX[tier] : `Unlocks at ${Ranks.TIER_NAMES[tier]}`}</span></label>`;
        })}
      </div>
      <p class="meta">Styles only show with a display name. Anonymous entries show the rank badge only.</p>
    </fieldset>
    <fieldset>
      <legend>About you <span class="hint">(optional)</span></legend>
      <label>Faculty
        <select name="faculty"><option value="">Don't show</option>${faculties.map((f) => html`<option value="${f.key}" ${p?.faculty === f.key ? 'selected' : ''}>${f.name}</option>`)}</select>
      </label>
      <label>Major or programme
        <select name="major"><option value="">Don't show</option>${programmes.map((f) => html`<optgroup label="${f.name}">${f.items.map((m) => html`<option value="${m.key.split(':')[1]}" ${`${p?.faculty}:${p?.major}` === m.key ? 'selected' : ''}>${m.name}</option>`)}</optgroup>`)}</select>
      </label>
      <p class="meta">Pick a major from the faculty you chose above, or it won't be shown.</p>
      <label>Year of study
        <select name="year"><option value="">Don't show</option>${YEAR_NAMES.map((y, i) => html`<option value="${i + 1}" ${Number(p?.year) === i + 1 ? 'selected' : ''}>${y} year</option>`)}</select>
      </label>
    </fieldset>
    <div class="form-actions"><button class="btn">Save</button> <a href="/study/leaderboards">See the leaderboards</a></div>
  </form>`);
}

function leaderboard(ctx, { joined, period, scope, faculty, faculties, rows, me, total }) {
  const link = (o) => `/study/leaderboards?${new URLSearchParams({ period, scope, ...(scope === 'faculty' ? { f: faculty } : {}), ...o })}`;
  const here = link({});
  const facultyName = faculties.find((f) => f.key === faculty)?.name ?? '';
  const row = (r, i = 0) => html`<li class="board-row${r.you ? ' board-you' : ''}" style="--n:${Math.min(i, 20)}">
    <span class="board-rank">${r.rank}</span>
    <span class="board-name">${nameTag(r)}${r.you ? html` <span class="badge">You</span>` : ''}</span>
    <span class="board-time" data-count="${r.minutes}">${Study.hoursText(r.minutes)}</span>
    ${r.reportable ? html`<form method="post" action="/study/report-name" class="inline board-report" data-confirm="Report this name to a moderator?"><input type="hidden" name="user" value="${r.id}"><input type="hidden" name="back" value="${here}"><button class="link-btn">Report name</button></form>` : ''}
  </li>`;
  return layout({ ...ctx, title: 'Study leaderboards', here: '/study', path: '/study/leaderboards' }, html`
  <h1 class="page-title">Study leaderboards</h1>
  <p class="lede small">Who timed the most study${scope === 'faculty' ? ` in ${facultyName}` : ` at ${ctx.uni.short}`}. Only timer sessions count, so nobody can type hours in.</p>
  ${joined ? html`<p class="meta"><a href="/account/profile">Change how you appear, or leave the leaderboards</a> · <a href="/groups">Your study groups</a></p>`
    : html`<div class="card panel"><p><strong>You're not on the leaderboards.</strong> Your study still counts on your own <a href="/study">Study page</a>. <a href="/account/profile">Join the leaderboards</a> to appear here, with a display name or anonymously.</p></div>`}
  <div class="toggle" role="group" aria-label="Period">${Object.entries(Study.PERIODS).map(([k, label]) => html`<a href="${link({ period: k })}" class="${k === period ? 'on' : ''}" ${k === period ? html`aria-current="page"` : ''}>${label}</a>`)}</div>
  <p class="chips">
    <a class="chip ${scope === 'uni' ? 'on' : ''}" href="${link({ scope: 'uni', f: '' })}" ${scope === 'uni' ? html`aria-current="page"` : ''}>All of ${ctx.uni.short}</a>
    ${faculties.map((f) => html`<a class="chip ${scope === 'faculty' && f.key === faculty ? 'on' : ''}" href="${link({ scope: 'faculty', f: f.key })}" ${scope === 'faculty' && f.key === faculty ? html`aria-current="page"` : ''}>${f.name}</a>`)}
  </p>
  ${rows.length ? html`<ol class="board card">${rows.map(row)}</ol>
    ${me ? html`<ol class="board card board-me">${row(me)}</ol>` : ''}
    <p class="meta">${plural(total, 'student')} on this board.</p>`
    : html`<div class="card panel"><p>Nobody on this board has logged study ${period === 'day' ? 'today' : period === 'week' ? 'this week' : 'this month'} yet. <a href="/study">Start a timer</a> and you're first.</p></div>`}
  <p class="fine">Minutes come from the study timer: time counts only while the timer page is open, a session counts at most 5 minutes past its length, and a day counts at most 14 hours. Weeks start on Monday, in South African time.</p>`);
}

// ---------- classes (for lecturers) ----------
const DATE_TYPE_NAMES = { test: 'Test', prac: 'Prac', assignment: 'Assignment due', exam: 'Exam' };
const CLASS_ROLE = { lecturer: 'Lecturer', tutor: 'Tutor', rep: 'Class rep', student: 'Student' };
function classes(ctx, { classes: list, staff, thisYear, error, form = {}, myGroups = [] }) {
  return layout({ ...ctx, title: 'Classes', here: '/classes', path: '/classes' }, html`
  <h1 class="page-title">Classes</h1>
  <p class="lede small">${staff
    ? 'Make a class for your course, share its link, and see how your students are getting on: study time against a weekly goal, test dates, and tut attendance.'
    : 'Your lecturer shares a link or QR code to join their class. You choose how classmates see you, and you can leave whenever you like.'}</p>
  ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
  ${list.length ? html`<ul class="plain group-list">${list.map((c) => html`<li class="card">
      <a href="${c.role === 'lecturer' || c.role === 'tutor' ? `/classes/${c.id}` : `/c/${c.code}`}"><strong>${c.name}</strong></a>
      <span class="meta">${c.course}${c.title ? ` ${c.title}` : ''} · ${c.year} · ${plural(c.students, 'student')} · you're the ${CLASS_ROLE[c.role].toLowerCase()}</span>
    </li>`)}</ul>`
    : html`<p class="meta">${staff ? 'No classes yet.' : "You're not in a class yet."}</p>`}
  ${myGroups.length ? html`<section class="card panel class-section" aria-labelledby="tut-groups">
    <h2 id="tut-groups">Groups you tutor</h2>
    <ul class="plain fact-list">${myGroups.map((g) => html`<li><span><strong>${g.name}</strong> <span class="meta">${g.class_name}${g.day ? ` · ${g.day} ${g.starts}` : ''}${g.venue ? ` · ${g.venue}` : ''}</span></span>
      <form method="post" action="/classes/${g.class_id}/attendance" class="inline"><input type="hidden" name="group" value="${g.id}"><button class="btn btn-small">Take today's register</button></form></li>`)}</ul>
  </section>` : ''}
  ${staff ? html`<form method="post" action="/classes" class="card panel study-form class-form">
    <h2>New class</h2>
    <label>Course <input type="search" name="course" value="${form.course ?? ''}" required placeholder="e.g. CSC1015F" autocomplete="off" data-suggest="pick"></label>
    <div class="form-row two">
      <label>Year <select name="year">${[thisYear - 1, thisYear, thisYear + 1].map((y) => html`<option ${String(form.year ?? thisYear) === String(y) ? 'selected' : ''}>${y}</option>`)}</select></label>
      <label>Weekly study goal <span class="hint">hours</span><input type="number" name="goal" min="1" max="40" step="0.5" value="${form.goal ?? ''}" placeholder="from the credits" inputmode="decimal"></label>
    </div>
    <label>Class name <span class="hint">optional</span><input type="text" name="name" maxlength="60" value="${form.name ?? ''}" placeholder="e.g. CSC1015F 2027, Group A"></label>
    <label>Your name as students see it <input type="text" name="me" maxlength="60" required value="${form.me ?? ''}" placeholder="e.g. Dr J Smith"></label>
    <p class="meta">Leave the goal empty and Kwaai uses the hours the course's credits suggest. Only time students log for this course counts.</p>
    <div class="form-actions"><button class="btn">Make the class</button></div>
  </form>` : ''}`);
}

// the page for the people running a class: how students join (the dashboard is added to this page later)
function classAdmin(ctx, { cls, me, course, link, qr, sort, onlyNudge, onlyRisk = false, manage, rows, totals, tutors = [], sessions = [], groups = [], staff = [], canPulse = false, pulses = [], pulsePreset = { question: '', options: [] }, announcements = [], dates = [], canAnnounce = false, canDates = false, today = '' }) {
  const share = `https://wa.me/?text=${encodeURIComponent(`Join ${cls.name} on Kwaai: ${link}`)}`;
  const shown = onlyNudge ? rows.filter((r) => r.nudge) : onlyRisk ? rows.filter((r) => r.flags.length) : rows;
  const filter = onlyNudge ? '&filter=nudge' : onlyRisk ? '&filter=risk' : '';
  const groupForm = (g) => html`<form method="post" action="/classes/${cls.id}/groups" class="study-form">
    ${g ? html`<input type="hidden" name="group" value="${g.id}">` : html`<label>Kind <select name="kind"><option value="tut">Tut</option><option value="prac">Prac</option></select></label>`}
    <label>Name <input type="text" name="name" required maxlength="30" value="${g?.name ?? ''}" placeholder="e.g. Tut 3"></label>
    <div class="form-row two">
      <label>Day <span class="hint">optional</span><select name="day"><option value="">Not set</option>${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => html`<option ${g?.day === d ? 'selected' : ''}>${d}</option>`)}</select></label>
      <label>Venue <span class="hint">optional</span><input type="text" name="venue" maxlength="60" value="${g?.venue ?? ''}" placeholder="e.g. Menzies 10"></label>
    </div>
    <div class="form-row two">
      <label>Starts <input type="time" name="starts" value="${g?.starts ?? ''}"></label>
      <label>Ends <input type="time" name="ends" value="${g?.ends ?? ''}"></label>
    </div>
    <label>Tutor <select name="tutor"><option value="">Nobody yet</option>${staff.map((t) => html`<option value="${t.user_id}" ${g?.tutor_id === t.user_id ? 'selected' : ''}>${t.name}${t.role === 'lecturer' ? ' (lecturer)' : ''}</option>`)}</select></label>
    <div class="form-actions"><button class="btn btn-small">${g ? 'Save' : 'Add the group'}</button></div>
  </form>`;
  const sortLink = (key, label) => html`<a href="/classes/${cls.id}?sort=${key}${filter}" ${sort === key ? html`aria-current="true"` : ''}>${label}</a>`;
  const joinSection = html`<section class="card panel class-join" aria-labelledby="join-head">
    <h2 id="join-head">How students join</h2>
    <div class="class-join-row">
      <div class="class-qr" role="img" aria-label="QR code for ${link}">${raw(qr)}</div>
      <div>
        <p>Put the QR code on a slide, or share the link on Amathuba or WhatsApp. Students sign in with their UCT email and see exactly what you'll see before they join.</p>
        <label>Join link <input type="text" readonly value="${link}" class="cal-link"></label>
        <p class="meta">Code <strong class="code-big">${cls.code}</strong></p>
        <p><a class="btn btn-small" href="${share}" target="_blank" rel="noopener">Share on WhatsApp</a></p>
      </div>
    </div>
  </section>`;
  return layout({ ...ctx, title: cls.name, here: '/classes' }, html`
  <p class="crumbs"><a href="/classes">Classes</a></p>
  <h1 class="page-title">${cls.name}</h1>
  <p class="lede small"><a class="code" href="/courses/${cls.course}">${cls.course}</a> ${course?.title ?? ''} · ${cls.year} · weekly goal ${Study.hoursText(cls.goal_week_min)} · you're the ${CLASS_ROLE[me.role].toLowerCase()}</p>
  ${rows.length ? '' : joinSection}
  <nav class="class-tabs" aria-label="Class sections" data-class-tabs>
    <a href="#tab-students" data-tab="students">Students</a>
    <a href="#tab-attendance" data-tab="attendance">Attendance</a>
    <a href="#tab-class" data-tab="class">Class</a>
    ${manage || rows.length ? html`<a href="#tab-setup" data-tab="setup">Setup</a>` : ''}
    <a class="class-tabs-view" href="/c/${cls.code}#dates">See it as students do →</a>
  </nav>
  <div class="class-tab" id="tab-students" data-tab="students">
  <dl class="dash-totals">
    <div><dt>Students</dt><dd>${totals.students}${totals.onKwaai < totals.students ? html`<small> ${totals.onKwaai} on Kwaai</small>` : ''}</dd></div>
    <div><dt>Median this week</dt><dd>${Study.hoursText(totals.median)}</dd></div>
    <div><dt>On track</dt><dd>${totals.onTrack}<small> of ${totals.students}</small></dd></div>
    <div class="${totals.nudge ? 'dash-warn' : ''}"><dt>Need a nudge</dt><dd>${totals.nudge}</dd></div>
    <div class="${totals.atRisk ? 'dash-warn' : ''}"><dt>At risk</dt><dd>${totals.atRisk}</dd></div>
  </dl>
  <p class="meta">On track means at least ${Study.hoursText(totals.soFar)} of ${cls.course} so far this week (the ${Study.hoursText(cls.goal_week_min)} goal spread over the days gone). A nudge means under a quarter of that, or no ${cls.course} study for 7 days.</p>
  <div class="dash-tools">
    <div class="toggle" role="group" aria-label="Which students">
      <a href="/classes/${cls.id}?sort=${sort}" class="${filter ? '' : 'on'}" ${filter ? '' : html`aria-current="page"`}>Everyone</a>
      <a href="/classes/${cls.id}?sort=${sort}&filter=nudge" class="${onlyNudge ? 'on' : ''}" ${onlyNudge ? html`aria-current="page"` : ''}>Needs a nudge (${totals.nudge})</a>
      <a href="/classes/${cls.id}?sort=${sort}&filter=risk" class="${onlyRisk ? 'on' : ''}" ${onlyRisk ? html`aria-current="page"` : ''}>At risk (${totals.atRisk})</a>
    </div>
    <span class="dash-downloads">
      <a class="btn btn-small btn-quiet" href="/classes/${cls.id}/students.csv" download>Download CSV</a>
      <a class="btn btn-small btn-quiet" href="/classes/${cls.id}/register.csv" download>Register for Excel</a>
    </span>
  </div>
  ${shown.length ? html`<div class="table-scroll card"><table class="dash-table">
    <thead><tr>
      <th scope="col">${sortLink('number', 'Student number')}</th><th scope="col">${sortLink('name', 'Name')}</th>
      <th scope="col">${sortLink('week', 'This week')}</th><th scope="col">Goal</th><th scope="col">This month</th>
      <th scope="col">${sortLink('last', 'Last studied')}</th><th scope="col">Days (last 14)</th><th scope="col">Attendance</th><th scope="col">DP and flags</th>${manage ? html`<th scope="col"><span class="sr-only">Actions</span></th>` : ''}
    </tr></thead>
    <tbody>${shown.map((r) => {
      const study = (v) => (r.onKwaai ? v : html`<span class="meta">–</span>`);
      return html`<tr class="${r.nudge ? 'dash-nudge' : ''}">
      <td class="code" data-label="Student number">${r.number}</td>
      <td class="dash-name" data-label="Name">${r.name}${r.anonymous ? html` <span class="meta">(anonymous to classmates)</span>` : ''}${r.role === 'rep' ? html` <span class="badge badge-rep">Class rep</span>` : ''}${r.onKwaai ? '' : html` <span class="badge badge-off">Not on Kwaai yet</span>`}</td>
      <td data-label="This week">${study(Study.hoursText(r.week))}</td>
      <td data-label="Goal">${study(html`<span class="goal-track" aria-hidden="true"><i style="width:${Math.min(100, r.pct)}%"></i></span> ${r.pct}%`)}</td>
      <td data-label="This month">${study(Study.hoursText(r.month))}</td>
      <td data-label="Last studied">${study(r.last ? fmtDate(r.last) : html`<span class="meta">Not yet</span>`)}</td>
      <td data-label="Days (last 14)">${study(r.days14)}</td>
      <td data-label="Attendance">${r.sessions ? `${r.attended} of ${r.sessions}${r.excused ? ` (${r.excused} excused)` : ''}` : html`<span class="meta">No sessions yet</span>`}</td>
      <td data-label="DP and flags" class="dash-dp">${Object.keys(r.dp).length || r.flags.length ? html`${Object.entries(r.dp).map(([kind, d]) => html`<span class="dp-chip dp-${d.state}">${dpText(kind, d)}</span>`)}${r.flags.filter((x) => !x.key.startsWith('dp-')).map((x) => html`<span class="flag-line">${x.text}</span>`)}` : html`<span class="meta">–</span>`}</td>
      ${manage ? html`<td class="dash-actions">${!r.onKwaai
        ? html`<form method="post" action="/classes/${cls.id}/roster/remove" class="inline" data-confirm="Take ${r.name} (${r.number}) off the class list?"><input type="hidden" name="number" value="${r.number}"><button class="link-btn meta">Take off the list</button></form>`
        : html`${r.role === 'rep'
          ? html`<form method="post" action="/classes/${cls.id}/rep" class="inline"><input type="hidden" name="user" value="${r.id}"><button class="link-btn meta">No longer rep</button></form>`
          : html`<details class="make-rep"><summary class="meta">Make class rep</summary><form method="post" action="/classes/${cls.id}/rep" class="study-form"><input type="hidden" name="user" value="${r.id}"><input type="hidden" name="make" value="1"><label>Their full name <input type="text" name="name" required maxlength="60" value="${r.anonymous ? '' : r.name}"></label><button class="btn btn-small">Make rep</button></form></details>`}
        <form method="post" action="/classes/${cls.id}/remove" class="inline" data-confirm="Remove ${r.name} (${r.number}) from the class?"><input type="hidden" name="user" value="${r.id}"><button class="link-btn meta">Remove</button></form>`}</td>` : ''}
    </tr>`;
    })}</tbody>
  </table></div>` : html`<p class="meta">${rows.length ? (onlyRisk ? 'Nobody is at risk right now.' : 'Nobody needs a nudge right now.') : 'No students yet. Share the link or QR code above, or paste your class list below.'}</p>`}
  </div>
  <div class="class-tab" id="tab-attendance" data-tab="attendance">
  <section class="card panel class-section" id="attendance" aria-labelledby="att-head">
    <h2 id="att-head">Tut and prac attendance</h2>
    <form method="post" action="/classes/${cls.id}/attendance" class="study-form attend-start">
      <div class="form-row two">
        <label>For <select name="group"><option value="">The whole class</option>${groups.map((g) => html`<option value="${g.id}">${g.name}</option>`)}</select></label>
        <label>Session name <span class="hint">optional</span><input type="text" name="label" maxlength="60" placeholder="Named after the group and day"></label>
      </div>
      <div class="form-actions"><button class="btn">Start attendance</button></div>
    </form>
    <p class="meta">You get the register to tap names on, and a QR code students can scan with their phone camera instead.</p>
    <p class="meta">Downloads: the <a href="/classes/${cls.id}/register.csv" download>register for Excel</a> (P, L, E or A for each session), or <a href="/classes/${cls.id}/amathuba.csv" download>tut attendance as an Amathuba grade import</a>. For Amathuba, first make a numeric grade item called "Tut attendance" out of 100, and check the file with your course admin: we haven't tested it against UCT's Amathuba yet.</p>
    ${sessions.length ? html`<ul class="plain fact-list">${sessions.map((x) => html`<li><a href="/attend/${x.id}">${x.label}</a> <span class="meta">${plural(x.present, 'student')} present${x.ended_at ? '' : ' · open'}</span></li>`)}</ul>` : ''}
  </section>
  </div>
  <div class="class-tab" id="tab-class" data-tab="class">
  ${canPulse ? html`<section class="card panel class-section" id="pulse" aria-labelledby="pulse-head">
    <h2 id="pulse-head">Pulse checks</h2>
    <p class="meta">Ask the class a quick question. Answers are anonymous, to you as well: you see how many picked each answer, never who.</p>
    ${pulses.length ? html`<ul class="plain pulse-list">${pulses.map((p) => {
      const total = p.counts.reduce((a, b) => a + b, 0);
      return html`<li class="pulse-result">
        <p><strong>${p.question}</strong> <span class="meta">${plural(total, 'answer')} · ${p.open ? `open until ${fmtDate(Study.saDay(p.closes_at))}` : 'closed'}</span></p>
        <ul class="plain">${p.options.map((o, i) => {
          const pct = total ? Math.round((p.counts[i] / total) * 100) : 0;
          return html`<li class="pulse-bar"><span>${o}</span><span class="goal-track" aria-hidden="true"><i style="width:${pct}%"></i></span><span class="meta">${p.counts[i]} (${pct}%)</span></li>`;
        })}</ul>
        ${p.open ? html`<form method="post" action="/classes/${cls.id}/pulse/${p.id}/close" class="inline"><button class="link-btn meta">Close it now</button></form>` : ''}
      </li>`;
    })}</ul>` : ''}
    <details class="fact-add" ${pulses.length ? '' : 'open'}><summary>Ask a question</summary>
      <form method="post" action="/classes/${cls.id}/pulse" class="study-form">
        <label>Question <input type="text" name="question" required maxlength="120" value="${pulsePreset.question}"></label>
        <div class="form-row two">${[0, 1, 2, 3].map((i) => html`<label>Answer ${i + 1}${i >= 2 ? html` <span class="hint">optional</span>` : ''}<input type="text" name="option${i + 1}" maxlength="40" value="${pulsePreset.options[i] || ''}" ${i < 2 ? 'required' : ''}></label>`)}</div>
        <p class="meta">Students see it on the class page and on Today, and tap one answer. It closes by itself after a week.</p>
        <div class="form-actions"><button class="btn">Ask the class</button></div>
      </form>
    </details>
  </section>` : ''}
    <section class="card panel class-section" id="announcements" aria-labelledby="ann-head">
      <h2 id="ann-head">Announcements</h2>
      ${announcements.length ? html`<ul class="plain announce-list">${announcements.map((a) => html`<li class="announce"><p class="announce-body">${a.body}</p><p class="meta">${a.poster_name} · ${fmtDate(Study.saDay(a.created_at))}</p></li>`)}</ul>` : html`<p class="meta">Nothing posted yet.</p>`}
      ${canAnnounce ? html`<form method="post" action="/c/${cls.code}/announcements" class="study-form">
        <input type="hidden" name="back" value="/classes/${cls.id}#announcements">
        <label>New announcement <textarea name="body" rows="3" maxlength="280" required placeholder="e.g. Prac 3 moved to Thursday"></textarea></label>
        <div class="form-actions"><button class="btn btn-small">Post to the class</button></div>
      </form>` : ''}
      <p class="meta">To delete one, open the <a href="/c/${cls.code}#announcements">class page</a>.</p>
    </section>
    <section class="card panel class-section" id="dates" aria-labelledby="dates-head">
      <h2 id="dates-head">Tests, assignments and other dates</h2>
      ${dates.length ? html`<ul class="plain">${dates.map((d) => html`<li><strong>${d.title || DATE_TYPE_NAMES[d.type] || d.type}</strong> · ${fmtDate(d.date)}${d.time ? ` at ${d.time}` : ''}</li>`)}</ul>` : html`<p class="meta">No dates yet.</p>`}
      ${canDates ? html`<form method="post" action="/c/${cls.code}/dates" class="study-form">
        <input type="hidden" name="back" value="/classes/${cls.id}#dates">
        <div class="form-row two">
          <label>What <select name="type">${Object.entries(DATE_TYPE_NAMES).map(([k, label]) => html`<option value="${k}">${label}</option>`)}</select></label>
          <label>Title <span class="hint">optional</span><input type="text" name="title" maxlength="60" placeholder="e.g. Test 1, Prac 3"></label>
        </div>
        <div class="form-row two">
          <label>Date <input type="date" name="date" required min="${today}"></label>
          <label>Time <span class="hint">optional</span><input type="time" name="time"></label>
        </div>
        <p class="meta">It shows on Today, the year view and calendar feeds for everyone with ${cls.course} in their plan.</p>
        <div class="form-actions"><button class="btn btn-small">Add the date</button></div>
      </form>` : ''}
    </section>
  </div>
  <div class="class-tab" id="tab-setup" data-tab="setup">
  ${rows.length ? joinSection : ''}
  ${manage ? html`<section class="card panel class-section" id="roster" aria-labelledby="roster-head">
    <h2 id="roster-head">Class list</h2>
    <p>${totals.listed
      ? html`<strong>${totals.listed}</strong> students on your list. ${totals.onKwaai} of the class ${totals.onKwaai === 1 ? 'is' : 'are'} on Kwaai.`
      : html`Paste your class list so registers and DP cover every student, not only the ones on Kwaai.`}</p>
    <form method="post" action="/classes/${cls.id}/roster" class="study-form">
      <label>One student per line: student number, then name, tut group and prac group if you have them
        <textarea name="list" rows="6" required spellcheck="false" placeholder="ABCXYZ001&#9;Thandi Mokoena&#9;Tut 3&#9;Prac B"></textarea></label>
      <p class="meta">Copy the columns straight from Excel or PeopleSoft, or paste a CSV. Header rows are skipped.</p>
      ${totals.listed ? html`<fieldset class="radio-row"><legend class="sr-only">How to save it</legend>
        <label class="radio"><input type="radio" name="mode" value="add" checked> Add to the list (and update students already on it)</label>
        <label class="radio"><input type="radio" name="mode" value="replace"> Replace the whole list</label>
      </fieldset>` : html`<input type="hidden" name="mode" value="replace">`}
      ${cls.roster_confirmed_at ? '' : html`<label class="check"><input type="checkbox" name="confirm" value="1" required> I run this course and may use its class list for tut and prac registers. Kwaai deletes the list 30 days after the year ends.</label>`}
      <div class="form-actions"><button class="btn">Save the list</button></div>
    </form>
    ${totals.listed ? html`<form method="post" action="/classes/${cls.id}/roster/clear" class="inline" data-confirm="Clear the class list? Students who joined on Kwaai stay in the class."><button class="link-btn meta">Clear the list</button></form>` : ''}
  </section>` : ''}
  ${manage ? html`<section class="card panel class-section" id="dp" aria-labelledby="dp-head">
    <h2 id="dp-head">DP rule for attendance</h2>
    ${course?.dp ? html`<p class="meta">The handbook says: “${course.dp}”</p>` : ''}
    <form method="post" action="/classes/${cls.id}/dp" class="study-form">
      <div class="form-row two">
        <label>Tuts the course will hold <input type="number" name="tut_planned" min="0" max="60" value="${cls.dp_tut_planned || ''}" placeholder="0" inputmode="numeric"></label>
        <label>% of tuts needed for DP <input type="number" name="tut_pct" min="0" max="100" value="${cls.dp_tut_pct || ''}" placeholder="e.g. 80" inputmode="numeric"></label>
      </div>
      <div class="form-row two">
        <label>Pracs the course will hold <input type="number" name="prac_planned" min="0" max="60" value="${cls.dp_prac_planned || ''}" placeholder="0" inputmode="numeric"></label>
        <label>% of pracs needed for DP <input type="number" name="prac_pct" min="0" max="100" value="${cls.dp_prac_pct || ''}" placeholder="e.g. 100" inputmode="numeric"></label>
      </div>
      <label class="check"><input type="checkbox" name="late" value="1" ${cls.dp_late_counts ? 'checked' : ''}> Late counts as attended</label>
      <p class="meta">Leave a number empty for no rule. Excused sessions come off what's needed, like a leave of absence. This is attendance only: marks stay out of Kwaai.</p>
      <div class="form-actions"><button class="btn">Save the DP rule</button></div>
    </form>
  </section>` : ''}
  <section class="card panel class-section" id="groups" aria-labelledby="groups-head">
    <h2 id="groups-head">Tut and prac groups</h2>
    ${groups.length ? html`<ul class="plain group-rows">${groups.map((g) => html`<li class="group-row">
      <div class="group-info"><strong>${g.name}</strong> <span class="meta">${g.kind === 'tut' ? 'Tut' : 'Prac'} · ${plural(g.students, 'student')}</span><br>
        <span class="meta">${g.day ? `${g.day} ${g.starts}–${g.ends}` : 'No time yet'}${g.venue ? ` · ${g.venue}` : ''}${g.tutor_name ? ` · ${g.tutor_name}` : ''}${g.rate != null ? ` · ${g.rate}% attendance over ${g.sessionsHeld} ${g.sessionsHeld === 1 ? 'session' : 'sessions'}` : ''}</span></div>
      <form method="post" action="/classes/${cls.id}/attendance" class="inline"><input type="hidden" name="group" value="${g.id}"><button class="btn btn-small">Take today's register</button></form>
      ${manage ? html`<details class="group-edit"><summary class="meta">Edit ${g.name}</summary>${groupForm(g)}
        <form method="post" action="/classes/${cls.id}/groups/${g.id}/delete" class="inline" data-confirm="Delete ${g.name}? Its students will have no ${g.kind} group."><button class="link-btn meta">Delete the group</button></form></details>` : ''}
    </li>`)}</ul>` : html`<p class="meta">No groups yet.${manage ? " Add them here, or put tut and prac columns in your class list and they're made for you." : ''}</p>`}
    ${manage ? html`<details class="fact-add" ${groups.length ? '' : 'open'}><summary>Add a group</summary>${groupForm(null)}</details>` : ''}
  </section>
  ${manage ? html`<section class="card panel class-section" id="tutors" aria-labelledby="tutor-head">
    <h2 id="tutor-head">Tutors</h2>
    <p class="meta">Tutors see this dashboard and take attendance. They need to have signed in to Kwaai once.</p>
    ${tutors.length ? html`<ul class="plain fact-list">${tutors.map((t) => html`<li>${t.name} <span class="meta">${t.email}</span>
      <form method="post" action="/classes/${cls.id}/tutors/remove" class="inline" data-confirm="Remove ${t.name} as a tutor?"><input type="hidden" name="user" value="${t.user_id}"><button class="link-btn meta">Remove</button></form></li>`)}</ul>` : ''}
    <form method="post" action="/classes/${cls.id}/tutors" class="study-form">
      <div class="form-row two">
        <label>Their UCT email <input type="email" name="email" required placeholder="abcxyz001@myuct.ac.za"></label>
        <label>Their name <input type="text" name="name" required maxlength="60" placeholder="e.g. Sam Tutor"></label>
      </div>
      <div class="form-actions"><button class="btn btn-small">Add tutor</button></div>
    </form>
  </section>` : ''}
  ${manage ? html`<details class="card panel class-edit">
    <summary>Edit the class</summary>
    <form method="post" action="/classes/${cls.id}/edit" class="study-form">
      <label>Class name <input type="text" name="name" maxlength="60" value="${cls.name}" required></label>
      <label>Weekly study goal <span class="hint">hours</span><input type="number" name="goal" min="1" max="40" step="0.5" value="${cls.goal_week_min / 60}" required inputmode="decimal"></label>
      <div class="form-actions"><button class="btn">Save</button></div>
    </form>
  </details>` : ''}  </div>
  `);
}

// The join screen: exactly what the lecturer and tutors will see, and how classmates see you. Joining is consent.
function classJoin(ctx, { cls, course, lecturer, staff, number, name, error }) {
  return layout({ ...ctx, title: `Join ${cls.name}`, here: '/classes' }, html`
  <div class="narrow">
    <h1 class="page-title">Join ${cls.name}</h1>
    <p class="lede small"><span class="code">${cls.course}</span> ${course?.title ?? ''} · ${cls.year} · with ${lecturer}</p>
    ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
    ${staff ? html`<div class="card panel"><p><strong>Classes are for students to join.</strong> You're signed in with a staff email. If you teach on this course, ask ${lecturer} to add you as a tutor.</p></div>` : html`
    <form method="post" action="/c/${cls.code}/join" class="card panel study-form class-consent">
      <div class="consent-cols">
        <div>
      <h2>What ${lecturer} and the tutors will see</h2>
      <ul class="plain consent-list">
        <li>✓ Your student number: <strong>${number}</strong></li>
        <li>✓ Your name below (or "Anonymous" if you choose that)</li>
        <li>✓ The minutes you time for <strong>${cls.course}</strong> on the study timer, and when you last studied it</li>
        <li>✓ Your tut and prac attendance in this class, and your DP status from it</li>
        <li>✓ Warnings like "missed the last two sessions", "can't reach DP" or "no study in 14 days", so they can check in with you</li>
      </ul>
        </div>
        <div>
      <h2>What they won't see</h2>
      <ul class="plain consent-list no">
        <li>✗ Time you study for other courses</li>
        <li>✗ Your marks, reviews, votes or tips</li>
      </ul>
        </div>
      </div>
      <fieldset class="pick-group">
        <legend>How classmates see you</legend>
        <label class="radio"><input type="radio" name="show" value="name" checked> By my name</label>
        <label class="radio"><input type="radio" name="show" value="anon"> Anonymous to classmates (the lecturer and tutors still see who you are)</label>
        <label>Your name <input type="text" name="name" maxlength="40" value="${name}" autocomplete="name" placeholder="e.g. Thandi M"></label>
      </fieldset>
      <p class="meta">Your student number is never shown to classmates. Leave the class whenever you like, and your name and study minutes stop being shared with it. If your lecturer pasted in the official class list, your number and attendance stay on that list.</p>
      <div class="form-actions"><button class="btn btn-big">Join ${cls.course}</button> <a href="/classes">Not now</a></div>
    </form>`}
  </div>`);
}

// a class from a member's side: this week against the class goal, the class ranking, and how to start studying
// A pulse check for a student: the question and one button per answer. back = 'today' returns to Today after.
const pulseForm = (code, p, back = '') => html`<form method="post" action="/c/${code}/pulse/${p.id}" class="pulse-form">
  <fieldset>
    <legend>${p.question}</legend>
    ${back ? html`<input type="hidden" name="back" value="${back}">` : ''}
    <div class="pulse-options">${p.options.map((o, i) => html`<button class="btn btn-small btn-quiet" name="choice" value="${i}">${o}</button>`)}</div>
  </fieldset>
  <p class="meta">Anonymous: your lecturer sees only how many picked each answer.</p>
</form>`;

function classPage(ctx, { cls, me, course, lecturer, canRun, period, weekMin, ranking, idle, dates = [], canDates = false, canManage = false, today = '', attendance = null, dpRules = {}, announcements = [], canAnnounce = false, pulses = [], groups = [], myRow = null }) {
  const student = me.role === 'student' || me.role === 'rep';
  const p = Math.min(1, weekMin / cls.goal_week_min);
  const row = (r, i = 0) => html`<li class="board-row${r.you ? ' board-you' : ''}" style="--n:${Math.min(i, 20)}">
    <span class="board-rank">${r.rank}</span>
    <span class="board-name">${nameTag(r)}${r.you ? html` <span class="badge">You</span>` : ''}${r.role === 'rep' ? html` <span class="badge badge-rep">Class rep</span>` : ''}</span>
    <span class="board-time" data-count="${r.minutes}">${Study.hoursText(r.minutes)}</span>
  </li>`;
  return layout({ ...ctx, title: cls.name, here: '/classes' }, html`
  <p class="crumbs"><a href="/classes">Classes</a></p>
  <h1 class="page-title">${cls.name}</h1>
  <p class="lede small"><a class="code" href="/courses/${cls.course}">${cls.course}</a> ${course?.title ?? ''} · ${cls.year} · with ${lecturer}</p>
  ${canRun ? html`<p><a class="btn btn-small btn-quiet" href="/classes/${cls.id}">Lecturer view</a></p>` : ''}
  ${announcements.length || canAnnounce ? html`<section aria-labelledby="announcements" class="class-announce">
    <h2 class="section-title" id="announcements">Announcements</h2>
    ${announcements.length ? html`<ul class="plain announce-list">${announcements.map((a) => html`<li class="card announce">
      <p class="announce-body">${a.body}</p>
      <p class="meta">${a.poster_name} · ${CLASS_ROLE[a.poster_role]} · ${fmtDate(Study.saDay(a.created_at))}
        ${a.posted_by === ctx.user.id || canManage
          ? html`<form method="post" action="/c/${cls.code}/announcements/${a.id}/delete" class="inline" data-confirm="Delete this announcement?"><button class="link-btn meta">Delete</button></form>`
          : html`<form method="post" action="/announcements/${a.id}/report" class="inline" data-confirm="Report this announcement? It's hidden once two classmates report it, until a moderator checks it."><button class="link-btn meta"><span aria-hidden="true">⚑</span> Report</button></form>`}</p>
    </li>`)}</ul>` : html`<p class="meta">No announcements yet.</p>`}
    ${canAnnounce ? html`<details class="fact-add" ${announcements.length ? '' : 'open'}><summary>Post an announcement</summary>
      <form method="post" action="/c/${cls.code}/announcements" class="study-form">
        <label>Announcement <textarea name="body" rows="3" maxlength="280" required placeholder="e.g. Prac 3 moved to Thursday"></textarea></label>
        <p class="meta">Up to 280 characters. Members see it here and on their Today page for a week, with your name and role. No links, phone numbers or email addresses.</p>
        <div class="form-actions"><button class="btn">Post it</button></div>
      </form>
    </details>` : ''}
  </section>` : ''}
  ${student && pulses.length ? html`<section class="card panel class-section pulse-ask" id="pulse" aria-labelledby="pulse-q">
    <h2 id="pulse-q">Quick question</h2>
    ${pulses.map((p) => (p.answered
      ? html`<p class="pulse-done"><strong>${p.question}</strong><br><span class="meta">You've answered. Nobody can see which answer you picked.</span></p>`
      : pulseForm(cls.code, p)))}
  </section>` : ''}
  ${student ? html`<section class="card your-day class-goal" aria-labelledby="class-goal">
    <h2 id="class-goal">This week</h2>
    <div class="day-row">
      <div class="day-goal" style="--p:${p.toFixed(3)}" role="img" aria-label="${weekMin} of ${cls.goal_week_min} minutes this week"><span>${Math.round(p * 100)}%<small>of the goal</small></span></div>
      <div class="day-text">
        <p><strong>${Study.hoursText(weekMin)}</strong> of ${cls.course} this week, of a ${Study.hoursText(cls.goal_week_min)} goal.</p>
        <p class="meta">Only time on the study timer for ${cls.course} counts.</p>
        <a class="btn btn-big" href="/study?course=${cls.course}">Start studying ${cls.course}</a>
      </div>
    </div>
  </section>` : ''}
  ${student && groups.length ? html`<section class="card panel class-section" id="groups" aria-labelledby="my-groups">
    <h2 id="my-groups">Your tut and prac groups</h2>
    ${['tut', 'prac'].filter((k) => groups.some((g) => g.kind === k)).map((k) => {
      const mineName = myRow?.[k === 'tut' ? 'tut_group' : 'prac_group'] || '';
      const mine = groups.find((g) => g.kind === k && g.name === mineName);
      const fromList = myRow?.source === 'list' && mineName;
      return html`<div class="my-group">
        <p><strong>${k === 'tut' ? 'Tut' : 'Prac'}:</strong> ${mine ? `${mine.name}${mine.day ? ` · ${mine.day} ${mine.starts}–${mine.ends}` : ''}${mine.venue ? ` · ${mine.venue}` : ''}` : html`<span class="meta">Not picked yet</span>`}</p>
        ${fromList ? html`<p class="meta">From your lecturer's class list.</p>` : html`<form method="post" action="/c/${cls.code}/group" class="inline-form">
          <input type="hidden" name="kind" value="${k}">
          <label>Your ${k} group <select name="group"><option value="">None</option>${groups.filter((g) => g.kind === k).map((g) => html`<option value="${g.id}" ${mine?.id === g.id ? 'selected' : ''}>${g.name}${g.day ? ` (${g.day.slice(0, 3)} ${g.starts})` : ''}</option>`)}</select></label>
          <button class="btn btn-small btn-quiet">Save</button>
        </form>`}
      </div>`;
    })}
    <p class="meta">Your groups go on your week and Today, with the venue.</p>
  </section>` : ''}
  <section aria-labelledby="dates" class="class-dates">
    <h2 class="section-title" id="dates">Coming up</h2>
    ${dates.length ? html`<ul class="plain fact-list">${dates.map((d) => html`<li><span><strong>${d.title}</strong> · ${fmtDate(d.date)}${d.time ? ` ${d.time}` : ''} <span class="meta">from ${d.by_name || 'the class'}${d.added_role === 'rep' ? ' (class rep)' : d.added_role === 'tutor' ? ' (tutor)' : ''}</span></span>
      ${canDates && (canManage || d.added_by === ctx.user.id) ? html`<form method="post" action="/c/${cls.code}/dates/${d.id}/delete" class="inline" data-confirm="Remove ${d.title}?"><button class="link-btn meta">Remove</button></form>` : ''}</li>`)}</ul>`
      : html`<p class="meta">No tests or deadlines added yet.</p>`}
    ${canDates ? html`<details class="fact-add"><summary>Add a test, prac or deadline</summary>
      <form method="post" action="/c/${cls.code}/dates" class="study-form">
        <div class="form-row two">
          <label>What <select name="type">${Object.entries(DATE_TYPE_NAMES).map(([k, label]) => html`<option value="${k}">${label}</option>`)}</select></label>
          <label>Title <span class="hint">optional</span><input type="text" name="title" maxlength="60" placeholder="e.g. Test 1, Prac 3"></label>
        </div>
        <div class="form-row two">
          <label>Date <input type="date" name="date" required min="${today}"></label>
          <label>Time <span class="hint">optional</span><input type="time" name="time"></label>
        </div>
        <p class="meta">It shows on Today, the year view and calendar feeds for everyone with ${cls.course} in their plan, marked as from you.</p>
        <div class="form-actions"><button class="btn">Add it</button></div>
      </form>
    </details>` : ''}
  </section>
  ${(me.role === 'student' || me.role === 'rep') && attendance?.history.length ? html`<section class="card panel class-section" aria-labelledby="my-att">
    <h2 id="my-att">Your attendance: ${attendance.present + attendance.late} of ${attendance.held}${attendance.excused ? html` <span class="meta">(${attendance.excused} excused)</span>` : ''}</h2>
    ${Object.entries(dpRules).filter(([, rule]) => rule).map(([kind, rule]) => {
      const d = Classes.dpFor(attendance.history, rule, kind);
      return html`<p class="dp-line dp-${d.state}"><strong>${DP_KIND[kind]}:</strong> ${d.attended} attended of ${d.total} counted so far (${rule.pct}% needed for DP). ${d.state === 'lost' ? html`You can't reach DP on attendance any more. Talk to your lecturer or tutor now.` : d.canMiss === 0 ? 'You can\'t miss another and keep DP.' : `You can miss ${d.canMiss} more and keep DP.`}</p>`;
    })}
    <ul class="plain fact-list">${attendance.history.slice().reverse().map((x) => html`<li><span>${x.label}</span> <span class="${x.status === 'present' || x.status === 'late' ? 'ok-text' : 'meta'}">${x.open && x.status === 'absent' ? 'Open now' : x.status === 'absent' ? 'Not marked' : MARK_NAMES[x.status]}</span></li>`)}</ul>
  </section>` : ''}
  <h2 class="section-title">Class ranking</h2>
  <div class="toggle" role="group" aria-label="Period">${Object.entries(Study.PERIODS).map(([k, label]) => html`<a href="/c/${cls.code}?period=${k}" class="${k === period ? 'on' : ''}" ${k === period ? html`aria-current="page"` : ''}>${label}</a>`)}</div>
  ${ranking.length ? html`<ol class="board card">${ranking.map(row)}</ol>` : html`<p class="meta">Nobody has timed ${cls.course} ${period === 'day' ? 'today' : period === 'week' ? 'this week' : 'this month'} yet.</p>`}
  ${idle ? html`<p class="meta">${idle === 1 ? "1 classmate hasn't" : `${idle} classmates haven't`} timed any ${cls.course} study ${period === 'day' ? 'today' : period === 'week' ? 'this week' : 'this month'}.</p>` : ''}
  ${me.role === 'rep' ? html`<p class="rep-note"><strong>You're the class rep.</strong> Classmates see your full name, ${me.name}, with a Class rep badge. You can add test dates above and post announcements. You don't see anyone's student number.</p>` : ''}
  <p class="meta">You're in this class as <strong>${me.anonymous ? 'Anonymous' : me.name}</strong>${me.role !== 'student' ? ` (${CLASS_ROLE[me.role].toLowerCase()})` : ''}. Classmates never see your student number.</p>
  ${me.role === 'lecturer' ? '' : html`<form method="post" action="/c/${cls.code}/leave" class="inline" data-confirm="Leave ${cls.name}? Your lecturer will no longer see you in it."><button class="btn btn-small btn-quiet">Leave the class</button></form>`}`);
}

/// ---------- attendance ----------
// The tutor's screen: the register (tap a name to move it along: present, late, excused, absent) and the rotating QR
// code for students to scan, which public/app.js refreshes every few seconds. Both work without the script too.
function attendanceScreen(ctx, { s, group, rows = [], qr, count, recent }) {
  const register = html`<section class="card panel register" aria-labelledby="reg-head" data-register="/attend/${s.id}/mark">
    <div class="register-head">
      <h2 id="reg-head">Register</h2>
      <p class="meta"><strong data-attend-count>${count}</strong> of ${rows.length} here</p>
    </div>
    ${rows.length ? html`
    <div class="register-tools">
      <form method="post" action="/attend/${s.id}/all" class="inline" data-confirm="Mark everyone who isn't marked yet as present?"><button class="btn btn-small btn-quiet">Mark everyone present</button></form>
      <label class="register-search">Find a name <input type="search" data-register-search placeholder="Name or student number" autocomplete="off" spellcheck="false"></label>
    </div>
    <p class="meta">Tap a name to move it along: present, late, excused, absent. Excused never records a reason.</p>
    <ul class="plain register-list">${rows.map((r) => {
      const next = NEXT_MARK[r.status];
      return html`<li id="r-${r.number}" data-name="${`${r.name} ${r.number}`.toLowerCase()}">
        <form method="post" action="/attend/${s.id}/mark" class="register-row">
          <input type="hidden" name="number" value="${r.number}"><input type="hidden" name="status" value="${next}">
          <button class="register-btn mark-${r.status}" data-number="${r.number}" aria-label="${r.name}: ${MARK_NAMES[r.status]}. Tap for ${MARK_NAMES[next].toLowerCase()}.">
            <span class="register-name">${r.name} <span class="code meta">${r.number}</span></span>
            <span class="register-mark">${MARK_NAMES[r.status]}</span>
          </button>
        </form>
        ${r.how === 'qr' ? html`<p class="register-note meta">Scanned the code</p>` : ''}
        ${r.sharedWith.length ? html`<p class="register-flag">Checked in from the same phone as ${r.sharedWith.join(', ')}. Check they're both here.</p>` : ''}
      </li>`;
    })}</ul>
    <p class="register-offline" data-register-offline hidden role="status">You're offline. Taps are kept on this phone and sent when you're back online.</p>`
    : html`<p class="meta">Nobody is on this ${group ? 'group' : 'class'}'s list yet. Students who scan the code show up here, or paste the class list on the dashboard.</p>`}
  </section>`;
  return layout({ ...ctx, title: `Attendance: ${s.label}`, here: '/classes' }, html`
  <p class="crumbs"><a href="/classes/${s.class_id}#attendance">${s.class_name}</a></p>
  <h1 class="page-title">${s.label}</h1>
  ${group?.day ? html`<p class="lede small">${group.day} ${group.starts}–${group.ends}${group.venue ? ` · ${group.venue}` : ''}</p>` : ''}
  ${s.ended_at ? html`<div class="card panel"><p><strong>This session is closed.</strong> ${plural(count, 'student')} marked present or late. You can still correct the register below.</p></div>${register}` : html`
  ${register}
  <details class="card panel attend-qr-box" ${group ? '' : 'open'}>
    <summary>QR code for students to scan</summary>
    <section class="attend-screen" data-attend-live="/attend/${s.id}/live" aria-labelledby="attend-head">
      <h2 id="attend-head" class="sr-only">Scan to check in</h2>
      <div class="attend-qr" role="img" aria-label="Attendance QR code. It changes every 20 seconds." data-attend-qr>${raw(qr)}</div>
      <p class="attend-help">Point your phone camera at the code, open the link, and tap <strong>Mark me present</strong>. It changes every 20 seconds.</p>
      <ul class="plain attend-recent" data-attend-recent>${recent.map((r) => html`<li>${r.name || 'A student'}</li>`)}</ul>
    </section>
  </details>
  <form method="post" action="/attend/${s.id}/add" class="card panel study-form attend-add">
    <label>Add by student number <input type="text" name="number" required placeholder="e.g. ABCXYZ001" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>
    <div class="form-actions"><button class="btn btn-small btn-quiet">Mark present</button></div>
  </form>
  <form method="post" action="/attend/${s.id}/end" class="form-actions" data-confirm="Close ${s.label}? Nobody else can scan in after this. You can still correct the register.">
    <button class="btn btn-big btn-ink">End attendance</button>
  </form>`}`);
}

// The student's side of a scan: confirm, done, or what went wrong (closed, expired, or not in the class yet)
function attendanceCheckIn(ctx, { s, problem, key, already, done }) {
  return layout({ ...ctx, title: 'Check in', here: '/classes' }, html`
  <div class="narrow attend-check">
    <h1 class="page-title">${s.label}</h1>
    <p class="lede small">${s.class_name}</p>
    ${done || already ? html`<div class="card panel attend-done" role="status"><p class="attend-tick" aria-hidden="true">✓</p><p><strong>You're marked present.</strong></p><p class="meta"><a href="/c/${s.code}">Back to the class</a></p></div>`
      : problem === 'join' ? html`<div class="card panel"><p><strong>You're not in this class on Kwaai yet.</strong> Join it, then scan the code again.</p><p><a class="btn" href="/c/${s.code}">Join ${s.course}</a></p></div>`
      : problem ? html`<div class="card panel"><p><strong>${problem}</strong></p></div>`
      : html`<form method="post" action="/a/${s.id}" class="card panel attend-confirm">
          <input type="hidden" name="k" value="${key}">
          <p>Checking in as yourself for <strong>${s.label}</strong>.</p>
          <button class="btn btn-big">Mark me present</button>
        </form>`}
  </div>`);
}

// ---------- study groups ----------
function groups(ctx, { groups: list, me, groupName = '', error }) {
  return layout({ ...ctx, title: 'Study groups', here: '/study', path: '/groups' }, html`
  <h1 class="page-title">Study groups</h1>
  <p class="lede small">A leaderboard for the people you study with: friends, your residence, a tut group or a society. Anyone with the invite link can join.</p>
  ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
  ${list.length ? html`<ul class="plain group-list">${list.map((g) => html`<li class="card"><a href="/g/${g.code}"><strong>${g.name}</strong></a> <span class="meta">${plural(g.members, 'member')} · you're "${g.my_name}"</span></li>`)}</ul>`
    : html`<p class="meta">You're not in a group yet.</p>`}
  <div class="group-forms">
    <form method="post" action="/groups" class="card panel study-form">
      <h2>Start a group</h2>
      <label>Group name <input type="text" name="name" maxlength="40" required value="${groupName}" placeholder="e.g. Res 3rd floor"></label>
      <label>Your name in the group <input type="text" name="me" maxlength="30" required value="${me}" autocomplete="nickname"></label>
      <p class="meta">Members see this name next to your study minutes. It's separate from the public leaderboards.</p>
      <div class="form-actions"><button class="btn">Start the group</button></div>
    </form>
    <form action="/groups/join" class="card panel study-form">
      <h2>Join with a code</h2>
      <label>Invite code <input type="text" name="code" maxlength="8" required autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="8 letters and numbers"></label>
      <div class="form-actions"><button class="btn btn-quiet">Find the group</button></div>
    </form>
  </div>`);
}

function groupJoin(ctx, { group: g, members, me, error }) {
  return layout({ ...ctx, title: `Join ${g.name}`, here: '/study' }, html`
  <div class="narrow">
    <h1 class="page-title">Join ${g.name}</h1>
    <p class="lede small">A study group on Kwaai with ${plural(members, 'member')}. Members see each other's names and how long each person studied today, this week and this month.</p>
    ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
    <form method="post" action="/g/${g.code}/join" class="card panel study-form">
      <label>Your name in the group <input type="text" name="me" maxlength="30" required value="${me}" autocomplete="nickname"></label>
      <p class="meta">By joining you agree that members of this group see this name and your study minutes. Leave whenever you like.</p>
      <div class="form-actions"><button class="btn">Join the group</button> <a href="/groups">Not now</a></div>
    </form>
  </div>`);
}

function group(ctx, { group: g, owner, period, rows, idle, invite, live = [] }) {
  const share = `https://wa.me/?text=${encodeURIComponent(`Join my study group "${g.name}" on Kwaai: ${invite}`)}`;
  const row = (r, i = 0) => html`<li class="board-row${r.you ? ' board-you' : ''}" style="--n:${Math.min(i, 20)}">
    <span class="board-rank">${r.rank ?? '–'}</span>
    <span class="board-name">${nameTag(r)}${r.you ? html` <span class="badge">You</span>` : ''}</span>
    <span class="board-time" ${r.minutes ? html`data-count="${r.minutes}"` : ''}>${r.minutes ? Study.hoursText(r.minutes) : 'No study yet'}</span>
    ${owner && !r.you ? html`<form method="post" action="/g/${g.code}/remove" class="inline board-report" data-confirm="Remove ${r.name} from the group?"><input type="hidden" name="user" value="${r.id}"><button class="link-btn">Remove</button></form>` : ''}
  </li>`;
  return layout({ ...ctx, title: g.name, here: '/study' }, html`
  <p class="crumbs"><a href="/groups">Study groups</a></p>
  <h1 class="page-title">${g.name}</h1>
  ${live.length ? html`<section class="card panel group-live" aria-labelledby="live-head">
    <h2 id="live-head"><i class="live-dot" aria-hidden="true"></i>Studying now</h2>
    <ul class="plain">${live.map((s) => html`<li><strong>${s.name}</strong>${s.you ? ' (you)' : ''} · ${s.course ? html`<a class="code" href="/courses/${s.course}">${s.course}</a>` : 'general study'} · ${Study.hoursText(s.minutes)} in</li>`)}</ul>
    <p class="meta"><a href="/study">Start a timer</a> and join them.</p>
  </section>` : ''}
  <div class="toggle" role="group" aria-label="Period">${Object.entries(Study.PERIODS).map(([k, label]) => html`<a href="/g/${g.code}?period=${k}" class="${k === period ? 'on' : ''}" ${k === period ? html`aria-current="page"` : ''}>${label}</a>`)}</div>
  <ol class="board card">${rows.map(row)}${idle.map(row)}</ol>
  <section class="card panel group-invite" aria-labelledby="invite-head">
    <h2 id="invite-head">Invite people</h2>
    <p>Code <strong class="code-big">${g.code}</strong></p>
    <label>Invite link <input type="text" readonly value="${invite}" class="cal-link"></label>
    <p><a class="btn btn-small" href="${share}" target="_blank" rel="noopener">Share on WhatsApp</a></p>
  </section>
  <div class="form-actions">
    <a class="btn btn-quiet" href="/study">Start studying</a>
    <form method="post" action="/g/${g.code}/leave" class="inline" data-confirm="Leave ${g.name}?"><button class="btn btn-quiet">Leave the group</button></form>
    ${owner ? html`<form method="post" action="/g/${g.code}/delete" class="inline" data-confirm="Delete ${g.name} for everyone? This can't be undone."><button class="btn btn-danger">Delete the group</button></form>` : ''}
  </div>
  <p class="fine">Minutes come from the study timer, with the same rules as the leaderboards.${owner ? ' You started this group, so you can remove members or delete it. If you leave, the longest-standing member takes over.' : ''}</p>`);
}

// ---------- recap and Wrapped ----------
const rankText = (ranks, uniShort) => (ranks?.uni ? [`${ordinal(ranks.uni)} at ${uniShort}`, ranks.faculty ? `${ordinal(ranks.faculty)} in ${ranks.facultyName}` : null].filter(Boolean).join(' and ') : '');

function weekRecapCard(r, uniShort) {
  const top = r.courses[0];
  return html`<div class="study-recap">
    <h3>Last week <span class="meta">${dayLabel(r.from)} to ${dayLabel(r.to)}</span></h3>
    <p><strong>${Study.hoursText(r.minutes)}</strong>${r.minutes ? ` over ${plural(r.days, 'day')}` : ''}${r.change !== null ? html`, ${r.change >= 0 ? `up ${r.change}%` : `down ${-r.change}%`} on the week before` : ''}.</p>
    ${top ? html`<p class="meta">Most time on ${top.code || 'general study'} (${Study.hoursText(top.minutes)}). Best day: ${dayLabel(r.bestDay.day)}, ${Study.hoursText(r.bestDay.minutes)}.${r.ranks?.uni ? ` You came ${rankText(r.ranks, uniShort)}.` : ''}</p>` : ''}
    <p class="meta"><a href="/study/wrapped">Your semester so far, on one card</a></p>
  </div>`;
}

const SEMESTER_NAME = { s1: 'Semester 1', s2: 'Semester 2' };
function wrapped(ctx, { sem, w, ranks, season = null, others }) {
  const title = `${SEMESTER_NAME[sem.term]} ${sem.year}${sem.running ? ' so far' : ''}`;
  return layout({ ...ctx, title: `Your ${title}`, here: '/study' }, html`
  <div class="wrapped-page">
    <article class="wrapped-card" aria-labelledby="wrapped-title">
      <p class="wrapped-kicker">kwaai · ${ctx.uni.short}</p>
      <h1 id="wrapped-title">${title}</h1>
      ${w.minutes ? html`
      <p class="wrapped-big" data-count="${w.minutes}" data-unit="hours">${Math.round(w.minutes / 6) / 10} h</p>
      <p class="wrapped-sub">of timed study</p>
      <dl class="wrapped-stats">
        <div><dt>Days studied</dt><dd>${w.days}</dd></div>
        <div><dt>Longest streak</dt><dd>${plural(w.longest, 'day')}</dd></div>
        <div><dt>Best day</dt><dd>${Study.hoursText(w.bestDay.minutes)}</dd></div>
      </dl>
      ${season?.tier ? html`<p class="wrapped-season">${emblem(season, 'lg')}<span><small>Season rank</small>${rankChip(season)}</span></p>` : ''}
      ${w.courses.length ? html`<h2>Most time on</h2>
      <ol class="wrapped-courses">${w.courses.map((c) => html`<li><span>${c.code ? html`<b>${c.code}</b> ${c.title}` : 'General study'}</span><span>${Study.hoursText(c.minutes)}</span></li>`)}</ol>` : ''}
      ${ranks?.uni ? html`<p class="wrapped-rank">${rankText(ranks, ctx.uni.short)}</p>` : ''}`
      : html`<p class="wrapped-sub">No timed study yet this semester. <a href="/study">Start a timer</a> and this card fills itself in.</p>`}
      <p class="wrapped-foot">${dayLabel(sem.start)} to ${dayLabel(sem.to)} · kwaai</p>
    </article>
    <div class="wrapped-actions">
      ${w.minutes ? html`<button class="btn" type="button" data-share hidden data-share-text="${`I timed ${Math.round(w.minutes / 60)} hours of study in ${title} on Kwaai.`}" data-share-url="${ctx.site.origin}/study">Share</button>` : ''}
      <p class="meta">Take a screenshot for your story. The card shows only what's on it: no email, and your name only if you add it.</p>
      ${others.length > 1 ? html`<p class="meta">Other semesters: ${others.map((s, i) => html`${i ? ' · ' : ''}<a href="/study/wrapped?year=${s.year}&term=${s.term}">${SEMESTER_NAME[s.term]} ${s.year}</a>`)}</p>` : ''}
      <p class="meta"><a href="/study">Back to Study</a></p>
    </div>
  </div>`);
}

// the signed-in dashboard: totals, a year of days as a heatmap (with the same days as a list), and this week by course
const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
function studyBoard(b, uniShort) {
  const monthOf = (w) => w.find(Boolean).day.slice(0, 7);
  const monthName = (ym) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-ZA', { month: 'short', timeZone: 'UTC' });
  const courseText = (courses) => Object.entries(courses).filter(([, m]) => m > 0).sort((x, y) => y[1] - x[1]).map(([c, m]) => `${c || 'General study'} ${Study.hoursText(m)}`).join(', ');
  const studied = b.days.length;
  return html`
  <section class="card panel study-board" aria-labelledby="study-board">
    <h2 id="study-board">Your study</h2>
    ${b.recap ? weekRecapCard(b.recap, uniShort) : ''}
    <dl class="study-stats">
      <div><dt>Today</dt><dd data-count="${b.summary.today}">${Study.hoursText(b.summary.today)}</dd></div>
      <div><dt>This week</dt><dd data-count="${b.summary.week}">${Study.hoursText(b.summary.week)}</dd></div>
      <div><dt>This month</dt><dd data-count="${b.summary.month}">${Study.hoursText(b.summary.month)}</dd></div>
      <div><dt>Streak</dt><dd>${streakBadge(b.streak)}</dd></div>
    </dl>
    <p class="study-streak">${streakNote(b.streak)} A day counts from ${Study.STREAK_MIN} minutes. Vacations pause the streak, so missing a vacation day never ends it.</p>
    <p class="meta"><a href="/study/leaderboards">See the leaderboards</a> for UCT and your faculty, or <a href="/groups">your study groups</a>.</p>
    ${b.dayDetail ? html`<div class="study-day" id="day">
      <h3>${dayLabel(b.dayDetail.day)}: ${Study.hoursText(b.dayDetail.minutes)}</h3>
      ${b.dayDetail.minutes ? html`<ul class="plain">${Object.entries(b.dayDetail.courses).filter(([, m]) => m > 0).sort((x, y) => y[1] - x[1]).map(([c, m]) => html`<li>${c ? html`<a class="code" href="/courses/${c}">${c}</a>` : 'General study'} · ${Study.hoursText(m)}</li>`)}</ul>` : html`<p class="meta">No study logged that day.</p>`}
    </div>` : ''}
    <h3 class="label">The last 12 months</h3>
    <div class="heatmap-scroll" data-heatmap>
      <div class="heatmap-months" aria-hidden="true">${b.weeks.map((w, i) => html`<span>${i && monthOf(w) === monthOf(b.weeks[i - 1]) ? '' : monthName(monthOf(w))}</span>`)}</div>
      <div class="heatmap" data-reveal role="img" aria-label="${studied ? `Study time per day for the last 12 months: ${studied} ${studied === 1 ? 'day' : 'days'} with study. The list below has every day.` : 'Study time per day for the last 12 months. No study logged yet.'}">
        ${b.weeks.map((w) => w.map((d) => (d
          ? html`<a class="h${d.level}${d.day === b.today ? ' h-today' : ''}" href="/study?day=${d.day}#day" tabindex="-1" title="${dayLabel(d.day)}: ${d.minutes ? Study.hoursText(d.minutes) : 'no study'}"></a>`
          : html`<span class="h-none"></span>`)))}
      </div>
    </div>
    <ul class="heatmap-legend">${Study.LEVELS.map(([, label], i) => html`<li><i class="h${i}" aria-hidden="true"></i>${label}</li>`)}</ul>
    ${studied ? html`<details class="study-days">
      <summary>Every day you studied, as a list</summary>
      <table>
        <thead><tr><th scope="col">Day</th><th scope="col">Time</th><th scope="col">Courses</th></tr></thead>
        <tbody>${b.days.map((d) => html`<tr><td><a href="/study?day=${d.day}#day">${dayLabel(d.day)} ${d.day.slice(0, 4)}</a></td><td>${Study.hoursText(d.minutes)}</td><td>${courseText(d.courses)}</td></tr>`)}</tbody>
      </table>
    </details>` : html`<p class="meta">Your first session shows up here. A day turns darker the longer you study.</p>`}
  </section>
  <section class="card panel study-board" aria-labelledby="study-goals">
    <h2 id="study-goals">This week by course</h2>
    ${b.goals.length ? html`<ul class="plain study-goals">${b.goals.map((g) => html`<li>
      <span><a class="code" href="/courses/${g.code}">${g.code}</a> ${g.title}</span>
      ${g.goal ? html`<span class="goal-track" aria-hidden="true"><i style="width:${Math.min(100, Math.round((g.minutes / (g.goal * 60)) * 100))}%"></i></span>` : ''}
      <span class="meta">${Study.hoursText(g.minutes)}${g.goal ? ` of about ${g.goal} h` : ''}</span>
    </li>`)}</ul>
    <p class="fine">"About 11 h" is the course's credits turned into hours: one credit is 10 hours of work, spread over the semester's teaching weeks. Lectures, tuts and pracs count toward it, and the timer only sees the time you log, so treat it as a guide.</p>`
      : html`<p class="meta"><a href="/plan">Add your courses to the planner</a> to see each one's hours this week.</p>`}
    ${b.general ? html`<p class="meta">Plus ${Study.hoursText(b.general)} of general study.</p>` : ''}
  </section>`;
}

function universities(ctx, { universities: list, liveCourses }) {
  return layout({ ...ctx, title: 'Universities', here: '/universities', path: '/universities' }, html`
  <h1 class="page-title">Universities</h1>
  <p class="lede small">Kwaai started at UCT. More South African universities are next.</p>
  <ul class="uni-list">
    ${list.map((u) => html`<li style="--uni:${u.accent};--uni-soft:${u.soft}">
      <span class="uni-dot" aria-hidden="true"></span>
      <div><strong>${u.name}</strong><span class="meta">${u.city}</span></div>
      ${u.live ? html`<a class="btn btn-small" href="/courses">Browse ${plural(liveCourses, 'course')}</a>` : html`<span class="status">Coming soon</span>`}
    </li>`)}
  </ul>
  <p class="fine">The colour next to each university is our own pick, chosen to echo the campus. Kwaai isn't affiliated with any of these universities.</p>`);
}

function rules(ctx) {
  return layout({ ...ctx, title: 'House rules' }, html`
  <article class="prose">
  <h1 class="page-title">House rules</h1>
  <p class="lede small">Kwaai exists to help students choose courses and prepare for them. Criticising a course is fine. Attacking a person isn't.</p>

  <h2><span aria-hidden="true">✅</span> Do</h2>
  <ul>
    <li>Rate the <strong>teaching, the course and the assessments</strong> from your own experience.</li>
    <li>Be specific and useful. "Tutorials explain far more than lectures" helps the next person. "Worst lecturer ever" doesn't.</li>
    <li>Give an honest opinion. Opinions are allowed to be negative.</li>
  </ul>

  <h2><span aria-hidden="true">🚫</span> Don't</h2>
  <ul>
    <li><strong>No allegations.</strong> Don't accuse anyone of harassment, discrimination, misconduct or a crime here. If something serious happened, report it to UCT's Office for Inclusivity &amp; Change, the Ombud or SAPS. They can act on it. A review site can't.</li>
    <li><strong>No personal attacks.</strong> Leave out looks, accent, age, family, religion, identity and personal life.</li>
    <li><strong>No private information.</strong> No phone numbers, emails, addresses or students' names.</li>
    <li><strong>No fake reviews</strong> or reviews of courses you didn't take.</li>
    <li><strong>No exam leaks</strong> or answers to assessments that are still running.</li>
  </ul>

  <h2 id="moderation"><span aria-hidden="true">🛡️</span> How moderation works</h2>
  <ol>
    <li>Every comment is screened automatically. Contact details and links are blocked. Comments that look like allegations, insults or remarks about identity or personal life wait for a moderator before they appear.</li>
    <li>Every review has a <strong><span aria-hidden="true">⚑</span> Report</strong> button. Reports of false claims, private information or discrimination <strong>hide the review immediately</strong>. Other reports hide it after ${HIDE_AFTER_REPORTS} reports.</li>
    <li>A moderator then either restores the review or removes it for good. We aim to act within <strong>48 hours</strong>. Every decision is logged.</li>
    <li>Students who repeatedly break the rules are banned.</li>
  </ol>

  <h2 id="takedown">📮 Are you the person a review is about?</h2>
  <p>Use the <a href="/takedown">removal request form</a>, or the "Request removal" link on any review. You don't need an account, and a moderator replies within 48 hours. If you sign in with your @uct.ac.za staff email first, the review is hidden straight away while we look at it.</p>

  <h2 id="classes">🎓 Classes</h2>
  <ul>
    <li>Class names and announcements follow the same rules as reviews: no attacks, no allegations, no private information.</li>
    <li>Any member can report an announcement. After ${HIDE_AFTER_REPORTS} members report it, it's hidden until a moderator looks.</li>
    <li>Check in only for yourself, and only when you're in the session. Lecturers and tutors see when one phone checks in for two people.</li>
  </ul>

  <h2 id="privacy"><span aria-hidden="true">🔒</span> Privacy</h2>
  <p>Your email is never shown next to your reviews. You can delete your reviews or your whole account from <a href="/account">My reviews</a>. In a class, the lecturer and tutors see your student number, attendance and your study time for that course; the join screen shows exactly what before you join. The privacy notice has the full details, including exactly <a href="/privacy#anonymity">who could find out who wrote a review</a>.</p>
  </article>`);
}

function about(ctx, { courses }) {
  return layout({ ...ctx, title: 'About Kwaai', path: '/about', description: 'Kwaai is a course review and semester planning site for South African university students, made by two UCT students.' }, html`
  <article class="prose">
  <h1 class="page-title">About Kwaai</h1>
  <p class="lede small">Kwaai is a course review and semester planning site for South African university students. It starts at UCT.</p>

  <h2>Who we are</h2>
  <p>We're two students at the University of Cape Town, both still studying. <a href="https://ubayd.me">Ubayd Hattas</a> studies computer science, data science and statistics. <a href="https://jaswin.me">Jaswin Chinthala</a> studies electrical engineering. We build and run Kwaai ourselves, outside our degrees.</p>

  <h2>Why we built it</h2>
  <p>Choosing courses at a South African university means reading a handbook of several hundred pages, checking entry requirements, guessing at the workload and hoping your lectures don't clash, with little information from the students who took the course before you. Ubayd went looking for a South African tool that helped and couldn't find one, so he told Jaswin and we decided to build it. Sites like RateMyProfessors exist in the United States; Kwaai is different: it rates courses rather than ranking people, only verified students can write, and staff can ask for a review to be removed.</p>
  <p>Rating lecturers was only the starting point. Picking courses at a South African university means reading a handbook of several hundred pages, checking entry requirements, guessing at the workload and hoping your lectures don't clash. We wanted one place that does that work for you.</p>

  <h2>What you can do here</h2>
  <ul>
    <li><strong>Kwaai or nah:</strong> a one-tap vote on a course you've done, plus a one-line tip for next year's class.</li>
    <li><strong>Full reviews</strong> of the teaching, the exams, the workload and how hard it was, for one lecturer in one year.</li>
    <li><strong>The <a href="/plan">semester planner</a></strong>, which reads UCT's 2026 handbooks: lecture clashes, entry requirements, how much rides on the exam, DP rules, whether your credits are under or over the load, and what your major still needs.</li>
    <li><strong>Every course in the 2026 handbooks</strong>, ${plural(courses, 'course')} so far, with what the handbook says about each one.</li>
  </ul>

  <h2>How we keep it fair</h2>
  <p>Only students with a @myuct.ac.za address can post, and only one review per course, lecturer and year. Reviews are anonymous to readers. Comments are screened before they go up, anyone can report a review, and lecturers can ask for a review to be taken down through the <a href="/takedown">removal request form</a>. The <a href="/rules">house rules</a> say what isn't allowed.</p>

  <h2>Not affiliated with UCT</h2>
  <p>Kwaai isn't affiliated with, endorsed by or run by UCT or any other university. Course details come from UCT's public 2026 handbooks and can change, so check the official timetable before you register. See the <a href="/privacy">privacy notice</a> for how we handle your information.</p>
  </article>`);
}

function privacy(ctx) {
  const { operator, informationOfficer, contactEmail } = ctx.site;
  const contact = contactEmail ? html`<a href="mailto:${contactEmail}">${contactEmail}</a>` : html`the <a href="/takedown">contact form</a>`;
  return layout({ ...ctx, title: 'Privacy notice' }, html`
  <article class="prose">
  <h1 class="page-title">Privacy notice</h1>
  <p class="lede small">How Kwaai handles personal information under South Africa's Protection of Personal Information Act (POPIA).</p>

  <h2>Who is responsible</h2>
  <p>Kwaai is run by ${operator}, two students at the University of Cape Town (see <a href="/about">About us</a>). It is not run by or affiliated with any university, including UCT. ${operator} are the responsible party. The information officer is ${informationOfficer}, reachable at ${contact}.</p>

  <h2>What we collect, and why</h2>
  <ul>
    <li><strong>Your UCT email</strong> (@myuct.ac.za for students, @uct.ac.za for staff), to check you're at UCT, send sign-in codes and links, and enforce bans. It is never shown publicly. We also record when you confirmed you're 18 or older and agreed to the terms.</li>
    <li><strong>Your reviews and votes</strong> (ratings, tags, comment, kwaai-or-nah vote, tip, course, lecturer, year). They are published without your name or email.</li>
    <li><strong>Cookies</strong> that are strictly necessary: one to keep you signed in, one to protect forms against forgery (CSRF), a short-lived one for on-screen messages, one that remembers your semester plan for 180 days, one that remembers your calendar link (if you make one) for 2 years, and, if you check in to a class, a random device id kept for a year (see Classes below). The plan cookie holds the course codes you added and, if you filled them in, your faculty, majors, year of study and the courses you've passed. That information stays on your device and in the plan's link. We don't store it on our server. No advertising or tracking cookies.</li>
    <li><strong>Course details you add</strong> (a class time, a week's topic, a test date). They're shown with a count of how many students agree, never with your name or email, and they're deleted with your account.</li>
    <li><strong>Marks you type on <a href="/marks">Marks and DP</a></strong> stay in your browser on your device. We never receive them. If you use the page without JavaScript, the numbers are sent once to work out the answer and aren't stored or logged.</li>
    <li><strong>Your study sessions</strong>, if you use the <a href="/study">study timer</a> while signed in: the course, the day, when you started, the length you picked and the minutes that counted. You see them on the Study page and in your data download. They're deleted with your account. If you're in a class, its lecturer and tutors see the minutes you time for that class's course (see Classes below). While your timer runs you're counted, without your name, in "students studying now" figures; a course page shows its figure only when 3 or more students are studying it. Signed out, the timer runs on your device and sends us nothing.</li>
    <li><strong>Your flashcards</strong>, if you make any on the <a href="/cards">Flashcards</a> page: the front and back text you type, the course you tag, and when each is next due. They are private to you: no lecturer, classmate or moderator sees them. They're in your data download and deleted with your account, and you can delete a card at any time.</li>
    <li><strong>A leaderboard profile</strong>, only if you tick "Put me on the leaderboards" in <a href="/account/profile">leaderboard settings</a>: a display name (or none, if you appear anonymously), and the faculty, major and year you choose to give, with the date you joined. Other signed-in students at your university then see that name or an anonymous label like "2nd-year Computer Science student", next to your study minutes for the day, week and month. Students can report a name; reports record who reported which student, and a moderator sees the name and the report count. Untick the box to leave: your profile is deleted straight away and you disappear from the boards. Your email is never shown.</li>
    <li><strong>Study groups</strong> you start or join: the group's name, its invite code, who started it, and the name you chose to be called in it. Members of a group see each other's group names and study minutes, and while your timer runs they see that you're studying, which course and for how long; people outside it see only the group's name and size when they open the invite link. Leave a group at any time; a group is deleted when its last member leaves or its owner deletes it.</li>
    <li><strong>A calendar link</strong>, only if you make one on <a href="/week">Your week</a>: your course codes and timetable choices, stored under a random address so your calendar app can fetch them. No name, email or "about you" answers. Delete it there at any time; links nobody has used for 12 months are deleted automatically.</li>
    <li><strong>Classes you join</strong> with a lecturer's class code. Before you join, the join screen shows what's shared, and joining is your consent. The class's lecturer and tutors see your student number (the part of your myuct address before the @), the name you give (or the name on their class list), the minutes you time for that course on the study timer and how many days you studied in the last 14, your tut and prac attendance, your DP status worked out from it, and warnings like "missed the last two sessions" or "can't reach DP" that help them check in on students. They don't see your study time for other courses, or your marks, reviews, votes or tips. Classmates see your name, or "Anonymous" if you choose that, and your minutes for that course; never your student number. You see your own attendance and DP warnings on the class page and on Today. Leave a class at any time. Leaving, or being removed by the lecturer, takes you off the class, but attendance already recorded for you stays stored under your student number: it still shows on the register if you're on the lecturer's own class list, or if you join again. It's deleted when the class is deleted or when you delete your account (apart from marks on a lecturer's own list, see How long we keep it). A class rep, a student the lecturer picks, can post announcements and dates but sees only what other classmates see.</li>
    <li><strong>Attendance.</strong> When you check in by scanning a tutor's QR code we record the session, the time, and a random id stored in a cookie on your phone, so the register can flag one phone checking in for two people. A tutor or lecturer can also mark you present, late, excused or absent by student number.</li>
    <li><strong>Class lists from lecturers.</strong> A lecturer can paste their official class list: student numbers, names, and tut and prac groups. This covers students who don't use Kwaai, so attendance and DP can be kept for the whole class. The lecturer gives us this list for their teaching, and only that class's lecturer and tutors see it.</li>
    <li><strong>Class announcements, dates and pulse checks.</strong> Announcements show the poster's name and role, and we record who has read or reported each one. Test and assignment dates show to everyone with the course in their plan. Pulse-check answers are anonymous to everyone, the lecturer included: we keep only a count for each option, and that you answered, never what you chose.</li>
    <li><strong>Staff accounts.</strong> Lecturers and tutors sign in with their @uct.ac.za email. We store the classes they run, the name they use in each, and what they post. Staff can read reviews but can't post them.</li>
    <li><strong>Downloads.</strong> A class's lecturer and tutors can download its class list with study progress and warnings, its attendance register, and a grade file for Amathuba, as spreadsheet (CSV) files. Once downloaded, the file is held by the lecturer under UCT's own rules for student information, not by Kwaai.</li>
    <li><strong>Your IP address</strong>, held briefly in memory to limit abuse (for example, too many sign-in attempts). It isn't written to our database.</li>
    <li><strong>Removal requests:</strong> the name, email and details you give us, used only to deal with that request.</li>
    <li><strong>Lecturers' names and job titles</strong> come from UCT's public 2026 handbooks: the convener of each course and each department's staff list. A lecturer is shown with a course only when the handbook names them as its convener or a student picks them in a review.</li>
  </ul>
  <p>We process this information with your consent when you sign up, and for our legitimate interest, and our users', in running a fair course-review service (POPIA section 11(1)(f)). Class attendance and class lists are processed for the lecturer's teaching of that course.</p>
  <p><strong>Kwaai is for students aged 18 and older.</strong> POPIA needs a parent's or guardian's consent to process a child's information, so you can't create an account if you're under 18. If we learn an account belongs to someone under 18, we delete it.</p>

  <h2>Who else sees it</h2>
  <ul>
    <li>Moderators (currently the two of us), who see hidden reviews, reports and removal requests, class announcements that members have reported, and reported leaderboard names. The moderation page doesn't show who wrote a review. As the people who run Kwaai, the two of us can also see anything in its database and backups, class records included. See <a href="#anonymity">how anonymous your reviews are</a>.</li>
    <li>The lecturer and tutors of each class you join, as set out under Classes above.</li>
    <li>Our email provider, Brevo (a French company), which sends sign-in emails. It receives your email address and processes it in the EU under the GDPR and its own data-processing terms.</li>
    <li>Our hosting provider, Fly.io (a US company), which runs the site and its database on its servers in Johannesburg. Fly.io processes it under its own data-protection terms, and as a US company it may access it from outside South Africa to run the service; we rely on POPIA section 72 for that because we need it to run the service you signed up for.</li>
  </ul>
  <p>We never sell personal information and never share it with UCT unless a court or the law requires us to.</p>

  <h2 id="anonymity">How anonymous your reviews are</h2>
  <ul>
    <li>Other students, lecturers and UCT never see who wrote a review, vote or tip. A review shows "a UCT student" and the month it was posted, never your name or email.</li>
    <li>Our database does record which account wrote each review. We need that to allow one review per course, lecturer and year, to let you see and delete your own, and to ban people who break the rules. It means the two of us, as the people who run Kwaai, could find out who wrote a review by looking in the database or a backup. We don't, and nothing on the site shows it.</li>
    <li>We would only hand that information to anyone if the law requires us to, for example under a court order.</li>
    <li>So, to be plain about it: Kwaai is pseudonymous to the public, not anonymous to us. If we ever change how this is stored, we'll say so here first.</li>
  </ul>

  <h2>How long we keep it</h2>
  <ul>
    <li>Your account, reviews and votes stay until you delete them.</li>
    <li>Sign-in links expire after 15 minutes and sessions after 30 days. Both are then deleted.</li>
    <li>Reviews and tips removed by moderators, handled removal requests and the moderators' action log are deleted after 12 months.</li>
    <li>If you delete a review with an open report or removal request, or delete your account while a review of yours has one or after a moderator removed a review or tip of yours, we keep a scrambled code made from your email and that course for 12 months. While we have it, a moderator checks any review or tip you post on that course before it shows. The code doesn't contain your email, the course or what you wrote.</li>
    <li>A class list a lecturer pasted is deleted by 31 January of the year after the class. The rest of a class (its sessions, attendance, announcements, dates and pulse counts) stays until the lecturer deletes the class or their account.</li>
    <li>Deleting your account removes you from your classes and from class lists you joined, and deletes your attendance marks. If a lecturer's own pasted list includes you, that row and your attendance in that class stay on the lecturer's register, no longer linked to your account, because a missing mark would count as an absence against your DP.</li>
    <li>Database backups are kept for 30 days, so something you delete can stay in a backup for up to 30 days before it's gone for good.</li>
  </ul>

  <h2>Your rights</h2>
  <ul>
    <li>See or delete your reviews (one a moderator removed goes only with your account, or after 12 months), download everything we hold about you, or delete your whole account, at <a href="/account">My reviews</a>.</li>
    <li>Ask what information we hold about you, ask for corrections, or object to processing, via ${contact}.</li>
    <li>Lecturers can object to a review through the <a href="/takedown">removal request form</a>.</li>
    <li>If a lecturer put you on a class list and you don't use Kwaai, you can still ask us what we hold about you, or ask for a correction, via ${contact}.</li>
    <li>If you're unhappy with how we've handled your information, you can complain to the <a href="https://inforegulator.org.za" rel="noopener">Information Regulator</a>.</li>
  </ul>
  </article>`);
}

function terms(ctx) {
  return layout({ ...ctx, title: 'Terms of use' }, html`
  <article class="prose">
  <h1 class="page-title">Terms of use</h1>
  <p class="lede small">The short version: be honest, be fair, and remember these are students' opinions.</p>
  <ol>
    <li><strong>Unofficial.</strong> Kwaai is an independent student project. It is not affiliated with, endorsed by or run by any university, including the University of Cape Town. Course information comes from UCT's public handbooks and may be out of date.</li>
    <li><strong>Who can sign in.</strong> Students need a current @myuct.ac.za email; only students can post reviews and votes. UCT staff sign in with a @uct.ac.za email to read reviews and run classes. One account per person. Don't share your sign-in link or code.</li>
    <li><strong>Your reviews.</strong> You're responsible for what you post. It must be your honest opinion of a course you took, and it must follow the <a href="/rules">house rules</a>. Don't post allegations, private information, or anything defamatory, discriminatory or harassing.</li>
    <li><strong>Permission to show your review.</strong> By posting, you let Kwaai display your review on this site. You can delete it at any time, unless a moderator has already removed it.</li>
    <li><strong>Moderation.</strong> We may hide or remove any review, and suspend any account, that breaks these terms or the house rules, or that we reasonably think could harm someone. Reviews may be hidden while a report or removal request is looked at.</li>
    <li><strong>Classes (for staff).</strong> Only create a class for a course you teach, and only add tutors who teach it. Use class lists, attendance, progress and downloads only to teach and administer that course, keep downloaded files safe, and follow UCT's rules on student information. Don't add anyone to a class list who isn't in the class. We may delete a class that breaks these terms.</li>
    <li><strong>Classes (for students).</strong> Check in only for yourself, at sessions you attend. Checking in for someone else, or sharing the QR code with people who aren't there, is against these terms and the lecturer will see it on the register. If you're a class rep, post only accurate announcements and dates about that class.</li>
    <li><strong>Flashcards.</strong> Your flashcards are private notes for your own study. Don't put in anything you aren't allowed to keep, such as exam papers or material a lecturer has told students not to copy. We may delete a card or account that's misused.</li>
    <li><strong>Opinions, not facts.</strong> Reviews are the personal opinions of individual students, not statements by Kwaai. Ratings are averages of those opinions.</li>
    <li><strong>No guarantees.</strong> The site is provided as is, for free. We don't guarantee it will always be available or accurate, and to the extent the law allows we're not liable for decisions you make using it.</li>
    <li><strong>Changes.</strong> We may update these terms. Material changes will be announced on the site.</li>
    <li><strong>Law.</strong> These terms are governed by South African law.</li>
  </ol>
  <p>Questions or complaints: use the <a href="/takedown">contact form</a>.</p>
  </article>`);
}

function account(ctx, { reviews, verdicts }) {
  const label = { published: ['Live', 'tone-good'], held: ['Waiting for a moderator', 'tone-mid'], removed: ['Removed by a moderator', 'tone-low'] };
  return layout({ ...ctx, title: 'My reviews' }, html`
  <h1 class="page-title">My reviews</h1>
  <p class="lede small">Signed in as <strong>${ctx.user.email}</strong>. Only you can see this page. Your email is never shown next to your reviews.</p>
  <p><a class="btn btn-small btn-quiet" href="/account/data" download>Download my data</a> <span class="meta">Everything Kwaai holds about you, as a JSON file.</span></p>
  <p><a class="btn btn-small btn-quiet" href="/account/profile">Leaderboard settings</a> <span class="meta">Join or leave the study leaderboards, and choose how you appear.</span></p>
  <h2 class="section-title">My votes</h2>
  ${verdicts.length ? html`<div class="my-reviews">${verdicts.map((v) => html`<div class="card mod-item">
    <div class="mod-meta"><a href="/courses/${v.course}"><span class="code">${v.course}</span></a> · ${v.year} · <strong>${v.lekker ? 'Kwaai' : 'Nah'}</strong> · <span class="status ${label[v.status][1]}">${label[v.status][0]}</span></div>
    ${v.tip ? html`<p>“${v.tip}”</p>` : ''}
    <form method="post" action="/verdicts/${v.id}/delete" class="inline" data-confirm="Delete this vote? This can't be undone."><input type="hidden" name="back" value="account"><button class="btn btn-small btn-quiet">Delete</button></form>
  </div>`)}</div>` : html`<p class="empty">No votes yet.</p>`}

  <h2 class="section-title">My full reviews</h2>
  ${reviews.length ? html`<div class="my-reviews">${reviews.map((r) => html`<div class="card mod-item">
    <div class="mod-meta"><a href="/courses/${r.course}"><span class="code">${r.course}</span></a> · ${r.lecturer_name || 'Lecturer not listed'} · ${r.year} · <span class="status ${label[r.status][1]}">${label[r.status][0]}</span></div>
    <p>${chip(r.overall)} ${r.body ? html`“${r.body}”` : html`<span class="muted">(rating only)</span>`}</p>
    ${r.status === 'removed' ? html`<p class="meta">It can't be deleted on its own. It goes with your account, or after 12 months.</p>` : html`<form method="post" action="/reviews/${r.id}/delete" class="inline" data-confirm="Delete this review? This can't be undone."><button class="btn btn-small btn-quiet">Delete</button></form>`}
  </div>`)}</div>` : html`<p class="empty">You haven't reviewed anything yet. <a href="/courses">Find a course</a>.</p>`}

  <h2 class="section-title">Delete my account</h2>
  <div class="card panel danger-zone">
    <p>This permanently deletes your account, your email address and <strong>all your votes, tips and reviews</strong>, your study history, and your class memberships and attendance. Attendance on a lecturer's own class list stays on their register, without your account. If a review of yours has an open report or removal request, or a moderator removed a review or tip of yours, we keep a scrambled code for 12 months, and if you come back a moderator checks any review or tip you post on that course in that time (see <a href="/privacy">Privacy</a>).</p>
    <form method="post" action="/account/delete" data-confirm="Delete your account with all your votes and reviews? This can't be undone."><button class="btn btn-danger">Delete my account</button></form>
  </div>`);
}

function login(ctx, { error, email = '', next = '/' } = {}) {
  return layout({ ...ctx, title: 'Sign in' }, html`
  <section class="narrow">
    <h1 class="page-title">Sign in with your UCT email</h1>
    <p class="lede small">We'll email a 6-digit code to your UCT address: <strong>@myuct.ac.za</strong> for students, <strong>@uct.ac.za</strong> for staff. No password, and nothing you post shows your name.</p>
    ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
    <form method="post" action="/login" class="card form">
      <input type="hidden" name="next" value="${next}">
      <label>UCT email
        <input type="email" name="email" value="${email}" required autocomplete="email" inputmode="email" placeholder="abcxyz001@myuct.ac.za" pattern="[A-Za-z0-9._%+\\-]+@(myuct\\.)?uct\\.ac\\.za">
      </label>
      <label class="check">
        <input type="checkbox" name="agree" value="1" required>
        <span>I'm 18 or older, and I agree to the <a href="/terms">terms of use</a>, the <a href="/rules">house rules</a> and the <a href="/privacy">privacy notice</a>.</span>
      </label>
      <button class="btn btn-big">Email me a code</button>
    </form>
  </section>`);
}

// the admin's test tools: buttons that write made-up study data for the admin's own account
function adminTools(ctx, { today, streak, days, minutes, rank = null, role = 'student', demo = {}, testStudents = [] }) {
  return layout({ ...ctx, title: 'Test tools', here: '/admin/tools' }, html`
  <h1 class="page-title">Test tools</h1>
  <p class="lede small">Made-up study data for trying the heatmap, streaks and leaderboards. It all belongs to test accounts, so students never see it. These tools only exist while <code>TEST_TOOLS=1</code> is set: turn it off before launch.</p>
  <p class="meta">Your account now: ${Study.hoursText(minutes)} over ${plural(days, 'day')} in the last year, a ${plural(streak.current, 'day')} streak${streak.todayDone ? ' (today counts)' : ''}. <a href="/study">Open Study</a></p>
  <div class="tool-grid">
    <form method="post" action="/admin/tools/streak" class="card panel study-form">
      <h2>Set a streak</h2>
      <label>Days in a row <input type="number" name="days" min="1" max="365" value="7" required></label>
      <label class="radio"><input type="radio" name="ends" value="today" checked> Ending today (today already counts)</label>
      <label class="radio"><input type="radio" name="ends" value="yesterday"> Ending yesterday (today still needs 30 minutes)</label>
      <p class="meta">Rebuilds your study from that run onwards. Try 7 or 30 to see a milestone.</p>
      <p class="meta">The celebration plays once a day per browser. <button type="button" class="link-btn" data-replay-celebration>Let it play again</button></p>
      <div class="form-actions"><button class="btn">Set the streak</button></div>
    </form>
    <form method="post" action="/admin/tools/study" class="card panel study-form">
      <h2>Add study time</h2>
      <label>Day <input type="date" name="day" value="${today}" max="${today}" required></label>
      <label>Course code <input type="text" name="course" placeholder="e.g. CSC1015F, or empty for general" autocapitalize="characters"></label>
      <label>Minutes <input type="number" name="minutes" min="1" max="${Study.DAY_CAP_MIN}" value="45" required></label>
      <div class="form-actions"><button class="btn">Add it</button></div>
    </form>
    <form method="post" action="/admin/tools/history" class="card panel study-form">
      <h2>Fill the heatmap</h2>
      <p class="meta">Adds about six months of made-up study, most days some, a few long ones.</p>
      <div class="form-actions"><button class="btn">Add six months</button></div>
    </form>
    <form method="post" action="/admin/tools/clear-mine" class="card panel study-form" data-confirm="Delete all of your own study data?">
      <h2>Start again</h2>
      <p class="meta">Deletes all of your own study sessions.</p>
      <div class="form-actions"><button class="btn btn-danger">Clear my study data</button></div>
    </form>
    <form method="post" action="/admin/tools/students" class="card panel study-form">
      <h2>Fill the leaderboards</h2>
      <p class="meta">15 test students with a month of study and older hours that put them at ranks from Bronze I to Kwaai, some named and some anonymous, across faculties. 8 join a "Test group" with you, and 4 are "studying now" for the next two hours. Running it again refreshes them.</p>
      <div class="form-actions"><button class="btn">Add test students</button></div>
    </form>
    <form method="post" action="/admin/tools/course-hours" class="card panel study-form">
      <h2>Course hours</h2>
      <label>Course code <input type="text" name="course" value="CSC1015F" required autocapitalize="characters"></label>
      <p class="meta">Six test students time this course for four weeks, so its page shows "Time it takes".</p>
      <div class="form-actions"><button class="btn">Add course hours</button></div>
    </form>
    <form method="post" action="/admin/tools/clear-all" class="card panel study-form" data-confirm="Delete every test student, test group and all test study data?">
      <h2>Clear all test data</h2>
      <p class="meta">Deletes the test students and everything they own, test groups, demo classes, and your own study data. Real students' data is never touched.</p>
      <div class="form-actions"><button class="btn btn-danger">Clear all test data</button></div>
    </form>
  </div>
  <h2 class="section-title" id="ranks">Ranks</h2>
  <p class="meta">${rank ? html`You're ${rankChip(rank.lifetime)} with ${Study.hoursText(rank.lifetime.minutes)} all time, and ${rankChip(rank.season)} this season.` : ''} Ranks come from timed study: lifetime hours never drop, the season starts again each semester.</p>
  <div class="tool-grid">
    <form method="post" action="/admin/tools/rank" class="card panel study-form">
      <h2>Set my rank</h2>
      <label>Lifetime rank <select name="step">${Ranks.LIFETIME.map((s, i) => html`<option value="${i}" ${i === 6 ? 'selected' : ''}>${Ranks.stepLabel(s)} (${s[2]} h)</option>`)}</select></label>
      <label class="radio"><input type="radio" name="under" value="0" checked> Exactly that rank</label>
      <label class="radio"><input type="radio" name="under" value="1"> 10 minutes short of it (time a short session to rank up)</label>
      <p class="meta">Adds the hours on days more than a year ago, so they count for your lifetime rank but not for the heatmap, this season or the boards. Your last year of study stays as it is.</p>
      <div class="form-actions"><button class="btn">Set my rank</button></div>
    </form>
    <form method="post" action="/admin/tools/rank-up" class="card panel study-form">
      <h2>Show a rank-up</h2>
      <label class="radio"><input type="radio" name="kind" value="step" checked> My current rank, as if I just reached it</label>
      <label class="radio"><input type="radio" name="kind" value="intro"> "Ranks are here", what students who already have hours see first</label>
      <p class="meta">Opens Study with the card and the confetti. It shows once, like for students.</p>
      <div class="form-actions"><button class="btn">Show it</button></div>
    </form>
    <form method="post" action="/admin/tools/quests" class="card panel study-form">
      <h2>Finish my quests</h2>
      <p class="meta">Adds study this week that ticks all three quests. Early in the week, some of it lands on days still to come. The next Study page says which quests just finished.</p>
      <div class="form-actions"><button class="btn">Finish this week's quests</button></div>
    </form>
    <form method="post" action="/admin/tools/quiet-week" class="card panel study-form" data-confirm="Delete your study from last week?">
      <h2>A quiet last week</h2>
      <p class="meta">Deletes your study from last week, so this week offers the comeback quest.</p>
      <div class="form-actions"><button class="btn">Empty last week</button></div>
    </form>
    <div class="card panel study-form">
      <h2>Rank gallery</h2>
      <p class="meta">Every emblem and chip on one page, to check them at phone and desktop width.</p>
      <div class="form-actions"><a class="btn" href="/admin/tools/ranks">Open the gallery</a></div>
    </div>
  </div>
  <h2 class="section-title" id="classes">Classes</h2>
  <p class="meta">Try both sides of a class with the 15 test students. Running a demo again rebuilds it from scratch. Clear all test data (above) removes the demo classes too.</p>
  <div class="tool-grid">
    <form method="post" action="/admin/tools/role" class="card panel study-form">
      <h2>Student or lecturer</h2>
      <p>You're viewing Kwaai as a <strong>${role === 'staff' ? 'lecturer (staff account)' : 'student'}</strong>.</p>
      <p class="meta">Lecturers can make classes but can't rate courses or join a class as a student.</p>
      <input type="hidden" name="role" value="${role === 'staff' ? 'student' : 'staff'}">
      <div class="form-actions"><button class="btn">${role === 'staff' ? 'Switch to student' : 'Switch to lecturer'}</button></div>
    </form>
    <form method="post" action="/admin/tools/demo-lecturer" class="card panel study-form">
      <h2>A class you run</h2>
      <p class="meta">CSC1015F with 14 test students (a few behind on study, two skipping tuts), a class rep, a tutor, 6 past tuts, 3 dates, 2 announcements and a pulse check. Switches you to lecturer.</p>
      ${demo.run ? html`<p><a href="/classes/${demo.run.id}">Open the dashboard</a> · <a href="/c/${demo.run.code}">Class page</a></p>` : ''}
      <div class="form-actions"><button class="btn">${demo.run ? 'Rebuild it' : 'Make the class'}</button></div>
    </form>
    <form method="post" action="/admin/tools/demo-student" class="card panel study-form">
      <h2>A class you're in</h2>
      <p class="meta">MAM1031F run by "Dr T Test", with you as a student: an unread announcement and a question on Today, a test date, and a tut that's open now.</p>
      ${demo.joined ? html`<p><a href="/c/${demo.joined.code}">Open the class page</a>${demo.checkIn ? html` · <a href="${demo.checkIn}">Check in to today's tut</a>` : ''}</p>` : ''}
      <div class="form-actions"><button class="btn">${demo.joined ? 'Rebuild it' : 'Join the class'}</button></div>
    </form>
    <form method="post" action="/admin/tools/become" class="card panel study-form" data-confirm="Sign in as this test student? To come back you sign in as admin again with your password.">
      <h2>Be a test student</h2>
      <p class="meta">Sign in on your phone as a test student and scan the attendance QR from your laptop, or see the class as they do. You'll need the admin password to come back.</p>
      <label>Test student <select name="student">${testStudents.map((s) => html`<option value="${s.i}">${s.number} · ${s.name}</option>`)}</select></label>
      <div class="form-actions"><button class="btn btn-quiet">Sign in as them</button></div>
    </form>
  </div>`);
}

function adminLogin(ctx, { error } = {}) {
  return layout({ ...ctx, title: 'Admin sign-in' }, html`
  <section class="narrow">
    <h1 class="page-title">Admin sign-in</h1>
    <p class="lede small">For the Kwaai team. Students sign in with their <a href="/login">university email</a>.</p>
    ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
    <form method="post" action="/admin/login" class="card form">
      <label>Username <input type="text" name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>
      <label>Password <input type="password" name="password" required autocomplete="current-password"></label>
      <button class="btn btn-big">Sign in</button>
    </form>
  </section>`);
}

function checkEmail(ctx, { email, devLink, devCode, error }) {
  return layout({ ...ctx, title: 'Enter your code' }, html`
  <section class="narrow">
    <h1 class="page-title">Check your inbox</h1>
    <p class="lede small">We sent a 6-digit code to <strong>${email}</strong>. Type it below, or tap the button in the email. Both expire in 15 minutes.</p>
    ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
    <form method="post" action="/login/code" class="card form">
      <input type="hidden" name="email" value="${email}">
      <label>Sign-in code
        <input class="code-input" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" placeholder="123456" autofocus>
      </label>
      <button class="btn btn-big">Sign in</button>
      <p class="fine">Nothing after a minute or two? Check your junk or "Other" folder for an email from Kwaai. <a href="/login">Send a new code</a></p>
    </form>
    ${devLink ? html`<div class="card dev"><p><span class="badge">Demo</span> Email isn't set up on this site, so here's what the email would say. Code: <strong>${devCode}</strong></p><a class="btn" href="${devLink}">Open the sign-in link</a></div>` : ''}
  </section>`);
}

function confirmSignIn(ctx, { email, token }) {
  return layout({ ...ctx, title: 'Sign in' }, html`
  <section class="narrow">
    <h1 class="page-title">Sign in to Kwaai</h1>
    <p class="lede small">You're signing in as <strong>${email}</strong>.</p>
    <form method="post" action="/auth/${token}" class="card form">
      <button class="btn btn-big">Sign in</button>
      <p class="fine">Didn't ask to sign in? Close this page and nothing happens.</p>
    </form>
  </section>`);
}

function takedown(ctx, { review, error, values = {} }) {
  const v = (k) => values[k] ?? '';
  return layout({ ...ctx, title: 'Request removal' }, html`
  <section class="narrow">
    <h1 class="page-title">Request a review's removal</h1>
    <p class="lede small">For lecturers, staff or anyone a review is about. No account needed: a moderator reads every request and replies by email within 48 hours. Requests from signed-in staff hide the review at once.</p>
    <p class="meta">${ctx.user?.role === 'staff'
      ? "You're signed in with a UCT staff email, so a review you name here is usually hidden straight away while a moderator looks at it. One a moderator has already checked stays up until they look again."
      : html`UCT staff: <a href="/login?next=${encodeURIComponent('/takedown' + (review ? `?review=${review.id}` : ''))}">sign in with your @uct.ac.za email</a> first and a review you name is usually hidden straight away while a moderator looks at it. Without signing in, it stays up until then.`}</p>
    ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
    ${review ? html`<div class="card quote"><p class="meta">Review #${review.id} on ${review.course}</p>${review.status !== 'published'
      // a hidden review stays hidden here too: anyone can open this page, so only a live review is quoted
      ? html`<p class="muted">This review is hidden while a moderator looks at it.</p>`
      : review.body ? html`<p>“${review.body}”</p>` : html`<p class="muted">(rating only, no comment)</p>`}</div>` : ''}
    <form method="post" action="/takedown" class="card form">
      ${review ? html`<input type="hidden" name="review_id" value="${review.id}">` : html`<label>Link to the review or its number <span class="hint">Optional</span><input name="review_ref" value="${v('review_ref')}" placeholder="e.g. 42 or https://…/courses/MEC2047F#review-42"></label>`}
      <div class="form-row two">
        <label>Your name<input name="name" value="${v('name')}" required maxlength="100"></label>
        <label>Email we can reply to<input type="email" name="email" value="${values.email ?? ctx.user?.email ?? ''}" required maxlength="200"></label>
      </div>
      <label>You are…
        <select name="relation" required>
          ${['The lecturer or staff member it is about', 'Acting for the person it is about', 'A student', 'Someone else'].map((o) => html`<option ${v('relation') === o ? 'selected' : ''}>${o}</option>`)}
        </select>
      </label>
      <label>What's the problem?<textarea name="details" rows="4" required maxlength="2000">${v('details')}</textarea></label>
      <button class="btn btn-big">Send request</button>
      <p class="fine">We use these details only to deal with this request.</p>
    </form>
  </section>`);
}

// The demo's front page (DEMO_MODE=1): what Kwaai is, that the demo is made up, and one button per side.
function demoLanding(ctx) {
  return layout({ ...ctx, title: 'Try Kwaai', path: '/demo', description: 'A demo of Kwaai with made-up data: course ratings and a semester planner for students, tut registers and DP tracking for lecturers.' }, html`
  <section class="hero demo-hero">
    <div class="hero-main">
      <p class="eyebrow"><b>Demo</b> · made-up data</p>
      <h1>Find out if a course is <em class="hl">kwaai</em> before you register.</h1>
      <p class="lede">A student hub for UCT, built by two UCT students, Ubayd Hattas and Jaswin Chinthala: course ratings, workload scores and tips from students who took a course, and a planner that checks your semester against the handbook.</p>
    </div>
    <aside class="card demo-note">
      <p><strong>Everything here is made up:</strong> the courses, the lecturers, the students and the reviews. Nothing you do reaches a real person.</p>
      <p class="fine">Kwaai isn't run by or affiliated with UCT, and it hasn't launched yet.</p>
    </aside>
  </section>
  <h2 class="label">Pick a side to try</h2>
  <section class="paths" aria-label="Start the demo">
    <form method="post" action="/demo/student" class="card path">
      <span class="label">For students</span>
      <h2>Try it as a student</h2>
      <p>Browse ratings and tips, rate a course, plan a semester with clash and prerequisite checks, and start the study timer.</p>
      <button class="btn btn-big">Start as a student</button>
    </form>
    <form method="post" action="/demo/start" class="card path">
      <span class="label">For lecturers</span>
      <h2>Try it as a lecturer</h2>
      <p>Get a class of 14 made-up students with six weeks of tutorial registers. Take a register, see who might lose DP and ask the class a question.</p>
      <button class="btn btn-big btn-outline">Start as a lecturer</button>
    </form>
  </section>
  <p class="fine">No sign-up and no email. Your demo account is deleted after 48 hours.</p>`);
}

// plain wording and no emoji: lecturers reach these pages too (docs/ux-plan.md section 5); callers' emoji fields are ignored
function message(ctx, { title, text, link }) {
  return layout({ ...ctx, title }, html`
  <section class="narrow center">
    <h1 class="page-title">${title}</h1>
    <p>${text}</p>
    ${link ? html`<p><a class="btn" href="${link.href}">${link.label}</a></p>` : ''}
  </section>`);
}

function suggestLecturer(ctx, { c, error, values = {} }) {
  return layout({ ...ctx, title: 'Suggest a lecturer' }, html`
  <section class="narrow">
    <nav class="crumbs"><a href="/courses/${c.code}">${c.code}</a> / Suggest a lecturer</nav>
    <h1 class="page-title">Suggest a lecturer for ${c.code}</h1>
    <p class="lede small">A moderator checks every name against UCT's public staff pages before it appears, so please use the name as UCT writes it.</p>
    ${error ? html`<div class="flash flash-error" role="alert">${error}</div>` : ''}
    <form method="post" action="/courses/${c.code}/suggest-lecturer" class="card form">
      <div class="form-row two">
        <label>Title
          <select name="title" required>${['Prof', 'Associate Professor', 'Dr', 'Mr', 'Ms', 'Mrs', 'Mx'].map((t) => html`<option ${values.title === t ? 'selected' : ''}>${t}</option>`)}</select>
        </label>
        <label>Name<input name="name" value="${values.name ?? ''}" required maxlength="60" placeholder="e.g. J Smith"></label>
      </div>
      <button class="btn btn-big">Send suggestion</button>
    </form>
  </section>`);
}

function mod(ctx, { held, heldTips, takedowns, suggestions, log, heldFacts = [], heldNames = [], heldAnnouncements = [] }) {
  return layout({ ...ctx, title: 'Moderation' }, html`
  <h1 class="page-title">Moderation</h1>
  <p class="lede small">Hidden reviews wait here. <strong>Approve</strong> puts a review back up and clears its reports. <strong>Remove</strong> takes it down for good.</p>

  <h2 class="section-title">Leaderboard names <span class="count">${heldNames.length}</span></h2>
  ${heldNames.length ? heldNames.map((n) => html`<div class="card mod-item">
    <div class="mod-meta">Student #${n.user_id} · ${plural(n.reports, 'report')} · shown anonymously until you decide</div>
    <p><strong>${n.display_name}</strong></p>
    <form method="post" action="/mod/names/${n.user_id}/allow" class="inline"><button class="btn btn-small btn-ok">Allow</button></form>
    <form method="post" action="/mod/names/${n.user_id}/reset" class="inline"><button class="btn btn-small btn-quiet">Remove the name</button></form>
  </div>`) : html`<p class="empty">No names waiting.</p>`}

  <h2 class="section-title">Course details <span class="count">${heldFacts.length}</span></h2>
  ${heldFacts.length ? heldFacts.map((f) => html`<div class="card mod-item">
    <div class="mod-meta"><a href="/courses/${f.course}#course-week"><span class="code">${f.course}</span></a> · ${factLabel(f.kind, f.data)} · added by ${plural(f.n, 'student')} · ${plural(f.reports, 'report')}</div>
    <form method="post" action="/mod/facts/approve" class="inline"><input type="hidden" name="course" value="${f.course}"><input type="hidden" name="key" value="${f.key}"><button class="btn btn-small btn-ok">Approve</button></form>
    <form method="post" action="/mod/facts/remove" class="inline"><input type="hidden" name="course" value="${f.course}"><input type="hidden" name="key" value="${f.key}"><button class="btn btn-small btn-quiet">Remove</button></form>
  </div>`) : html`<p class="empty">No course details waiting.</p>`}

  <h2 class="section-title">Removal requests <span class="count">${takedowns.length}</span></h2>
  ${takedowns.length ? takedowns.map((t) => html`<div class="card mod-item">
    <div class="mod-meta"><strong>${t.name}</strong> &lt;${t.email}&gt; · ${t.relation} · ${month(t.created_at)}${t.review_id ? html` · <a href="#held-${t.review_id}">review #${t.review_id}</a>` : ''}</div>
    <p>${t.details}</p>
    <form method="post" action="/mod/takedowns/${t.id}/close" class="inline"><button class="btn btn-small btn-quiet">Mark handled</button></form>
  </div>`) : html`<p class="empty">No open requests. 🎉</p>`}

  <h2 class="section-title">Lecturer suggestions <span class="count">${suggestions.length}</span></h2>
  ${suggestions.length ? suggestions.map((x) => html`<div class="card mod-item">
    <div class="mod-meta">For <a href="/courses/${x.course}">${x.course}</a> · ${x.dept_name} · ${month(x.created_at)}</div>
    <p><strong>${x.name}</strong></p>
    <div class="mod-actions">
      <form method="post" action="/mod/suggestions/${x.id}/approve" class="inline"><button class="btn btn-small btn-ok">Add lecturer</button></form>
      <form method="post" action="/mod/suggestions/${x.id}/reject" class="inline"><button class="btn btn-small btn-quiet">Reject</button></form>
    </div>
  </div>`) : html`<p class="empty">No suggestions waiting.</p>`}

  <h2 class="section-title">Hidden reviews <span class="count">${held.length}</span></h2>
  ${held.length ? held.map((r) => html`<div class="card mod-item" id="held-${r.id}">
    <div class="mod-meta"><a href="/courses/${r.course}">${r.course}</a> · ${r.lecturer_name || 'Lecturer not listed'} · ${r.year} · overall ${fmt(r.overall)} · #${r.id}</div>
    <div class="flags">${r.flags.split('|').filter(Boolean).map((f) => html`<span class="flag">${f}</span>`)}</div>
    ${r.body ? html`<p class="review-body">“${r.body}”</p>` : html`<p class="muted">(no comment)</p>`}
    ${r.report_details ? html`<p class="fine">Reporter notes: ${r.report_details}</p>` : ''}
    <div class="mod-actions">
      <form method="post" action="/mod/reviews/${r.id}/approve" class="inline"><button class="btn btn-small btn-ok">Approve</button></form>
      <form method="post" action="/mod/reviews/${r.id}/remove" class="inline"><input name="note" placeholder="Reason (logged)" maxlength="200"><button class="btn btn-small btn-danger">Remove</button></form>
      ${r.user_id ? html`<form method="post" action="/mod/reviews/${r.id}/ban" class="inline" data-confirm="Remove this review and ban its author?"><button class="btn btn-small btn-quiet">Remove + ban author</button></form>` : ''}
    </div>
  </div>`) : html`<p class="empty">Nothing waiting. 🎉</p>`}

  <h2 class="section-title">Hidden tips <span class="count">${heldTips.length}</span></h2>
  ${heldTips.length ? heldTips.map((v) => html`<div class="card mod-item">
    <div class="mod-meta"><a href="/courses/${v.course}">${v.course}</a> · ${v.year} · voted ${v.lekker ? 'kwaai' : 'nah'} · tip #${v.id}</div>
    <div class="flags">${v.flags.split('|').filter(Boolean).map((f) => html`<span class="flag">${f}</span>`)}</div>
    <p class="review-body">“${v.tip}”</p>
    <div class="mod-actions">
      <form method="post" action="/mod/verdicts/${v.id}/approve" class="inline"><button class="btn btn-small btn-ok">Approve</button></form>
      <form method="post" action="/mod/verdicts/${v.id}/remove" class="inline"><button class="btn btn-small btn-danger">Remove</button></form>
      <form method="post" action="/mod/verdicts/${v.id}/ban" class="inline" data-confirm="Remove this tip and ban its author?"><button class="btn btn-small btn-quiet">Remove + ban author</button></form>
    </div>
  </div>`) : html`<p class="empty">Nothing waiting. 🎉</p>`}

  <h2 class="section-title">Hidden class announcements <span class="count">${heldAnnouncements.length}</span></h2>
  ${heldAnnouncements.length ? heldAnnouncements.map((a) => html`<div class="card mod-item">
    <div class="mod-meta">${a.class_name} (${a.code}) · ${a.poster_name}, ${CLASS_ROLE[a.poster_role]} · ${a.reports} reports · announcement #${a.id}</div>
    <p class="review-body">“${a.body}”</p>
    <div class="mod-actions">
      <form method="post" action="/mod/announcements/${a.id}/allow" class="inline"><button class="btn btn-small btn-ok">Put it back</button></form>
      <form method="post" action="/mod/announcements/${a.id}/remove" class="inline"><button class="btn btn-small btn-danger">Remove</button></form>
    </div>
  </div>`) : html`<p class="empty">Nothing waiting. 🎉</p>`}

  <h2 class="section-title">Recent decisions</h2>
  ${log.length ? html`<table class="log"><thead><tr><th>When</th><th>Review</th><th>Action</th><th>Note</th><th>By</th></tr></thead><tbody>
  ${log.map((l) => html`<tr><td>${l.created_at}</td><td>${l.review_id ? `#${l.review_id}` : '–'}</td><td>${l.action}</td><td>${l.note}</td><td>${l.moderator}</td></tr>`)}
  </tbody></table>` : html`<p class="empty">No decisions yet.</p>`}`);
}


// ---------- flashcards (docs/study-copilot.md): private to the student who wrote them ----------
function cards(ctx, { summary, mine, course, today, max, chars }) {
  const total = summary.reduce((n, r) => n + r.total, 0);
  const due = summary.reduce((n, r) => n + r.due, 0);
  return layout({ ...ctx, title: 'Flashcards', here: '/cards' }, html`
  <h1 class="page-title">Flashcards</h1>
  <p class="lede small">Write a question and its answer. Kwaai shows each card again just before you would forget it: after a day, then a few days, then weeks. Only you can see your cards.</p>
  ${due ? html`<p><a class="btn btn-big" href="/cards/review">Review ${plural(due, 'card')} due now</a></p>` : html`<p class="meta">${total ? 'Nothing is due right now. Come back tomorrow.' : 'No cards yet. Add your first below.'}</p>`}
  <section class="card panel" aria-labelledby="add-card">
    <h2 id="add-card">Add a card</h2>
    <form method="post" action="/cards" class="study-form">
      <label>Course code <input type="text" name="course" required maxlength="12" value="${course}" placeholder="e.g. CSC1015F" autocapitalize="characters"></label>
      <label>Question <textarea name="front" rows="3" required maxlength="${chars}"></textarea></label>
      <label>Answer <textarea name="back" rows="3" required maxlength="${chars}"></textarea></label>
      <p class="meta">Up to ${chars} characters a side, ${max} cards in all. If the course has an exam date on its page, no card is scheduled past it.</p>
      <div class="form-actions"><button class="btn">Add the card</button></div>
    </form>
  </section>
  ${summary.length ? html`<section aria-labelledby="by-course"><h2 class="section-title" id="by-course">Your courses</h2>
    <ul class="plain">${summary.map((r) => html`<li><a class="code" href="/courses/${r.course}">${r.course}</a> ${r.title} · ${plural(r.total, 'card')}${r.due ? html`, <a href="/cards/review?course=${r.course}">${r.due} due</a>` : ''}</li>`)}</ul></section>` : ''}
  ${mine.length ? html`<section aria-labelledby="all-cards"><h2 class="section-title" id="all-cards">Newest cards</h2>
    <ul class="plain">${mine.map((c) => html`<li class="card panel"><p><span class="code">${c.course}</span> <strong>${c.front}</strong></p><p>${c.back}</p>
      <p class="meta">${c.due <= today ? 'Due now' : `Next review ${fmtDate(c.due)}`}</p>
      <form method="post" action="/cards/${c.id}/delete" class="inline" data-confirm="Delete this card?"><button class="link-btn meta">Delete</button></form></li>`)}</ul></section>` : ''}`);
}

// One card at a time: the question, then a reveal with the answer and the four ways to grade it. Works without scripts.
function cardReview(ctx, { card, remaining, course }) {
  const back = course ? `/cards?course=${course}` : '/cards';
  if (!card) {
    return layout({ ...ctx, title: 'Review', here: '/cards' }, html`
  <h1 class="page-title">All done</h1>
  <p>No cards are due${course ? ` for ${course}` : ''}. Kwaai will bring each one back when it is time.</p>
  <p><a class="btn" href="${back}">Back to your cards</a></p>`);
  }
  return layout({ ...ctx, title: 'Review', here: '/cards' }, html`
  <p class="crumbs"><a href="${back}">Flashcards</a></p>
  <h1 class="page-title">${card.course}</h1>
  <p class="meta">${plural(remaining, 'card')} left today</p>
  <section class="card panel" aria-label="Question">
    <p class="announce-body"><strong>${card.front}</strong></p>
    <details>
      <summary class="btn btn-quiet">Show the answer</summary>
      <p class="announce-body">${card.back}</p>
      <form method="post" action="/cards/${card.id}/grade" class="study-form">
        <input type="hidden" name="course" value="${course}">
        <p class="meta">How well did you know it?</p>
        <div class="form-actions">
          <button class="btn btn-quiet" name="grade" value="again">Again</button>
          <button class="btn btn-quiet" name="grade" value="hard">Hard</button>
          <button class="btn" name="grade" value="good">Good</button>
          <button class="btn btn-quiet" name="grade" value="easy">Easy</button>
        </div>
      </form>
    </details>
  </section>`);
}

module.exports = { cards, cardReview, demoLanding, universities, plan, week, year, marks, today, study, profile, leaderboard, groups, groupJoin, group, wrapped, rankPage, rankShareCard, rankGallery, adminLogin, adminTools, classes, classAdmin, classJoin, classPage, attendanceScreen, attendanceCheckIn, home, courses, course, reviewForm, lecturer, rankings, rules, login, checkEmail, confirmSignIn, takedown, message, mod, suggestLecturer, about, privacy, terms, account };
