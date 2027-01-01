const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openDb, cleanUp } = require('../src/db');
const { createApp } = require('../src/app');
const { seed, seedDemo } = require('../scripts/seed');
const { screenComment } = require('../src/moderation');
const { parseReviewForm, parseVerdictForm, overallOf, semesterLoad } = require('../src/ratings');
const { analysePlan, termsOf, parseProfile, majorNeeds, creditAdvice } = require('../src/planner');
const { html } = require('../src/html');
const { titleCase, parseHandbook, expandCode, codesIn, lecturePeriods, examWeight, sessionsOf } = require('../scripts/import-handbook');
const { buildWeek, parseWeek, weekParams, icsFor } = require('../src/week');
const { parseFact, weekTopics, draftTopics } = require('../src/facts');
const Marks = require('../public/marks-math');
const { revisionPlan, yearTimeline } = require('../src/year');
const { planYear: planYearOf } = require('../src/week');
const { UNIVERSITIES } = require('../src/universities');
const Study = require('../src/study');
const Admin = require('../src/admin');
const { scan: scanTables } = require('../scripts/import-tables');
const { parseProgrammes, tidyName } = require('../scripts/import-programmes');
const { parseStaff } = require('../scripts/import-staff');

// ---- unit ----

test('html escapes interpolated values but not nested html', () => {
  assert.equal(String(html`<p>${'<script>'}</p>`), '<p>&lt;script&gt;</p>');
  assert.equal(String(html`<p>${html`<b>${'&'}</b>`}</p>`), '<p><b>&amp;</b></p>');
});

test('comment screening', () => {
  assert.equal(screenComment('Great notes, do the past papers').action, 'publish');
  assert.equal(screenComment('Tuts are where it clicks').action, 'publish');
  assert.equal(screenComment('email me at abc@gmail.com').action, 'reject');
  assert.equal(screenComment('call 082 123 4567').action, 'reject');
  assert.equal(screenComment('he is racist').action, 'hold');
  assert.equal(screenComment('she is so ugly').action, 'hold');
  assert.equal(screenComment('absolute kak lecturer').action, 'hold');
  assert.equal(screenComment('uses the whiteboard well').action, 'publish');
});

test('overall is the mean of the four quality scores, not difficulty or workload', () => {
  assert.equal(overallOf({ teaching: 5, engagement: 4, exams: 3, support: 4, difficulty: 1, workload: 1 }), 4);
});

test('review form validation', () => {
  const ok = { teaching: '4', engagement: '5', exams: '3', support: '4', difficulty: '5', workload: '2', year: '2025', tags: ['Engaging lectures', 'Great notes'], body: '  hi  there ' };
  const { review } = parseReviewForm(ok, { currentYear: 2026 });
  assert.equal(review.overall, 4);
  assert.equal(review.tags, 'Engaging lectures|Great notes');
  assert.equal(review.body, 'hi there');
  assert.ok(parseReviewForm({ ...ok, teaching: '6' }).error);
  assert.ok(parseReviewForm({ ...ok, year: '1999' }).error);
  assert.ok(parseReviewForm({ ...ok, tags: ['Engaging lectures', 'Great notes', 'Clear marking', 'Tough tests'] }).error);
  assert.ok(parseReviewForm({ ...ok, body: 'x'.repeat(281) }).error);
  assert.equal(parseReviewForm({ ...ok, tags: 'Not a real tag' }).review.tags, '');
});

test('verdict form validation', () => {
  const ok = { lekker: '1', year: '2026', tip: '  do the   past papers ' };
  assert.deepEqual(parseVerdictForm(ok, { currentYear: 2026 }).verdict, { lekker: 1, year: 2026, tip: 'do the past papers' });
  assert.equal(parseVerdictForm({ ...ok, lekker: '0' }, { currentYear: 2026 }).verdict.lekker, 0);
  assert.ok(parseVerdictForm({ ...ok, lekker: 'yes' }, { currentYear: 2026 }).error);
  assert.ok(parseVerdictForm({ ...ok, year: '2010' }, { currentYear: 2026 }).error);
  assert.ok(parseVerdictForm({ ...ok, tip: 'x'.repeat(141) }, { currentYear: 2026 }).error);
});

test('semester load is credit-weighted and skips courses with no reviews', () => {
  const load = semesterLoad([
    { credits: 36, n: 5, difficulty: 4, workload: 4 },
    { credits: 18, n: 3, difficulty: 1, workload: 1 },
    { credits: 18, n: 0, difficulty: null, workload: null },
  ]);
  assert.equal(load.credits, 72);
  assert.equal(load.rated, 2);
  assert.equal(load.load, 3); // (36*4 + 18*1) / 54
  assert.equal(load.label, 'Survivable');
  assert.equal(semesterLoad([{ credits: 18, n: 4, difficulty: 5, workload: 5 }]).label, 'Fully cooked');
  assert.equal(semesterLoad([{ credits: 18, n: 0 }]).load, null);
});

test('every university accent is dark enough for text on white (WCAG AA, 4.5:1)', () => {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const u of UNIVERSITIES) {
    assert.ok(1.05 / (lum(u.accent) + 0.05) >= 4.5, `${u.slug} accent ${u.accent}`);
    assert.ok((lum(u.soft) + 0.05) / (lum(u.accent) + 0.05) >= 4.5, `${u.slug} accent on its soft background`);
  }
});

test('handbook parsing', () => {
  const text = 'MEC2047F ENGINEERING DYNAMICS 16 NQF credits at NQF level 6 Convener: Professor M Ngoepe Course outline: blah\n'
    + 'MAM1020F MATHEMATICS 1A FOR ENGINEERS 18 NQF credits at NQF level 5 Convener: Dr B Mongwane and Dr X Y Course entry requirements: none';
  const courses = parseHandbook(text);
  assert.deepEqual(courses.map((c) => [c.code, c.title, c.credits, c.conveners]), [
    ['MAM1020F', 'Mathematics 1A for Engineers', 18, ['Dr B Mongwane', 'Dr X Y']],
    ['MEC2047F', 'Engineering Dynamics', 16, ['Professor M Ngoepe']],
  ]);
  assert.equal(titleCase('CHEMICAL ENGINEERING IB'), 'Chemical Engineering IB');
  assert.equal(titleCase('PHYSICS A FOR ENGINEERS'), 'Physics A for Engineers');
  assert.equal(titleCase('TOWARDS A DECOLONISED SCIENCE'), 'Towards a Decolonised Science');

  // other faculties: a note between title and credits, a "+", page headers glued to the convener
  const other = parseHandbook('AST1000S INTRODUCTION TO ASTRONOMY Two practical sessions are required. 18 NQF credits at NQF level 5 Convener: Dr A Smith 166 SCHOOL OF PHYSICS Course outline: x\n'
    + 'ASL1202S REPRESENTATIONS OF AFRICA + 10 NQF credits at NQF level 5 Convener: Ms B Jones Course entry requirements: none\n'
    + 'PHY6000W PHYSICS THESIS 120 NQF credits at NQF level 8 Convener: Dr C Course outline: x');
  assert.deepEqual(other.map((c) => [c.code, c.title, c.conveners]), [
    ['ASL1202S', 'Representations of Africa', ['Ms B Jones']],
    ['AST1000S', 'Introduction to Astronomy', ['Dr A Smith']],
  ]);
});

test('handbook parsing: courses in both semesters and the details the planner uses', () => {
  const [f, s] = parseHandbook('CSC1015F/S COMPUTER SCIENCE 1015 18 NQF credits at NQF level 5 Convener: K Prag Course entry requirements: At least 70% for NSC Mathematics. '
    + 'Course outline: Python. Lecture times: 4th or 5th period daily, Tutorials: One per week, 2nd period. DP requirements: Minimum of 45% aggregate in practical work. '
    + 'Assessment: Theory tests 15%; practical tests 25%; June examination 2 hours 60%. Subminima: 45% for practicals. Second-Year Courses');
  assert.deepEqual([f.code, s.code], ['CSC1015F', 'CSC1015S']);
  assert.deepEqual(f.periods, [4, 5]);
  assert.equal(f.periodChoice, true);
  assert.equal(f.examWeight, 60);
  assert.equal(f.dp, 'Minimum of 45% aggregate in practical work.');
  assert.equal(f.entry, 'At least 70% for NSC Mathematics.');
  assert.ok(!f.assessment.includes('Second-Year'));

  assert.equal(parseHandbook('PHY1004W MATTER & INTERACTIONS Each student needs a laptop. 36 NQF credits at NQF level 5 Convener: Prof A Buffler Course outline: x')[0]?.title, 'Matter & Interactions');
  assert.deepEqual(expandCode('STA1000F/S/H'), ['STA1000F', 'STA1000S', 'STA1000H']);
  assert.deepEqual(codesIn('PHY1004W, MAM1031F & MAM1032S (or equivalent), CSC1015F/S.'), ['PHY1004W', 'MAM1031F', 'MAM1032S', 'CSC1015F', 'CSC1015S']);
  assert.deepEqual(lecturePeriods('Tuesday and Thursday, 3rd period'), { periods: [3], periodChoice: false, days: ['Tuesday', 'Thursday'] });
  assert.deepEqual(lecturePeriods('Monday - Wednesday, 1st period').days, ['Monday', 'Tuesday', 'Wednesday']);
  assert.deepEqual(lecturePeriods('By arrangement').periods, []);
  assert.equal(examWeight('Semester mark counts 33.3% and end-of-semester exam counts 66.6%.'), 67);
  assert.equal(examWeight('Class record counts 50%; one 2-hour examination counts 50%. Although a supplementary examination is 100%'), 50);
  assert.equal(examWeight('Coursework: 35% Exam: 65%'), 65);
  assert.equal(examWeight('Theory tests 15%; June examination 2 hours 60%. Subminima: 45% for practicals, 45% on weighted average of theory tests and examination.'), 60);
  assert.equal(examWeight('Class record counts 50%; one 2-hour examination in June counts 25%; one 2-hour examination in November counts 25%.'), 50);
  assert.equal(examWeight('Coursework 50% (75% assessments, 15% assignments). Exam 50% (67% written examination; 33% computer examination)'), 50);
  assert.equal(examWeight('Invigilated tests (40%) and one final exam (60%), no projects.'), 60);
  assert.equal(examWeight('Portfolio 100%'), null);
});

test('handbook parsing: headings the first importer missed', () => {
  const one = (s) => parseHandbook(s)[0];
  // a note starting "A student cannot..." straight after the title (STA1006S was missing because of this)
  assert.equal(one('STA1006S MATHEMATICAL STATISTICS I A student cannot obtain credits for more than one of STA1000F/S. 18 NQF credits at NQF level 5 Convener: S Salau Course outline: x')?.title, 'Mathematical Statistics I');
  assert.equal(one('MAM2010F ADVANCED CALCULUS (2AC) 12 NQF credits at NQF level 6 Convener: Dr F Ebobisse-Bille Course outline: x')?.title, 'Advanced Calculus (2AC)');
  assert.equal(one('CSC3024S INTRODUCTION TO C++ PROGRAMMING 18 NQF credits at NQF level 7 Convener: P Marais Course outline: x')?.title, 'Introduction to C++ Programming');
  assert.equal(one('ASL2300F UNDERSTANDING LANGUAGE – MEANING AND STRUCTURE A 20 NQF credits at NQF level 6 Convener: TBA Course outline: x')?.code, 'ASL2300F');
  // a bare code in front of the heading, and a page header caught in the title
  assert.equal(one('MAM4000W MAM4001W APPLIED MATHEMATICS HONOURS Since the code will not carry credits. 160 NQF credits at NQF level 8; Convener: Dr F E Course outline: x')?.code, 'MAM4001W');
  assert.equal(one('CIV4045F STRUCTURAL DESIGN II DEPARTMENTS IN THE FACULTY AND COURSES OFFERED 114 18 NQF credits at NQF level 8 Convener: Professor P Moyo Course outline: x')?.title, 'Structural Design II');
  const off = one('CML4503F COPYRIGHT & PATENTS (not offered in 2026) Final Level, half course. 9 NQF credits at NQF level 8 Convener: A B Course outline: x');
  assert.equal(off.title, 'Copyright & Patents');
  assert.equal(off.notOffered, 2026);
  // a programme table is not a course
  assert.deepEqual(parseHandbook('CSC1016S CB004/ CB024 Economics By end of year 1 ECO1010 at least 120 credits at NQF level 7'), []);
});

test('curriculum tables: courses with no description, and replaced codes', () => {
  const described = new Map(['MAM1031F', 'MAM1032S', 'PSY1009F', 'PSY1010S'].map((code) => [code, { code, title: 'x' }]));
  const { tableOnly, replaced } = scanTables([
    'Either MAM1000W or both MAM1031F and MAM1032S',
    'PHI2043S Business Ethics ............................ 18 6 PSY1010S Introduction to Psychology Part 2 (or PSY1005S if taken before 2026).......... 15',
    'Entry: PSY1009F (previously PSY1004F). ECO5066W Minor Dissertation ......... 120 9 (a) MUZ1322F (b) MUZ1201H Course NQF Credits African Music I ....... 15',
  ], described);
  assert.deepEqual(replaced, { MAM1000W: ['MAM1031F', 'MAM1032S'], PSY1004F: ['PSY1009F'], PSY1005S: ['PSY1010S'] });
  assert.deepEqual(tableOnly.map((c) => [c.code, c.title, c.credits, c.nqf]), [['PHI2043S', 'Business Ethics', 18, 6]], 'no dissertations, broken rows or postgrad');
});

test('majors: required courses per year, with the handbook\'s choices', () => {
  const credits = { STA3047S: 6, STA3048S: 30, STA3022F: 36, STA3036S: 36, MAM2012S: 12, MAM2013S: 12, MAM2014S: 12, MAM2040F: 12 };
  const text = [
    'Major in Statistics & Data Science', '[STA13]', 'First Year Core Courses', 'Code', 'Either', '...........',
    'MAM1000W Mathematics 1000 ............ 36', 'Or both', '..........', 'MAM1031F Mathematics 1031 ........ 18', 'and',
    'MAM1032S Mathematics 1032 ........ 18', 'CSC1015F/S Computer Science 1015 ......... 18',
    'Second Year Core Courses', 'STA2004F Statistical Theory ...... 24', 'or', 'STA2030S Statistical Theory ...... 24',
    'And two of', 'MAM2012S Differential Equations ... 12', 'MAM2013S Introductory Algebra ... 12', 'MAM2014S Real Analysis ... 12',
    'and', 'MAM2040F Ordinary Differential Equations ... 12', 'Recommended:', 'MAM2041F Numerical Analysis ... 12',
    'Third Year Core Courses', 'One of:', 'STA3022F Applied Multivariate ...... 36', 'STA3036S Operational Research ...... 36',
    'STA3047S Introduction to Machine Learning ...... 6', 'and', 'STA3048S Statistical Modelling ...... 30',
    'Note: STA3047S and STA3048S must be taken together',
    'STA3022F APPLIED MULTIVARIATE DATA ANALYSIS 36 NQF credits at NQF level 7 Convener: X',
  ].join('\n');
  const [p] = parseProgrammes(text, 'sci', (c) => credits[c] || 18);
  const show = (y) => p.years[y - 1].groups.map((g) => `${g.pick}:${g.options.map((o) => o.join('+')).join('|')}`);
  assert.equal(p.name, 'Statistics & Data Science');
  assert.equal(p.kind, 'major');
  assert.deepEqual(show(1), ['1:MAM1000W|MAM1031F+MAM1032S', '1:CSC1015F|CSC1015S']);
  // "and" after "two of" ends the choice when the weights don't match (12 + 12 isn't 12)
  assert.deepEqual(show(2), ['1:STA2004F|STA2030S', '2:MAM2012S|MAM2013S|MAM2014S', '1:MAM2040F']);
  assert.deepEqual(p.years[1].recommended, ['MAM2041F']);
  // inside "One of:", "STA3047S and STA3048S" is one option because 6 + 30 = 36 like the others
  assert.deepEqual(show(3), ['1:STA3022F|STA3036S|STA3047S+STA3048S']);
  assert.equal(tidyName('BCom Economics with LAW*'), 'BCom Economics with Law');
  assert.equal(tidyName('BCom Financial ACCOUNTING: General Accounting'), 'BCom Financial Accounting: General Accounting');
});

test('department staff lists: teaching staff only, titles from the role and degrees', () => {
  const text = 'DEPARTMENT OF ASTRONOMY Professors: R Deane, MSc Cape Town DPhil Oxford P A Woudt, MSc Groningen PhD Cape Town '
    + 'Emeritus Professor: X Y Old, PhD Cantab Senior Lecturers HE Delport, B.Arch Port Elizabeth *J Franco, BA LLB UCT Attorney '
    + 'Adjunct Senior Lecturer: B Frank, PhD Cape Town Lecturer: J Delhaize, MSc Perth Administrative Officer: Q Smith, BA '
    + 'AST1000F INTRODUCTION TO ASTRONOMY 18 NQF credits at NQF level 5 AST2002S ASTROPHYSICS 24 NQF';
  assert.deepEqual(parseStaff(text).map((s) => [s.dept, s.name, s.role]), [
    ['AST', 'Professor R Deane', 'Professor'], ['AST', 'Professor P A Woudt', 'Professor'],
    ['AST', 'HE Delport', 'Senior Lecturer'], ['AST', 'J Franco', 'Senior Lecturer'], ['AST', 'J Delhaize', 'Lecturer'],
  ]);
});

test('week view: tuts and pracs from the handbook, picks, own blocks, study time, calendar file', () => {
  // tutorials and practicals
  const cem = sessionsOf('Monday to Wednesday and Friday, 2nd or 4th period. Tutorials: Thursday 2nd or 4th period. Practicals: Tuesday, Thursday or Friday, 14h00 - 17h00.');
  assert.deepEqual(cem.map((s) => [s.kind, s.choice, s.options.length]), [['tut', true, 2], ['prac', true, 3]]);
  assert.deepEqual(cem[0].options[0], { day: 'Thursday', start: '09:00', end: '09:45' });
  const csc = sessionsOf('4th or 5th period once per week, Tutorials: One per week, replacing one lecture, Practicals: One per week, Monday, Tuesday, Wednesday or Thursday 14h00 - 16h00 or 16h00 18h00');
  assert.deepEqual(csc.map((s) => [s.kind, s.options.length]), [['tut', 0], ['prac', 8]], 'a tut with no time is left for the student to place');
  assert.deepEqual(lecturePeriods('Monday to Wednesday and Friday, 2nd period').days, ['Monday', 'Tuesday', 'Wednesday', 'Friday']);

  const course = (code, extra) => ({ code, title: code, credits: 18, periods: '', days: '', period_choice: 0, sessions: '', lectures: '', ...extra });
  const courses = [
    course('CEM1000W', { credits: 36, periods: '2|4', period_choice: 1, days: 'Monday|Tuesday|Wednesday|Friday', sessions: JSON.stringify(cem) }),
    course('MAM1031F', { periods: '2', days: 'Monday|Tuesday|Wednesday|Thursday|Friday' }),
    course('STA1000F', { lectures: 'One lecture per week' }),
    course('CSC1016S', { periods: '3', days: 'Monday' }), // second semester: not in a semester 1 week
  ];
  // MAM1031F is fixed at 2nd period, so CEM1000W's lecture group is 4th; the gym on Tuesday afternoon pushes the prac to Thursday
  let w = buildWeek(courses, parseWeek({ bl: '1~1300~1800~Gym', st: '1' }), { year: 2027 });
  const at = (code, kind) => w.events.filter((e) => e.code === code && e.kind === kind).map((e) => `${e.day.slice(0, 3)} ${e.start}`);
  assert.equal(w.term, 's1');
  assert.deepEqual(at('CEM1000W', 'lecture'), ['Mon 11:00', 'Tue 11:00', 'Wed 11:00', 'Fri 11:00']);
  assert.deepEqual(at('CEM1000W', 'prac'), ['Thu 14:00']);
  assert.ok(w.events.find((e) => e.kind === 'prac').suggested);
  assert.deepEqual(w.unplaced.map((u) => `${u.code} ${u.kind}`), ['STA1000F lecture']);
  assert.ok(!w.courses.some((c) => c.code === 'CSC1016S'));
  assert.equal(w.clashes.length, 0);
  const real = w.events.filter((e) => e.kind !== 'study');
  assert.ok(w.events.filter((e) => e.kind === 'study').every((s) => !real.some((e) => e.day === s.day && e.start < s.end && s.start < e.end)), 'study time never overlaps a class or block');
  assert.equal(w.hours.weeks, 16, '8 Feb to 7 Jun 2027 minus the March vacation');

  // the student's own pick wins over the suggestion
  w = buildWeek(courses, parseWeek({ pk: 'CEM1000W.P0,CEM1000W.L2' }), { year: 2027 });
  assert.deepEqual(at('CEM1000W', 'prac'), ['Tue 14:00']);
  assert.ok(w.clashes.some(([a, b]) => [a.code, b.code].sort().join() === 'CEM1000W,MAM1031F'), 'picking 2nd period for CEM1000W clashes with MAM1031F');
  assert.deepEqual(weekParams(parseWeek({ t: 's2', pk: 'CEM1000W.P0,bad', bl: '4~0900~1000~Job,9~x', st: '1' })), { t: 's2', pk: 'CEM1000W.P0', bl: '4~0900~1000~Job', st: '1' });

  // calendar file: weekly from the first teaching day, vacation skipped, times in UTC (South Africa is UTC+2)
  const ics = icsFor([courses[1]], parseWeek({}), { year: 2027 });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20270208T070000Z/, 'first Monday of semester 1, 09:00 local');
  assert.match(ics, /RRULE:FREQ=WEEKLY;UNTIL=20270607T215900Z/);
  assert.match(ics, /EXDATE:20270322T070000Z,20270329T070000Z/, 'the March vacation Mondays');
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lines are folded at 75 bytes');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 5);
});

test('study timer: heartbeats credit time, gaps and caps stop padding', () => {
  const known = (c) => c === 'CSC1015F';
  assert.deepEqual(Study.parseStart({ course: 'csc1015f', minutes: '25' }, known), { course: 'CSC1015F', minutes: 25 });
  assert.deepEqual(Study.parseStart({ course: '', minutes: '50' }, known), { course: '', minutes: 50 });
  assert.ok(Study.parseStart({ course: 'XYZ9999F', minutes: '25' }, known).error);
  assert.ok(Study.parseStart({ minutes: '121' }, known).error);
  assert.ok(Study.parseStart({ minutes: '2' }, known).error);
  assert.ok(Study.parseStart({ minutes: '25.5' }, known).error);
  assert.deepEqual(Study.parseStart({ minutes: 'custom', focus: '40' }, known), { course: '', minutes: 40 }, 'custom length from the focus field');
  assert.ok(Study.parseStart({ minutes: 'custom', focus: '200' }, known).error, 'custom still has the same limits');
  assert.ok(Study.parseStart({ minutes: 'custom' }, known).error);

  const t0 = Date.parse('2027-03-01T08:00:00Z');
  let s = { started_at: t0, last_beat: t0, planned_min: 25, credited_sec: 0 };
  s = { ...s, ...Study.beat(s, t0 + 60_000) };
  assert.equal(s.credited_sec, 60);
  s = { ...s, ...Study.beat(s, t0 + 60_000 + 10 * 60_000) };
  assert.equal(s.credited_sec, 60, 'a 10-minute gap (tab closed) earns nothing');
  for (let m = 12; m <= 40; m++) s = { ...s, ...Study.beat(s, t0 + m * 60_000) };
  assert.equal(s.credited_sec, 30 * 60, 'never more than the planned 25 minutes plus 5 of grace');
  assert.equal(Study.beat(s, t0).last_beat, s.last_beat, 'a heartbeat from the past changes nothing');

  assert.equal(Study.isStale({ started_at: t0, last_beat: t0, planned_min: 25 }, t0 + 4 * 60_000), false);
  assert.equal(Study.isStale({ started_at: t0, last_beat: t0, planned_min: 25 }, t0 + 6 * 60_000), true, 'no heartbeat for over 5 minutes');
  assert.equal(Study.isStale({ started_at: t0, last_beat: t0 + 31 * 60_000, planned_min: 25 }, t0 + 31 * 60_000), true, 'past planned length plus grace');

  assert.equal(Study.saDay(Date.parse('2027-03-01T21:59:00Z')), '2027-03-01');
  assert.equal(Study.saDay(Date.parse('2027-03-01T22:00:00Z')), '2027-03-02', 'midnight in South Africa is 22:00 UTC');
  const days = Study.dayTotals([
    { day: '2027-03-01', course: 'CSC1015F', credited_sec: 25 * 60 + 59 },
    { day: '2027-03-01', course: '', credited_sec: 600 },
    { day: '2027-03-02', course: 'CSC1015F', credited_sec: 20 * 3600 },
  ]);
  assert.deepEqual(days[0], { day: '2027-03-01', minutes: 35, courses: { CSC1015F: 25, '': 10 } });
  assert.equal(days[1].minutes, 14 * 60, 'a day counts 14 hours at most');
  assert.equal(Study.hoursText(65), '1 h 5 min');
  assert.equal(Study.hoursText(45), '45 min');
});

test('classes: who may do what, student numbers, QR codes and the new-class form', () => {
  const Classes = require('../src/classes');
  const table = Object.fromEntries(['lecturer', 'tutor', 'rep', 'student'].map((role) => [role, Object.keys(Classes.PERMISSIONS).filter((a) => Classes.can({ role }, a))]));
  assert.deepEqual(table, {
    lecturer: ['dashboard', 'attendance', 'pulse', 'dates', 'announce', 'manage'],
    tutor: ['dashboard', 'attendance', 'pulse', 'dates', 'announce'],
    rep: ['dates', 'announce'],
    student: [],
  });
  assert.equal(Classes.can(null, 'dates'), false, 'not a member, nothing');
  assert.equal(Classes.studentNumber('abcxyz001@myuct.ac.za'), 'ABCXYZ001');
  assert.equal(Classes.studentNumber('jane.smith@uct.ac.za'), '', 'staff have no student number');
  assert.equal(Classes.studentNumber('test-student-3@kwaai.invalid'), 'TEST003', 'test students get a TEST number for demos');
  assert.equal(Classes.studentNumber('test-lecturer@kwaai.invalid'), '', 'other test accounts get none');
  assert.equal(Classes.studentNumber('admin@kwaai.invalid'), 'TEST000', 'the admin, for trying a class as a student');
  assert.equal(Classes.studentNumber('test-student-3@gmail.com'), '', 'only the test domain');
  assert.match(Classes.qrSvg('https://kwaai.example/c/ABCDEFGH'), /^<svg[^>]*viewBox="0 0 \d+ \d+"/);
  const known = { course: (c) => c === 'CSC1015F', cleanName: Study.cleanName, screen: screenComment, goalFor: () => 9, thisYear: 2027 };
  assert.deepEqual(Classes.parseClassForm({ course: 'csc 1015f', year: '2027', name: '', goal: '' }, known).cls, { course: 'CSC1015F', year: 2027, name: 'CSC1015F 2027', goalWeekMin: 540 }, 'name and goal fill themselves in');
  assert.equal(Classes.parseClassForm({ course: 'CSC1015F', year: '2027', name: 'Group A', goal: '6.5' }, known).cls.goalWeekMin, 390);
  assert.ok(Classes.parseClassForm({ course: 'NOPE1234X' }, known).error);
  assert.ok(Classes.parseClassForm({ course: 'CSC1015F', year: '2031' }, known).error);
  assert.ok(Classes.parseClassForm({ course: 'CSC1015F', goal: '90' }, known).error);
});

test('the lecturer dashboard rules: the goal so far, who needs a nudge, and safe CSV', () => {
  const C = require('../src/classes');
  assert.equal(C.goalSoFar(540, 0), 77, 'Monday: a seventh of the week');
  assert.equal(C.goalSoFar(540, 6), 540, 'Sunday: all of it');
  const today = '2027-03-03'; // a Wednesday (day 2)
  assert.equal(C.needsNudge({ weekMin: 100, lastDay: '2027-03-02' }, 540, 2, today), false, 'on track');
  assert.equal(C.needsNudge({ weekMin: 10, lastDay: '2027-03-02' }, 540, 2, today), true, 'under a quarter of the goal so far');
  assert.equal(C.needsNudge({ weekMin: 0, lastDay: null }, 540, 0, '2027-03-01'), true, 'never studied the course');
  assert.equal(C.needsNudge({ weekMin: 500, lastDay: '2027-02-24' }, 540, 2, today), true, 'nothing for 7 days');
  assert.equal(C.needsNudge({ weekMin: 30, lastDay: '2027-03-01' }, 540, 0, '2027-03-01'), false, 'a fair start on a Monday');
  assert.equal(C.csvRow(['ABC001', 'Thandi, M', 'He said "hi"', null, 5]), 'ABC001,"Thandi, M","He said ""hi""",,5');
  for (const evil of ['=HYPERLINK("x")', '+1', '-2', '@SUM(A1)']) assert.ok(C.csvRow([evil]).replace(/^"/, '').startsWith("'"), evil);
});

test('class dates: a type, a date near today, an optional time and a title', () => {
  const C = require('../src/classes');
  const deps = { cleanName: Study.cleanName, screen: screenComment };
  assert.deepEqual(C.parseClassDate({ type: 'test', date: '2027-03-15', time: '14:00', title: 'Test 1' }, '2027-03-01', deps).date, { type: 'test', date: '2027-03-15', time: '14:00', title: 'Test 1' });
  assert.equal(C.parseClassDate({ type: 'prac', date: '2027-03-15', title: '' }, '2027-03-01', deps).date.title, 'Prac', 'an empty title takes the type');
  assert.ok(C.parseClassDate({ type: 'party', date: '2027-03-15' }, '2027-03-01', deps).error);
  assert.ok(C.parseClassDate({ type: 'test', date: '2029-03-15' }, '2027-03-01', deps).error, 'too far ahead');
  assert.ok(C.parseClassDate({ type: 'test', date: '2027-13-45' }, '2027-03-01', deps).error, 'not a real date');
  assert.ok(C.parseClassDate({ type: 'test', date: '2027-03-15', time: '25:00' }, '2027-03-01', deps).error);
});

test('announcements: up to 280 characters, tidied, and screened like comments', () => {
  const C = require('../src/classes');
  assert.deepEqual(C.parseAnnouncement('  Prac 3   moved to Thursday ', screenComment), { text: 'Prac 3 moved to Thursday' });
  assert.equal(C.parseAnnouncement('Line one\r\n\r\n\r\n\r\nLine two', screenComment).text, 'Line one\n\nLine two', 'blank lines squeezed to one');
  assert.ok(C.parseAnnouncement('ok', screenComment).error, 'too short');
  assert.match(C.parseAnnouncement('x'.repeat(281), screenComment).error, /280 characters\. That one is 281/);
  assert.match(C.parseAnnouncement('Slides at www.example.com', screenComment).error, /contains a link/);
  assert.match(C.parseAnnouncement('This test was stupid', screenComment).error, /^Reword it/, 'what the screen would hold is refused, not held');
});

test('class lists: pasted from Excel or a CSV, by student number, headers skipped', () => {
  const C = require('../src/classes');
  const fromExcel = C.parseRoster('Student number\tName\tTut\tPrac\nabcxyz001\tSmith, Ann\tTut 3\tPrac A\r\nDEFGHI002\tBob  Jones\n\nnot a number 12');
  assert.deepEqual(fromExcel.rows, [
    { number: 'ABCXYZ001', name: 'Smith, Ann', tut: 'Tut 3', prac: 'Prac A' },
    { number: 'DEFGHI002', name: 'Bob Jones', tut: '', prac: '' },
  ]);
  assert.deepEqual(fromExcel.skipped, [5], 'the header is skipped quietly, a junk line with digits is reported');
  assert.deepEqual(C.parseRoster('"JKLMNO003","Mokoena, Thandi",T1\nJKLMNO003,Again,T2').rows, [{ number: 'JKLMNO003', name: 'Again', tut: 'T2', prac: '' }], 'quoted CSV, and the last line for a number wins');
  assert.match(C.parseRoster('Names only').error, /No student numbers/);
  assert.match(C.parseRoster(Array.from({ length: C.ROSTER_MAX + 1 }, (_, i) => `ABC${i}`).join('\n')).error, /up to 3000/);
});

test('tut and prac groups: a name, and a weekday, times and venue if known', () => {
  const C = require('../src/classes');
  assert.deepEqual(C.parseGroup({ kind: 'tut', name: ' Tut  3 ', day: 'Wednesday', starts: '14:00', ends: '15:45', venue: 'Menzies 10' }).group,
    { kind: 'tut', name: 'Tut 3', day: 'Wednesday', starts: '14:00', ends: '15:45', venue: 'Menzies 10' });
  assert.deepEqual(C.parseGroup({ kind: 'prac', name: 'Prac A' }).group, { kind: 'prac', name: 'Prac A', day: '', starts: '', ends: '', venue: '' }, 'times can come later');
  assert.ok(C.parseGroup({ kind: 'lab', name: 'X' }).error);
  assert.ok(C.parseGroup({ kind: 'tut', name: 'T1', day: 'Wednesday' }).error, 'a day needs times');
  assert.ok(C.parseGroup({ kind: 'tut', name: 'T1', day: 'Saturday', starts: '09:00', ends: '10:00' }).error);
  assert.ok(C.parseGroup({ kind: 'tut', name: 'T1', day: 'Monday', starts: '06:00', ends: '07:00' }).error);
});

test('a student\'s own class group replaces the handbook tut times on their week, with the venue', () => {
  const cs = { code: 'CSC1015F', title: 'Computer Science 1015', credits: 18, periods: '3', days: 'Monday', period_choice: 0,
    sessions: JSON.stringify([{ kind: 'tut', count: 1, choice: true, options: [{ day: 'Tuesday', start: '14:00', end: '15:45' }, { day: 'Thursday', start: '14:00', end: '15:45' }], text: '' }]) };
  const tuts = (w) => w.events.filter((e) => e.kind === 'tut').map((e) => `${e.day} ${e.start} ${e.venue || ''}`.trim());
  assert.deepEqual(tuts(buildWeek([cs], parseWeek({}), { year: 2027 })), ['Tuesday 14:00'], 'without a group: the first handbook option');
  const official = { CSC1015F: { tut: { name: 'Tut 3', day: 'Wednesday', starts: '16:00', ends: '17:45', venue: 'Menzies 10' } } };
  const w = buildWeek([cs], parseWeek({}), { year: 2027, official });
  assert.deepEqual(tuts(w), ['Wednesday 16:00 Menzies 10']);
  assert.equal(w.events.find((e) => e.kind === 'tut').source, 'class');
  assert.ok(!w.choices.some((c) => c.kind === 'tut'), 'no group to pick: the lecturer set it');
  const ics = icsFor([cs], parseWeek({}), { year: 2027, official });
  assert.match(ics, /SUMMARY:CSC1015F [^\r]*\(Tut 3\)\r\nLOCATION:Menzies 10\r\n/);
  assert.deepEqual(tuts(buildWeek([cs], parseWeek({}), { year: 2027, official: { CSC1015F: { tut: { name: 'Tut 3', day: '', starts: '', ends: '', venue: '' } } } })), ['Tuesday 14:00'], 'a group without a time changes nothing');
});

test('the register: tap order, which sessions count for whom, open sessions, and surname order', () => {
  const C = require('../src/classes');
  assert.deepEqual(['absent', 'present', 'late', 'excused', 'odd'].map(C.nextMark), ['present', 'late', 'excused', 'absent', 'present']);
  const groups = new Map([[7, { kind: 'tut', name: 'Tut 1' }], [8, { kind: 'tut', name: 'Tut 2' }]]);
  const sessions = [
    { id: 1, group_id: null, kind: 'tut', label: 'Week 1', started_at: 1, ended_at: 2 },
    { id: 2, group_id: 7, kind: 'tut', label: 'Tut 1 wk 2', started_at: 3, ended_at: 4 },
    { id: 3, group_id: 8, kind: 'tut', label: 'Tut 2 wk 2', started_at: 3, ended_at: 4 },
    { id: 4, group_id: 7, kind: 'tut', label: 'Tut 1 wk 3', started_at: 5, ended_at: null },
  ];
  const row = { number: 'AAA001', tut_group: 'Tut 1', prac_group: '' };
  assert.deepEqual(C.sessionsFor(row, sessions, groups).map((s) => s.id), [1, 2, 4], 'whole-class sessions and their own group only');
  const marks = new Map([['1|AAA001', 'late'], ['2|AAA001', 'excused']]);
  const a = C.attendanceOf(row, sessions, groups, marks);
  assert.deepEqual([a.held, a.present, a.late, a.excused, a.absent], [2, 0, 1, 1, 0], 'the open session without a mark does not count yet');
  assert.deepEqual(a.history.map((h) => h.status), ['late', 'excused', 'absent']);
  marks.set('4|AAA001', 'present');
  assert.equal(C.attendanceOf(row, sessions, groups, marks).held, 3, 'once marked it counts');
  const people = [{ name: 'Zoe Adams', number: '3' }, { name: 'Ann Zulu', number: '1' }, { name: '', number: '2' }];
  assert.deepEqual(people.sort(C.bySurname).map((p) => p.number), ['2', '3', '1']);
});

test('old attendance (one row per user) is rebuilt by student number, keeping every mark', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kwaai-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT); INSERT INTO users VALUES (1, 'abcxyz001@myuct.ac.za'), (2, 'staff.person@uct.ac.za');
    CREATE TABLE attendance_sessions (id INTEGER PRIMARY KEY); INSERT INTO attendance_sessions VALUES (5);
    CREATE TABLE attendance (session_id INTEGER NOT NULL, user_id INTEGER NOT NULL, marked_at INTEGER NOT NULL, how TEXT NOT NULL, PRIMARY KEY (session_id, user_id));
    INSERT INTO attendance VALUES (5, 1, 100, 'qr'), (5, 2, 200, 'tutor');`);
  old.close();
  const db = openDb(file);
  assert.deepEqual(db.prepare('SELECT session_id, number, user_id, status, how FROM attendance ORDER BY user_id').all().map((r) => ({ ...r })), [
    { session_id: 5, number: 'ABCXYZ001', user_id: 1, status: 'present', how: 'qr' },
    { session_id: 5, number: 'U2', user_id: 2, status: 'present', how: 'tutor' },
  ]);
  db.close();
});

test('DP from attendance: misses allowed, excused sessions, late, and the warning before it is lost', () => {
  const C = require('../src/classes');
  const at = (o) => { const d = C.dpStatus({ planned: 10, pct: 80, excused: 0, ...o }); return `${d.state} ${d.canMiss}`; };
  assert.equal(at({ held: 0, attended: 0 }), 'ok 2', '10 tuts at 80%: two can be missed');
  assert.equal(at({ held: 3, attended: 3 }), 'ok 2');
  assert.equal(at({ held: 3, attended: 2 }), 'ok 1', 'one missed, one more allowed: not a warning yet');
  assert.equal(at({ held: 5, attended: 3 }), 'warn 0', 'none left to miss');
  assert.equal(at({ held: 6, attended: 3 }), 'lost 0');
  assert.equal(at({ held: 4, attended: 2, excused: 2 }), 'ok 1', 'excused comes off what is planned (8 left, 7 needed)');
  assert.equal(C.dpStatus({ planned: 5, held: 1, attended: 0, excused: 0, pct: 100 }).state, 'lost', 'pracs at 100%: one miss loses DP');
  assert.equal(C.dpStatus({ planned: 4, held: 6, attended: 6, excused: 0, pct: 75 }).total, 6, 'more held than planned: the held count is used');

  const cls = { dp_tut_planned: 10, dp_tut_pct: 80, dp_prac_planned: 0, dp_prac_pct: 0, dp_late_counts: 0 };
  assert.equal(C.dpRule(cls, 'prac'), null, 'no rule for pracs');
  const rule = C.dpRule(cls, 'tut');
  const history = [
    { kind: 'tut', label: 'Tut 1', status: 'present', open: false },
    { kind: 'tut', label: 'Tut 2', status: 'late', open: false },
    { kind: 'prac', label: 'Prac 1', status: 'absent', open: false },
    { kind: 'tut', label: 'Tut 3', status: 'absent', open: false },
    { kind: 'tut', label: 'Tut 4', status: 'absent', open: true },
  ];
  const tut = C.dpFor(history, rule, 'tut');
  assert.deepEqual([tut.attended, tut.missed, tut.state], [1, 2, 'warn'], 'late does not count here, the open tut not yet');
  assert.equal(C.dpFor(history, { ...rule, lateCounts: true }, 'tut').missed, 1);

  const flags = C.riskFlags({ history, dp: { tut }, onKwaai: true, days14: 0, course: 'CSC1015F' });
  assert.deepEqual(flags.map((f) => f.text), ['Missed Prac 1 and Tut 3', "Can't miss another tut", 'No CSC1015F study in 14 days']);
  assert.deepEqual(C.riskFlags({ history: history.slice(0, 2), dp: {}, onKwaai: false }), [], 'nothing to flag');
});

test('pulse checks: a question and 2 to 4 different answers, screened', () => {
  const C = require('../src/classes');
  assert.deepEqual(C.parsePulse({ question: "  How's the   pace? ", option1: 'Too slow', option2: '', option3: 'About right', option4: ' ' }, screenComment),
    { question: "How's the pace?", options: ['Too slow', 'About right'] }, 'empty answers are skipped');
  assert.match(C.parsePulse({ question: 'Pace?', option1: 'Fine' }, screenComment).error, /two answers/);
  assert.match(C.parsePulse({ question: 'Hi', option1: 'a', option2: 'b' }, screenComment).error, /5 to 120/);
  assert.match(C.parsePulse({ question: 'How was it?', option1: 'Fine', option2: 'fine' }, screenComment).error, /different/);
  assert.match(C.parsePulse({ question: 'How was it?', option1: 'x'.repeat(41), option2: 'b' }, screenComment).error, /40 characters/);
  assert.match(C.parsePulse({ question: 'Was the prac useless?', option1: 'Yes', option2: 'No' }, screenComment).error, /^Reword it/);
  assert.ok(C.parsePulse({ question: C.PULSE_PRESET.question, option1: C.PULSE_PRESET.options[0], option2: C.PULSE_PRESET.options[1], option3: C.PULSE_PRESET.options[2] }, screenComment).options, 'the preset passes its own rules');
});

test('attendance keys: change every 20 seconds and are accepted for about a minute', () => {
  const C = require('../src/classes');
  const now = 1_800_000_000_000;
  const key = C.attendanceKey('secret', 7, C.slotAt(now));
  assert.match(key, /^[A-Za-z0-9_-]{12}$/);
  assert.notEqual(key, C.attendanceKey('secret', 7, C.slotAt(now) + 1), 'a new key every slot');
  assert.notEqual(key, C.attendanceKey('secret', 8, C.slotAt(now)), 'and per session');
  assert.notEqual(key, C.attendanceKey('other', 7, C.slotAt(now)), 'and per secret');
  assert.equal(C.keyIsCurrent('secret', 7, key, now), true);
  assert.equal(C.keyIsCurrent('secret', 7, key, now + 40_000), true, 'two slots later still counts');
  assert.equal(C.keyIsCurrent('secret', 7, key, now + 60_000), false, 'three slots later is too old');
  assert.equal(C.keyIsCurrent('secret', 8, key, now), false, 'not for another session');
  assert.equal(C.keyIsCurrent('secret', 7, '', now), false);
});

test('student and staff emails: the domain decides the role', () => {
  const { accountFor } = require('../src/universities');
  assert.deepEqual([accountFor('abcxyz001@myuct.ac.za').role, accountFor('abcxyz001@myuct.ac.za').uni.slug], ['student', 'uct']);
  assert.equal(accountFor('jane.smith@uct.ac.za').role, 'staff');
  for (const other of ['x@gmail.com', 'x@evil.uct.ac.za', 'x@uct.ac.za.evil.com', 'x@MYUCT.ac.za.co']) assert.equal(accountFor(other), null, other);
});

test('study streaks: 30 minutes a day, paused over vacations', () => {
  const terms = require('../data/terms.json').years;
  assert.equal(Study.isVacation('2027-01-10', terms), true, 'before the first term');
  assert.equal(Study.isVacation('2027-06-20', terms), true, 'between the semesters');
  assert.equal(Study.isVacation('2027-03-25', terms), true, 'the March break');
  assert.equal(Study.isVacation('2027-04-01', terms), false);
  assert.equal(Study.isVacation('2027-12-24', terms), true, 'after the year ends');
  assert.equal(Study.isVacation('2030-01-05', terms), false, 'a year with no term dates has no vacations');

  const day = (d, min) => ({ day: d, course: 'CSC1015F', credited_sec: min * 60 });
  const totals = Study.dayTotals([
    day('2027-03-10', 45), day('2027-03-11', 45), // a run of 2, broken by the 12th (a term day, no study)
    day('2027-03-15', 40), day('2027-03-16', 40), day('2027-03-17', 40), day('2027-03-18', 40), day('2027-03-19', 40),
    day('2027-03-25', 30), // studied in the vacation: still counts
    day('2027-03-30', 31),
    day('2027-03-31', 10), // today, not there yet
  ]);
  assert.deepEqual(Study.streak(totals, '2027-03-31', terms), { current: 7, best: 7, todayDone: false, needed: 20, vacation: false });
  assert.equal(Study.streak(totals, '2027-04-01', terms).current, 0, 'a term day with under 30 minutes ends it');
  assert.equal(Study.streak(totals, '2027-03-26', terms).current, 6, 'skipping vacation days pauses it');
  assert.deepEqual(Study.streak([], '2027-03-31', terms), { current: 0, best: 0, todayDone: false, needed: 30, vacation: false });
});

test('leaderboards: periods, shared ranks, and the opt-in profile form', () => {
  assert.deepEqual(Study.periodRange('day', '2027-03-03'), ['2027-03-03', '2027-03-03']);
  assert.deepEqual(Study.periodRange('week', '2027-03-03'), ['2027-03-01', '2027-03-03'], 'Monday to today');
  assert.deepEqual(Study.periodRange('month', '2027-03-03'), ['2027-03-01', '2027-03-03']);

  const rows = [{ user_id: 1, minutes: 50 }, { user_id: 2, minutes: 90 }, { user_id: 3, minutes: 50 }, { user_id: 4, minutes: 10 }, { user_id: 5, minutes: 0 }];
  const board = Study.rankBoard(rows, 4);
  assert.deepEqual(board.rows.map((r) => [r.user_id, r.rank]), [[2, 1], [1, 2], [3, 2], [4, 4]], 'ties share a rank; nobody with 0 minutes');
  assert.equal(board.me, null, 'the viewer is already in the list');
  const many = Array.from({ length: 60 }, (_, i) => ({ user_id: i + 1, minutes: 100 - i }));
  const far = Study.rankBoard(many, 58);
  assert.equal(far.rows.length, 50);
  assert.deepEqual([far.me.rank, far.total], [58, 60], 'the viewer sees their own rank below the top 50');

  const known = { faculty: (f) => f === 'sci', major: (f, m) => f === 'sci' && m === 'CSC05' };
  assert.deepEqual(Study.parseProfileForm({}, known, screenComment), { leave: true }, 'unticked means not on the boards');
  assert.deepEqual(Study.parseProfileForm({ join: '1', show: 'anon', faculty: 'sci', major: 'CSC05', year: '2' }, known, screenComment).profile,
    { display_name: '', show_name: 0, faculty: 'sci', major: 'CSC05', year: 2, name_fx: '' });
  assert.ok(Study.parseProfileForm({ join: '1', show: 'name', display_name: 'A' }, known, screenComment).error, 'too short');
  assert.ok(Study.parseProfileForm({ join: '1', show: 'name', display_name: 'call 082 123 4567' }, known, screenComment).error, 'contact details');
  assert.ok(Study.parseProfileForm({ join: '1', show: 'name', display_name: 'kak lecturer' }, known, screenComment).error, 'insults');
  const ok = Study.parseProfileForm({ join: '1', show: 'name', display_name: '  Thandi   M ', faculty: 'law', major: 'CSC05', year: '9' }, known, screenComment).profile;
  assert.deepEqual(ok, { display_name: 'Thandi M', show_name: 1, faculty: '', major: '', year: null, name_fx: '' }, 'unknown faculty, major and year are dropped');
  assert.ok(Study.parseProfileForm({ join: '1', show: 'name', display_name: 'Thandi', name_fx: 'gold' }, known, screenComment).error, 'a name style needs the rank that unlocks it');
  assert.equal(Study.parseProfileForm({ join: '1', show: 'name', display_name: 'Thandi', name_fx: 'gold' }, { ...known, fx: (fx) => fx === 'gold' }, screenComment).profile.name_fx, 'gold');
});

test('real hours per course: the median week of students who track it, from 5 students', () => {
  const today = '2027-04-30';
  // started 28 days ago (4 weeks), each with a different habit: 4, 6, 7, 8 and 20 hours a week
  const rows = [4, 6, 7, 8, 20].flatMap((h, i) => [
    { user_id: i + 1, day: '2027-04-03', minutes: h * 60 },
    { user_id: i + 1, day: '2027-04-20', minutes: h * 3 * 60 },
  ]);
  assert.deepEqual(Study.courseHours(rows, today), { students: 5, hours: 7 }, 'the median, so one 20-hour student barely moves it');
  const newcomer = { user_id: 9, day: '2027-04-25', minutes: 600 };
  assert.deepEqual(Study.courseHours([...rows, newcomer], today), { students: 5, hours: 7 }, 'under two weeks of tracking is left out');
  assert.equal(Study.courseHours(rows.filter((r) => r.user_id !== 5), today), null, 'four students are too few to show');
  const six = [...rows, { user_id: 6, day: '2027-04-03', minutes: 9 * 4 * 60 }];
  assert.equal(Study.courseHours(six, today).hours, 7.5, 'an even count averages the middle two, to the half hour');
});

test('admin password: only a scrypt hash is stored, and checking it is all-or-nothing', () => {
  const stored = Admin.hashPassword('correct horse battery staple');
  assert.ok(Admin.isValidHash(stored));
  assert.match(stored, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.doesNotMatch(stored, /horse/, 'the password itself is never in the stored value');
  assert.equal(Admin.checkPassword('correct horse battery staple', stored), true);
  assert.equal(Admin.checkPassword('correct horse battery stapl', stored), false);
  assert.equal(Admin.checkPassword('', stored), false);
  assert.notEqual(Admin.hashPassword('same'), Admin.hashPassword('same'), 'a new salt every time');
  for (const bad of ['', 'plain-text-password', 'scrypt$zz$zz', `scrypt$${'a'.repeat(32)}$short`]) assert.equal(Admin.checkPassword('x', bad), false, bad);
});

test('streak milestones', () => {
  assert.equal(Study.milestone(7), '7 days. A full week.');
  assert.equal(Study.milestone(8), null);
  assert.deepEqual(Object.keys(Study.MILESTONES).map(Number), [3, 7, 14, 30, 50, 100, 200, 365]);
});

test('test data: a streak of n days, six months of history, and session rows', () => {
  const TD = require('../src/testdata');
  const streak = TD.streakDays(5, '2027-03-10', TD.seeded(7));
  assert.deepEqual(streak.map((d) => d.day), ['2027-03-06', '2027-03-07', '2027-03-08', '2027-03-09', '2027-03-10']);
  assert.ok(streak.every((d) => d.minutes >= 30 && d.minutes <= 95), 'every day counts for the streak');
  const terms = require('../data/terms.json').years;
  const totals = Study.dayTotals(streak.map((d) => ({ day: d.day, course: '', credited_sec: d.minutes * 60 })));
  assert.equal(Study.streak(totals, '2027-03-10', terms).current, 5);

  const history = TD.historyDays('2027-03-10', 182, TD.seeded(3));
  assert.deepEqual(history, TD.historyDays('2027-03-10', 182, TD.seeded(3)), 'the same seed gives the same history');
  assert.ok(history.length > 100 && history.length < 160, `${history.length} days with study`);
  assert.equal(history[history.length - 1].day <= '2027-03-10', true);

  const { PROGRAMMES, FACULTIES } = require('../src/planner');
  for (const s of TD.FAKE_STUDENTS) {
    assert.ok(FACULTIES[s.faculty], `${s.faculty} is a faculty`);
    assert.ok(!s.major || PROGRAMMES.has(`${s.faculty}:${s.major}`), `${s.faculty}:${s.major} is a programme`);
    assert.equal(screenComment(s.name || 'ok name').action, 'publish', s.name);
  }
  assert.match(TD.fakeEmail(0), /^test-student-1@kwaai\.invalid$/);
  const row = TD.sessionRow(4, 'uct', 'CSC1015F', '2027-03-10', 200);
  assert.deepEqual([row.credited_sec, row.planned_min, Study.saDay(row.started_at)], [12000, 120, '2027-03-10']);
});

test('recaps: last week against the week before, and a semester for Wrapped', () => {
  const terms = require('../data/terms.json').years;
  const s = (day, course, min) => ({ day, course, credited_sec: min * 60 });
  const totals = Study.dayTotals([
    s('2027-03-03', 'MAM1031F', 50), // the week before last
    s('2027-03-09', 'CSC1015F', 60), s('2027-03-09', 'MAM1031F', 30), s('2027-03-10', 'CSC1015F', 45), // last week
    s('2027-03-15', 'CSC1015F', 100), // this week: not in the recap
  ]);
  assert.deepEqual(Study.weekRecap(totals, '2027-03-17'), {
    from: '2027-03-08', to: '2027-03-14', minutes: 135, days: 2,
    courses: [{ code: 'CSC1015F', minutes: 105 }, { code: 'MAM1031F', minutes: 30 }],
    bestDay: { day: '2027-03-09', minutes: 90 }, before: 50, change: 170,
  });
  assert.equal(Study.weekRecap(totals, '2027-05-17'), null, 'nothing in either week');
  assert.equal(Study.weekRecap(totals, '2027-03-10').change, null, 'no week before to compare with');
  const w = Study.wrapped(totals, '2027-02-08', '2027-03-17', terms);
  assert.deepEqual([w.minutes, w.days, w.longest, w.courses[0].code], [285, 4, 2, 'CSC1015F']);
});

test('groups: names and join codes', () => {
  assert.deepEqual(Study.cleanName('  Res  study   squad ', 40, screenComment), { name: 'Res study squad' });
  assert.ok(Study.cleanName('x', 40, screenComment).error);
  assert.ok(Study.cleanName('y'.repeat(41), 40, screenComment).error);
  assert.ok(Study.cleanName('whatsapp 082 123 4567', 40, screenComment).error);
  const code = Study.groupCode(Buffer.from([0, 31, 32, 255, 100, 7, 8, 9, 10]));
  assert.equal(code, 'A9A9EHJK');
  assert.match(Study.groupCode(require('node:crypto').randomBytes(8)), /^[A-HJ-NP-Z2-9]{8}$/, 'no 0, O, 1 or I');
});

test('study dashboard: heatmap weeks, totals and weekly goals', () => {
  assert.deepEqual([0, 1, 29, 30, 59, 60, 119, 120, 600].map(Study.levelOf), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  const totals = Study.dayTotals([
    { day: '2027-03-01', course: 'CSC1015F', credited_sec: 3000 }, // Monday
    { day: '2027-03-03', course: 'MAM1031F', credited_sec: 1800 },
    { day: '2027-02-27', course: 'CSC1015F', credited_sec: 600 }, // the Saturday before
  ]);
  const weeks = Study.heatmap(totals, '2027-03-03');
  assert.equal(weeks.length, 52);
  assert.equal(weeks[0][0].day, '2026-03-09', 'starts on a Monday 51 weeks before this week');
  assert.deepEqual(weeks[51].map((d) => d && d.minutes), [50, 0, 30, null, null, null, null], 'days after today are empty');
  assert.equal(weeks[51][0].level, 2);
  assert.deepEqual(Study.summary(totals, '2027-03-03'), { today: 30, week: 80, month: 80, weekCourses: { CSC1015F: 50, MAM1031F: 30 } });
  const weeksOf = (t) => ({ s1: 16, s2: 14 }[t]);
  assert.equal(Study.weeklyGoal({ code: 'CSC1015F', credits: 18 }, weeksOf), 11);
  assert.equal(Study.weeklyGoal({ code: 'CSC1016S', credits: 18 }, weeksOf), 13);
  assert.equal(Study.weeklyGoal({ code: 'MAM1000W', credits: 36 }, weeksOf), 12);
  assert.equal(Study.weeklyGoal({ code: 'XYZ1000F', credits: null }, weeksOf), null);
});

// ---- end to end: sign in, review, report, moderate ----

let server;
let base;
let db; // the app's database, so tests can move a timer's clock back instead of waiting
before(async () => {
  db = openDb(':memory:');
  seed(db, { samples: true });
  server = createApp(db, { moderators: new Set(['mod001@myuct.ac.za', 'mod002@myuct.ac.za']), devMode: true }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

// A tiny browser: keeps cookies and adds the CSRF token to every POST, like the real forms do.
function browser(root = () => base) {
  const jar = {};
  const remember = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; } return res; };
  const cookie = () => Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
  const get = async (p) => remember(await fetch(root() + p, { headers: { cookie: cookie() }, redirect: 'manual' }));
  const post = async (p, body, { csrf = true, headers = {} } = {}) => {
    if (!jar.csrf) await get('/');
    // the sign-in form's "I'm 18 or older and agree" box is ticked, like a real student would; tests can untick it
    const data = new URLSearchParams(Object.entries({ ...(p === '/login' ? { agree: '1' } : {}), ...body, ...(csrf ? { _csrf: jar.csrf } : {}) }).filter(([, v]) => v !== undefined));
    return remember(await fetch(root() + p, { method: 'POST', body: data, headers: { cookie: cookie(), ...headers }, redirect: 'manual' }));
  };
  const text = async (p) => (await get(p)).text();
  // dev mode shows the emailed link on screen; opening it shows a button, and pressing it signs you in
  const signIn = async (email) => {
    const page = await (await post('/login', { email })).text();
    const path = new URL(/href="(http[^"]+\/auth\/[a-f0-9]+)"/.exec(page)[1]).pathname;
    await get(path);
    return post(path, {});
  };
  return { get, post, text, signIn, jar };
}

test('only @myuct.ac.za emails can sign in', async () => {
  assert.equal((await browser().post('/login', { email: 'someone@gmail.com' })).status, 400);
  const unticked = await browser().post('/login', { email: 'age001@myuct.ac.za', agree: undefined });
  assert.equal(unticked.status, 400, 'signing in needs the 18+ and terms box ticked');
  assert.match(await unticked.text(), /18 or older/);
});

test('posts without a valid CSRF token are refused', async () => {
  const b = browser();
  assert.equal((await b.post('/takedown', { name: 'x', email: 'x@y.z', details: 'x' }, { csrf: false })).status, 403);
  assert.match(await b.text('/rules'), /x/); // sanity: normal pages still work
  const page = await b.text('/takedown');
  assert.match(page, new RegExp(`name="_csrf" value="${b.jar.csrf}"`), 'forms carry the token');
  // real browsers send other cookies first
  const res = await fetch(base + '/takedown', { method: 'POST', redirect: 'manual', headers: { cookie: `other=1; csrf=${b.jar.csrf}` },
    body: new URLSearchParams({ _csrf: b.jar.csrf, name: 'x', email: 'bad', details: 'x' }) });
  assert.equal(res.status, 400, 'token accepted when csrf is not the first cookie (400 = form validation, not 403)');
});

test('security headers are set', async () => {
  const res = await fetch(base + '/');
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('student reviews, report hides it, moderator restores it', async () => {
  const student = browser();
  await student.signIn('abcxyz001@myuct.ac.za');
  const good = { lecturer_id: 'none', year: String(new Date().getFullYear()), teaching: 5, engagement: 5, exams: 4, support: 5, difficulty: 3, workload: 3, body: 'Demos in lectures are the best part', agree: '1' };

  assert.equal((await student.post('/courses/CSC1016S/review', good)).status, 303);
  assert.equal((await student.post('/courses/CSC1016S/review', good)).status, 400, 'second review for same lecturer/year is refused');

  const anon = browser();
  let page = await anon.text('/courses/CSC1016S');
  assert.match(page, /Demos in lectures are the best part/);
  assert.doesNotMatch(page, /abcxyz001/, 'author email never shown');
  const id = /id="review-(\d+)"[\s\S]*?Demos in lectures/.exec(page)[1];

  const loggedOut = await anon.post(`/reviews/${id}/report`, { reason: 'defamation' });
  assert.match(loggedOut.headers.get('location'), /^\/login\?next=%2Fcourses%2FCSC1016S/, 'reporting needs a sign-in');
  assert.match(await anon.text('/courses/CSC1016S'), /Demos in lectures/, 'an anonymous report hides nothing');
  const reader = browser();
  await reader.signIn('rep001@myuct.ac.za');
  assert.equal((await reader.post(`/reviews/${id}/report`, { reason: 'defamation' })).status, 303);
  assert.doesNotMatch(await anon.text('/courses/CSC1016S'), /Demos in lectures/, 'serious report hides the review immediately');

  assert.equal((await student.get('/mod')).status, 404, 'students cannot moderate');
  const mod = browser();
  await mod.signIn('mod001@myuct.ac.za');
  assert.match(await mod.text('/mod'), /Demos in lectures/);
  assert.equal((await mod.post(`/mod/reviews/${id}/approve`, {})).status, 303);
  assert.match(await anon.text('/courses/CSC1016S'), /Demos in lectures/);
});

test('rule-breaking comments are held, contact details rejected', async () => {
  const student = browser();
  await student.signIn('def001@myuct.ac.za');
  const review = { lecturer_id: 'none', teaching: 2, engagement: 2, exams: 2, support: 2, difficulty: 5, workload: 5, agree: '1', year: '2025' };
  assert.equal((await student.post('/courses/MEC2047F/review', { ...review, body: 'whatsapp me 0821234567' })).status, 400);
  assert.equal((await student.post('/courses/MEC2047F/review', { ...review, body: 'he is an idiot honestly' })).status, 303);
  const page = await student.text('/courses/MEC2047F');
  assert.doesNotMatch(page, /idiot/);
  assert.match(page, /waiting for a moderator/);
});

test('a removal request without an account goes to a moderator and the review stays up', async () => {
  const b = browser();
  const id = /id="review-(\d+)"/.exec(await b.text('/courses/MAM1020F'))[1];
  const res = await b.post('/takedown', { review_id: id, name: 'A Lecturer', email: 'lect@uct.ac.za', relation: 'The lecturer or staff member it is about', details: 'Not accurate' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /stays up until a moderator/);
  assert.match(await b.text('/courses/MAM1020F'), new RegExp(`id="review-${id}"`), 'anyone can type an email, so it is not proof');
  assert.ok(db.prepare(`SELECT 1 FROM takedowns WHERE review_id = ? AND status = 'open'`).get(Number(id)), 'the request is queued');
});

// its own server: the shared one is close to its sign-in rate limit
test('a removal request from a signed-in staff account hides the review straight away', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const add = () => String(sdb.prepare(`INSERT INTO reviews (course, year, teaching, engagement, exams, support, difficulty, workload, overall, body)
    VALUES ('MAM1021S', 2026, 2, 2, 2, 2, 4, 4, 2, 'Hard to follow')`).run().lastInsertRowid);
  const [id, other] = [add(), add()];
  const b = newBrowser();
  await b.signIn('removal.staff@uct.ac.za');
  assert.match(await b.text(`/takedown?review=${id}`), /value="removal\.staff@uct\.ac\.za"/, 'the reply address is filled in from the account');
  const res = await b.post('/takedown', { review_id: id, name: 'Dr A Staff', email: 'removal.staff@uct.ac.za', relation: 'The lecturer or staff member it is about', details: 'Not accurate' });
  assert.match(await res.text(), /hidden while a moderator looks at it/);
  // the status, not the course page: with two reviews the page shows no review cards at all (the small-class rule)
  const status = (rid) => sdb.prepare('SELECT status FROM reviews WHERE id = ?').get(Number(rid)).status;
  assert.equal(status(id), 'held');

  const student = newBrowser();
  await student.signIn('notstaff001@myuct.ac.za');
  await student.post('/takedown', { review_id: other, name: 'A Student', email: 'notstaff001@myuct.ac.za', details: 'Please remove' });
  assert.equal(status(other), 'published', 'a student account does not hide it');
}));

test('the removal form never shows the text of a hidden or removed review', async () => {
  const add = (status) => Number(db.prepare(`INSERT INTO reviews (course, year, teaching, engagement, exams, support, difficulty, workload, overall, body, status)
    VALUES ('AGE1002S', 2026, 2, 2, 2, 2, 3, 3, 2, ?, ?)`).run(`TEXT-OF-${status}`, status).lastInsertRowid);
  const held = add('held');
  const published = add('published');
  const removed = add('removed');
  const b = browser();
  const heldPage = await b.text(`/takedown?review=${held}`);
  assert.doesNotMatch(heldPage, /TEXT-OF-held/, 'a held review is hidden: its text must not be readable here');
  assert.match(heldPage, new RegExp(`Review #${held} on AGE1002S`), 'it still says which review the request is about');
  assert.match(await b.text(`/takedown?review=${published}`), /TEXT-OF-published/, 'a live review is quoted, as before');
  assert.doesNotMatch(await b.text(`/takedown?review=${removed}`), /TEXT-OF-removed/);
  // the form shown again after a mistake loads the review without a status check, so check it there too
  for (const id of [held, removed]) {
    const again = await b.post('/takedown', { review_id: id, name: '', email: '', details: '' });
    assert.equal(again.status, 400);
    assert.doesNotMatch(await again.text(), /TEXT-OF-(held|removed)/);
  }
});

test('pages render', async () => {
  for (const p of ['/', '/courses', '/courses?dept=MEC&q=dyn', '/rankings?cat=hardest&dept=EEE', '/rules', '/takedown', '/lecturers/1']) {
    assert.equal((await fetch(base + p)).status, 200, p);
  }
  assert.equal((await fetch(`${base}/courses/NOPE123X`)).status, 404);
});

test('lecturers are never ranked and their pages stay out of search engines', async () => {
  const lecturerPage = await fetch(`${base}/lecturers/1`);
  assert.equal(lecturerPage.headers.get('x-robots-tag'), 'noindex', 'a named person\'s scores should not turn up when someone searches their name');
  assert.equal((await fetch(`${base}/courses`)).headers.get('x-robots-tag'), null, 'course pages can still be found');
  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Disallow: \/mod/);
  const ranked = await (await fetch(`${base}/rankings?cat=lowest&kind=lecturer`)).text();
  assert.doesNotMatch(ranked, /href="\/lecturers\/\d+" class="rank-name"/, 'an old lecturer ranking link shows courses instead');
  assert.doesNotMatch(ranked, /kind=lecturer/, 'no way to switch to ranking lecturers');
});

test('scores built from sample reviews are badged wherever they appear', async () => {
  for (const p of ['/courses?q=EEE3099S', '/courses/EEE3099S', '/rankings?cat=best']) {
    assert.match(await (await fetch(base + p)).text(), /class="badge sample"/, p);
  }
  // a course with no sample reviews gets no badge on its card
  assert.doesNotMatch(await (await fetch(`${base}/courses?q=APG4001S`)).text(), /<main[\s\S]*class="badge sample"/);
});

test('reports are rate limited per student', async () => {
  const b = browser();
  await b.signIn('rep002@myuct.ac.za');
  const id = /id="review-(\d+)"/.exec(await b.text('/courses/EEE3099S'))[1];
  const statuses = [];
  for (let i = 0; i < 32; i++) statuses.push((await b.post(`/reviews/${id}/report`, { reason: 'spam' })).status);
  assert.ok(statuses.includes(429), `expected a 429, got ${statuses}`);
});

test('TRUST_PROXY from the environment is a hop count, not an address list', () => {
  const trust = (v) => createApp(openDb(':memory:'), { trustProxy: v }).get('trust proxy');
  assert.equal(trust('1'), 1);
  assert.equal(trust('0'), 0);
  assert.equal(trust('loopback'), 'loopback');
});

test('review limits are per student, so classmates on the same Wi-Fi are not blocked', async () => {
  const review = (course, year) => ({ lecturer_id: 'none', year: String(year), teaching: 3, engagement: 3, exams: 3, support: 3, difficulty: 3, workload: 3, agree: '1', _course: course });
  const busy = browser();
  await busy.signIn('stu001@myuct.ac.za');
  const statuses = [];
  for (const course of ['CHE1007S', 'CIV3042F']) {
    for (let year = 2020; year <= 2025; year++) statuses.push((await busy.post(`/courses/${course}/review`, review(course, year))).status);
  }
  assert.equal(statuses.at(-1), 429, `11th+ review from one student is limited: ${statuses}`);
  const classmate = browser(); // same IP
  await classmate.signIn('stu002@myuct.ac.za');
  assert.equal((await classmate.post('/courses/CHE1007S/review', review('CHE1007S', 2025))).status, 303);
});

test('production sign-in emails the link built from BASE_URL and never shows it', async () => {
  const sent = [];
  const db = openDb(':memory:');
  seed(db, { samples: false });
  const prod = createApp(db, { devMode: false, baseUrl: 'https://lekker.example', sendLoginEmail: async (to, { link, code }) => sent.push({ to, link, code }) }).listen(0);
  await new Promise((r) => prod.once('listening', r));
  const b = browser(() => `http://localhost:${prod.address().port}`);
  const page = await (await b.post('/login', { email: 'ghi001@myuct.ac.za' })).text();
  assert.equal(sent.length, 1);
  assert.match(sent[0].link, /^https:\/\/lekker\.example\/auth\/[a-f0-9]{64}$/);
  assert.match(sent[0].code, /^\d{6}$/);
  assert.doesNotMatch(page, /\/auth\//, 'link is not shown on the page');
  assert.ok(!page.includes(sent[0].code), 'code is not shown on the page');
  prod.close();
});

test('demo with an email service set up sends real emails and shows nothing on screen', async (t) => {
  const sent = [];
  const db = openDb(':memory:');
  seed(db, { samples: false });
  const demo = createApp(db, { devMode: true, baseUrl: 'https://demo.example', sendLoginEmail: async (to, d) => sent.push(d) }).listen(0);
  t.after(() => demo.close());
  await new Promise((r) => demo.once('listening', r));
  const b = browser(() => `http://localhost:${demo.address().port}`);
  const page = await (await b.post('/login', { email: 'dem001@myuct.ac.za' })).text();
  assert.equal(sent.length, 1);
  assert.doesNotMatch(page, /\/auth\/|class="card dev"/);
});

test('launch safety: one live code per address, guess cap across IPs, daily email cap, report and takedown abuse', async (t) => {
  const sent = [];
  const db = openDb(':memory:');
  seed(db, { samples: true });
  const app = createApp(db, { devMode: true, trustProxy: '1', baseUrl: 'https://kwaai.example', emailDailyCap: 3, moderators: new Set(['mod009@myuct.ac.za']), sendLoginEmail: async (to, d) => sent.push(d) }).listen(0);
  t.after(() => app.close());
  await new Promise((r) => app.once('listening', r));
  const root = () => `http://localhost:${app.address().port}`;

  // asking again replaces the code: the first email's code stops working, its link doesn't
  const b = browser(root);
  await b.post('/login', { email: 'one001@myuct.ac.za' });
  await b.post('/login', { email: 'one001@myuct.ac.za' });
  const [first, second] = sent;
  assert.equal((await b.post('/login/code', { email: 'one001@myuct.ac.za', code: first.code === second.code ? '999999' : first.code })).status, 400, 'old code is dead');
  const firstPath = new URL(first.link).pathname;
  assert.equal((await browser(root).get(firstPath)).status, 200, 'old link still works');
  assert.equal((await b.post('/login/code', { email: 'one001@myuct.ac.za', code: second.code })).status, 303);

  // 20 wrong guesses an hour per address across every IP; then codes pause but the link still signs you in
  const victim = browser(root);
  await victim.post('/login', { email: 'vic001@myuct.ac.za' });
  const real = sent.at(-1);
  const wrong = real.code === '000000' ? '111111' : '000000';
  const statuses = [];
  // each guess from a different IP, so only the per-address cap can stop them
  const from = (i) => ({ headers: { 'x-forwarded-for': `10.0.${Math.floor(i / 250)}.${i % 250}` } });
  for (let i = 0; i < 21; i++) statuses.push((await browser(root).post('/login/code', { email: 'vic001@myuct.ac.za', code: wrong }, from(i))).status);
  assert.deepEqual([statuses.slice(0, 20).every((s) => s === 400), statuses[20]], [true, 429], String(statuses));
  const paused = await browser(root).post('/login/code', { email: 'vic001@myuct.ac.za', code: real.code }, from(99));
  assert.match(await paused.text(), /Use the &quot;Sign in to Kwaai&quot; button|Use the "Sign in to Kwaai" button/);
  const linkPath = new URL(real.link).pathname;
  await victim.get(linkPath);
  assert.equal((await victim.post(linkPath, {})).status, 303, 'the link still signs the student in');

  // the daily cap (3 here, 280 by default) stops sending with a clear message
  const capped = await browser(root).post('/login', { email: 'cap001@myuct.ac.za' });
  assert.equal(capped.status, 503);
  assert.match(await capped.text(), /today&#39;s limit|today's limit/);
  assert.equal(sent.length, 3);

  // three instant hides a day per student, then serious reports wait for a second reporter
  const ids = db.prepare(`SELECT id FROM reviews WHERE status = 'published' ORDER BY id LIMIT 5`).all().map((r) => r.id);
  const reporter = browser(root);
  db.prepare(`INSERT INTO users (email) VALUES ('rep001@myuct.ac.za')`).run();
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'rep001@myuct.ac.za'`).get().id;
  const sid = 'ab'.repeat(32); // a session made directly, since today's emails are used up
  db.prepare(`INSERT INTO sessions (hash, user_id, expires) VALUES (?, ?, ?)`).run(require('node:crypto').createHash('sha256').update(sid).digest('hex'), uid, Date.now() + 3_600_000);
  reporter.jar.sid = sid;
  for (const id of ids.slice(0, 4)) await reporter.post(`/reviews/${id}/report`, { reason: 'defamation' });
  const status = (id) => db.prepare('SELECT status FROM reviews WHERE id = ?').get(id).status;
  assert.deepEqual(ids.slice(0, 4).map(status), ['held', 'held', 'held', 'published']);

  // once a moderator puts a review back, a takedown request doesn't hide it again
  db.prepare(`INSERT INTO mod_log (review_id, action, moderator) VALUES (?, 'approve', 'mod009@myuct.ac.za')`).run(ids[4]);
  const td = await browser(root).post('/takedown', { review_id: String(ids[4]), name: 'A Person', email: 'a@example.com', details: 'Please remove' });
  assert.match(await td.text(), /A moderator will look at your request/);
  assert.equal(status(ids[4]), 'published');
});

test('the lecturer demo: one tap gives each visitor their own made-up class, deleted after 48 hours', async (t) => {
  assert.equal((await fetch(`${base}/demo`)).status, 404, 'there is no demo outside demo mode');
  const sdb = openDb(':memory:');
  seedDemo(sdb);
  const srv = createApp(sdb, { devMode: false, demoMode: true }).listen(0);
  t.after(() => srv.close());
  await new Promise((r) => srv.once('listening', r));
  const root = () => `http://localhost:${srv.address().port}`;
  assert.equal((await fetch(`${root()}/`, { redirect: 'manual' })).headers.get('location'), '/demo', 'a visitor lands on the demo page');
  assert.match(await (await fetch(`${root()}/demo`)).text(), /Try it as a lecturer/);

  const start = async () => {
    const b = browser(root);
    const res = await b.post('/demo/start', {});
    assert.equal(res.status, 303);
    const where = res.headers.get('location');
    assert.match(where, /^\/classes\/\d+$/, 'straight into their class');
    return { b, classId: Number(where.split('/').pop()) };
  };
  const a = await start();
  const page = await a.b.text(`/classes/${a.classId}`);
  assert.match(page, /<dt>Students<\/dt><dd>18/, '14 students on Kwaai and 4 more on the class list');
  const owner = sdb.prepare(`SELECT u.email, u.role FROM classes c JOIN users u ON u.id = c.owner_id WHERE c.id = ?`).get(a.classId);
  assert.match(owner.email, /^demo-[a-f0-9]{12}@kwaai\.invalid$/, 'a throwaway address that can never get email');
  assert.equal(owner.role, 'staff');
  assert.equal(sdb.prepare(`SELECT course FROM classes WHERE id = ?`).get(a.classId).course, 'EXS1001F', 'on a made-up course');

  const b = await start();
  assert.notEqual(a.classId, b.classId);
  assert.equal((await a.b.get(`/classes/${b.classId}`)).status, 404, 'nobody sees another visitor\'s class');

  // two days later the first sandbox is gone, the second (made just now) stays
  const token = owner.email.slice(5, 17);
  sdb.prepare(`UPDATE users SET created_at = datetime('now', '-49 hours') WHERE email LIKE ?`).run(`demo-${token}%`);
  cleanUp(sdb);
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM users WHERE email LIKE ?`).get(`demo-${token}%`).n, 0, 'the visitor and their made-up students are deleted');
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM classes WHERE id = ?`).get(a.classId).n, 0);
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM classes WHERE id = ?`).get(b.classId).n, 1);
});

test('the student demo: one tap signs in a made-up student who can vote, deleted with their vote after 48 hours', async (t) => {
  const sdb = openDb(':memory:');
  seedDemo(sdb);
  const srv = createApp(sdb, { devMode: false, demoMode: true }).listen(0);
  t.after(() => srv.close());
  await new Promise((r) => srv.once('listening', r));
  const b = browser(() => `http://localhost:${srv.address().port}`);
  assert.match(await b.text('/demo'), /Try it as a student/);
  const res = await b.post('/demo/student', {});
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/', 'straight onto the student hub');
  const me = sdb.prepare(`SELECT id, email, role FROM users WHERE email LIKE 'demo-%' AND role = 'student'`).get();
  assert.match(me.email, /^demo-[a-f0-9]{12}@kwaai\.invalid$/, 'a throwaway address that can never get email');
  assert.match(await b.text('/'), /Sign out/, 'signed in');

  assert.equal((await b.post('/courses/EXS1001F/verdict', { lekker: '1', year: String(new Date().getFullYear()), tip: 'Do the weekly problems.' })).status, 303);
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM verdicts WHERE user_id = ?`).get(me.id).n, 1, 'the vote counts');

  sdb.prepare(`UPDATE users SET created_at = datetime('now', '-49 hours') WHERE id = ?`).run(me.id);
  cleanUp(sdb);
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM users WHERE id = ?`).get(me.id).n, 0, 'the made-up student is deleted');
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM verdicts WHERE user_id = ?`).get(me.id).n, 0, 'and their vote with them');
});

test('the demo catalogue is made up: no real course or staff name, and two reviews waiting for a moderator', () => {
  const fs = require('node:fs');
  const db = openDb(':memory:');
  const started = Date.now();
  seedDemo(db);
  const ms = Date.now() - started;
  const realStaff = new Set(JSON.parse(fs.readFileSync('data/staff-2026.json', 'utf8')).staff.map((s) => s.name));
  const realCodes = new Set(fs.readdirSync('data').filter((f) => /^courses-.*\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(`data/${f}`, 'utf8')).courses.map((c) => c.code)));
  const lecturers = db.prepare('SELECT name FROM lecturers').all().map((r) => r.name);
  const codes = db.prepare('SELECT code FROM courses').all().map((r) => r.code);
  assert.equal(lecturers.length, 8);
  assert.equal(codes.length, 12);
  assert.deepEqual(lecturers.filter((n) => realStaff.has(n)), [], 'no real staff member appears in the demo');
  assert.deepEqual(codes.filter((c) => realCodes.has(c)), [], 'no real course either');
  assert.ok(db.prepare(`SELECT COUNT(*) AS n FROM reviews WHERE status = 'published'`).get().n >= 50, 'enough reviews to look alive');
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM reviews WHERE status = 'held'`).get().n, 2, 'two show what a moderator sees');
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM lecturers WHERE is_sample = 0`).get().n, 0, 'every lecturer is marked made up');
  assert.ok(ms < 1000, `seeded in ${ms} ms, so a cold start doesn't wait on it`);
});

test('demo mode: out of search engines, says it is made up, no email sign-in, and a health check', async (t) => {
  const sdb = openDb(':memory:');
  const demo = createApp(sdb, { devMode: false, demoMode: true }).listen(0);
  t.after(() => demo.close());
  await new Promise((r) => demo.once('listening', r));
  const root = `http://localhost:${demo.address().port}`;
  const home = await fetch(`${root}/`);
  assert.equal(home.headers.get('x-robots-tag'), 'noindex', 'every page is kept out of search engines');
  assert.match(await home.text(), /Demo\.<\/strong> Every lecturer, student, course and review here is made up\./);
  assert.match(await (await fetch(`${root}/robots.txt`)).text(), /Disallow: \/\s*$/);
  assert.match(await (await fetch(`${root}/login`)).text(), /doesn&#39;t need an account|doesn't need an account/);
  const b = browser(() => root);
  const tried = await b.post('/login', { email: 'someone001@myuct.ac.za' });
  assert.equal(tried.status, 404, 'email sign-in is off: nobody can sign in as a real address');
  assert.doesNotMatch(await tried.text(), /\/auth\/[a-f0-9]{64}/);
  const health = await fetch(`${root}/healthz`);
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'ok');

  const normal = await fetch(`${base}/`);
  assert.equal(normal.headers.get('x-robots-tag'), null, 'without demo mode nothing changes');
  assert.doesNotMatch(await normal.text(), /Every lecturer, student, course and review here is made up/);
  assert.equal((await fetch(`${base}/healthz`)).status, 200, 'the health check is always there, for keep-alive pings');
});

test('the top bar mentions sample data only on a site that has some', () => withAdminServer({}, async ({ browser: newBrowser }) => {
  assert.match(await (await fetch(`${base}/rules`)).text(), /are demo data/, 'the shared test site is seeded with samples');
  const page = await newBrowser().text('/rules');
  assert.match(page, /Unofficial student project/);
  assert.doesNotMatch(page, /are demo data/, 'production has none, so it says nothing about them');
}));

test('the hourly clean-up deletes a pasted class list 30 days after its year, keeping members', () => {
  const sdb = openDb(':memory:');
  const owner = sdb.prepare(`INSERT INTO users (email, role) VALUES ('owner@uct.ac.za', 'staff')`).run().lastInsertRowid;
  const addClass = (year, code) => sdb.prepare(`INSERT INTO classes (uni, course, year, name, code, owner_id, goal_week_min) VALUES ('uct', 'CSC1015F', ?, 'x', ?, ?, 360)`).run(year, code, owner).lastInsertRowid;
  const old = addClass(2025, 'OLDCLASS');
  const current = addClass(2026, 'NEWCLASS');
  const row = sdb.prepare(`INSERT INTO class_roster (class_id, number, source) VALUES (?, ?, ?)`);
  row.run(old, 'LISTED001', 'list');
  row.run(old, 'JOINED001', 'joined');
  row.run(current, 'LISTED002', 'list');
  const rows = () => sdb.prepare('SELECT number FROM class_roster ORDER BY number').all().map((r) => r.number);
  cleanUp(sdb, Date.parse('2026-01-30T12:00:00Z'));
  assert.deepEqual(rows(), ['JOINED001', 'LISTED001', 'LISTED002'], 'kept until 30 days after the year ends');
  cleanUp(sdb, Date.parse('2026-01-31T12:00:00Z'));
  assert.deepEqual(rows(), ['JOINED001', 'LISTED002'], 'then the pasted list goes, without anyone opening the class');
});

test('the sign-in form does not tell a stranger that an address was suspended', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  sdb.prepare(`INSERT INTO users (email, banned) VALUES ('bnd001@myuct.ac.za', 1)`).run();
  const res = await newBrowser().post('/login', { email: 'bnd001@myuct.ac.za' });
  assert.equal(res.status, 200);
  const page = await res.text();
  assert.doesNotMatch(page, /suspended/, 'anyone can type an address, so the form must look the same for every one');
  assert.match(page, /Check your inbox/);
  // the owner of the inbox finds out once they use the code or link
  const owner = newBrowser();
  const done = await owner.signIn('bnd001@myuct.ac.za');
  assert.equal(done.status, 403);
  assert.match(await done.text(), /Account suspended/);
}));

test('wrong admin passwords from other connections cannot lock the admin out', async (t) => {
  const sdb = openDb(':memory:');
  const srv = createApp(sdb, { devMode: true, trustProxy: '1', adminPasswordHash: Admin.hashPassword('test-only-password-123') }).listen(0);
  t.after(() => srv.close());
  await new Promise((r) => srv.once('listening', r));
  const b = browser(() => `http://localhost:${srv.address().port}`);
  const from = (ip) => ({ headers: { 'x-forwarded-for': ip } });
  // 20 wrong tries, 5 from each of four connections (the most each may make in 15 minutes)
  for (const ip of ['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4'])
    for (let i = 0; i < 5; i++) await b.post('/admin/login', { username: 'kwaai', password: 'wrong-password' }, from(ip));
  const res = await b.post('/admin/login', { username: 'kwaai', password: 'test-only-password-123' }, from('10.0.0.9'));
  assert.equal(res.status, 303, 'the admin, on their own connection, still gets in');
});

test("on Fly, rate limits see the visitor's IP, not the app's own address that Fly adds after it", async (t) => {
  const fs = require('node:fs');
  const hops = /^\s*TRUST_PROXY = "(\d+)"/m.exec(fs.readFileSync(require('node:path').join(__dirname, '..', 'fly.toml'), 'utf8'))?.[1];
  const srv = createApp(openDb(':memory:'), { devMode: true, trustProxy: hops, adminPasswordHash: Admin.hashPassword('test-only-password-123') }).listen(0);
  t.after(() => srv.close());
  await new Promise((r) => srv.once('listening', r));
  const b = browser(() => `http://localhost:${srv.address().port}`);
  const from = (ip) => ({ headers: { 'x-forwarded-for': `${ip}, 66.0.0.1` } });
  const tryIn = (password, ip) => b.post('/admin/login', { username: 'kwaai', password }, from(ip));
  for (let i = 0; i < 5; i++) await tryIn('wrong-password', '10.0.0.1');
  assert.equal((await tryIn('wrong-password', '10.0.0.1')).status, 429);
  assert.equal((await tryIn('wrong-password', '1.2.3.4, 10.0.0.1')).status, 429, 'a made-up address in front changes nothing');
  assert.equal((await tryIn('test-only-password-123', '10.0.0.2')).status, 303, 'another visitor is not blocked');
});

test('sign in with the emailed code, back to the page you came from', async () => {
  const b = browser();
  const page = await (await b.post('/login', { email: 'cod001@myuct.ac.za', next: '/courses/CSC1015F#verdict' })).text();
  const code = /Code: <strong>(\d{6})<\/strong>/.exec(page)[1];
  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await b.post('/login/code', { email: 'cod001@myuct.ac.za', code: wrong })).status, 400);
  const res = await b.post('/login/code', { email: 'cod001@myuct.ac.za', code: code.slice(0, 3) + ' ' + code.slice(3) });
  assert.equal(res.headers.get('location'), '/courses/CSC1015F#verdict');
  assert.match(await b.text('/account'), /cod001@myuct\.ac\.za|My reviews/);
  assert.equal((await b.post('/login/code', { email: 'cod001@myuct.ac.za', code })).status, 400, 'a code works once');

  // somewhere off-site is never a place to go back to
  const other = browser();
  const p2 = await (await other.post('/login', { email: 'cod002@myuct.ac.za', next: '//evil.example' })).text();
  const c2 = /Code: <strong>(\d{6})<\/strong>/.exec(p2)[1];
  assert.equal((await other.post('/login/code', { email: 'cod002@myuct.ac.za', code: c2 })).headers.get('location'), '/');
});

test('wrong guesses are capped per IP and never burn the real code, and opening the link alone does not sign you in', async () => {
  const b = browser();
  const page = await (await b.post('/login', { email: 'cod003@myuct.ac.za' })).text();
  const code = /Code: <strong>(\d{6})<\/strong>/.exec(page)[1];
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 6; i++) assert.equal((await b.post('/login/code', { email: 'cod003@myuct.ac.za', code: wrong })).status, 400);
  assert.equal((await b.post('/login/code', { email: 'cod003@myuct.ac.za', code })).status, 303, "someone else's wrong guesses don't kill the right code");

  const guesser = browser();
  await guesser.post('/login', { email: 'cod005@myuct.ac.za' });
  const statuses = [];
  for (let i = 0; i < 10; i++) statuses.push((await guesser.post('/login/code', { email: 'cod005@myuct.ac.za', code: '000000' })).status);
  assert.equal(statuses.at(-1), 429, `guessing is capped: ${statuses}`);

  const scanner = browser();
  const p2 = await (await scanner.post('/login', { email: 'cod004@myuct.ac.za' })).text();
  const path = new URL(/href="(http[^"]+\/auth\/[a-f0-9]+)"/.exec(p2)[1]).pathname;
  const first = await scanner.get(path); // what a mail scanner does
  assert.equal(first.status, 200);
  assert.ok(!(first.headers.get('set-cookie') || '').includes('sid='), 'opening the link sets no session');
  assert.match(await (await scanner.get(path)).text(), /signing in as <strong>cod004@myuct\.ac\.za/, 'the link still works after being opened');
  assert.equal((await scanner.post(path, {})).status, 303);
});

test('mangled plan and csrf values give a normal page, not a crash', async () => {
  const b = browser();
  await b.get('/');
  const plan = await fetch(`${base}/plan`, { headers: { cookie: 'plan=%E0%A4%A' }, redirect: 'manual' });
  assert.equal(plan.status, 200);
  // 16 two-byte characters: 32 characters long, 48 bytes
  const res = await fetch(`${base}/takedown`, { method: 'POST', redirect: 'manual', headers: { cookie: `csrf=${b.jar.csrf}`, 'content-type': 'application/x-www-form-urlencoded' }, body: `_csrf=${encodeURIComponent('é'.repeat(32))}` });
  assert.equal(res.status, 403);
});

test('plus-addresses are the same student, so they get one vote', async (t) => {
  const db = openDb(':memory:');
  seed(db, { samples: false });
  const own = createApp(db, { devMode: true, moderators: new Set(['Mod+x@myuct.ac.za']) }).listen(0);
  t.after(() => own.close());
  await new Promise((r) => own.once('listening', r));
  const fresh = () => browser(() => `http://localhost:${own.address().port}`);
  const year = String(new Date().getFullYear());
  const one = fresh();
  await one.signIn('plu001+one@myuct.ac.za');
  const two = fresh();
  await two.signIn('plu001+two@myuct.ac.za');
  await one.post('/courses/CSC2001F/verdict', { lekker: '1', year });
  await two.post('/courses/CSC2001F/verdict', { lekker: '0', year });
  assert.match(await fresh().text('/courses/CSC2001F'), /1 vote so far/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  const mod = fresh();
  await mod.signIn('mod@myuct.ac.za');
  assert.equal((await mod.get('/mod')).status, 200, 'a moderator listed with a +tag still counts');
});

test('suggested lecturers only appear after a moderator approves them', async () => {
  const student = browser();
  await student.signIn('jkl001@myuct.ac.za');
  assert.equal((await student.post('/courses/MEC2047F/suggest-lecturer', { title: 'Dr', name: '<script>' })).status, 400);
  assert.equal((await student.post('/courses/MEC2047F/suggest-lecturer', { title: 'Dr', name: 'Q Newperson' })).status, 303);
  assert.doesNotMatch(await student.text('/courses/MEC2047F/review'), /Dr Q Newperson/);

  const mod = browser();
  await mod.signIn('mod001@myuct.ac.za');
  const id = /\/mod\/suggestions\/(\d+)\/approve/.exec(await mod.text('/mod'))[1];
  assert.equal((await mod.post(`/mod/suggestions/${id}/approve`, {})).status, 303);
  assert.match(await student.text('/courses/MEC2047F/review'), /Dr Q Newperson/);
});

test('students can delete their account and all their reviews', async () => {
  const student = browser();
  await student.signIn('mno001@myuct.ac.za');
  await student.post('/courses/CSC1016S/review', { lecturer_id: 'none', year: '2025', teaching: 4, engagement: 4, exams: 4, support: 4, difficulty: 3, workload: 3, body: 'Delete-me marker review', agree: '1' });
  assert.match(await student.text('/account'), /Delete-me marker review/);
  // first, download everything we hold
  const file = await student.get('/account/data');
  assert.match(file.headers.get('content-disposition'), /attachment/);
  const data = await file.json();
  assert.equal(data.account.email, 'mno001@myuct.ac.za');
  assert.ok(data.account.agreed_at, 'when they agreed to the terms is recorded');
  assert.equal(data.reviews[0].body, 'Delete-me marker review');
  assert.equal((await browser().get('/account/data')).status, 303, 'signed out: no data');
  assert.equal((await student.post('/account/delete', {})).status, 303);
  assert.doesNotMatch(await student.text('/courses/CSC1016S'), /Delete-me marker/);
  assert.equal((await student.get('/account')).status, 303, 'signed out afterwards');
});

test('kwaai-or-nah votes: one per student, result shows from 3 votes, tips can be reported', async (t) => {
  // its own server, so earlier tests haven't used up this IP's report limit
  const db = openDb(':memory:');
  seed(db, { samples: false });
  const own = createApp(db, { moderators: new Set(['mod001@myuct.ac.za']), devMode: true, commentsFrom: 1 }).listen(0);
  t.after(() => own.close());
  await new Promise((r) => own.once('listening', r));
  const fresh = () => browser(() => `http://localhost:${own.address().port}`);
  const year = String(new Date().getFullYear());
  const voters = [];
  for (const n of [1, 2, 3]) {
    const b = fresh();
    await b.signIn(`vot00${n}@myuct.ac.za`);
    voters.push(b);
  }
  const anon = fresh();
  assert.match(await anon.text('/courses/CSC2001F'), /Be the first to rate CSC2001F/, 'an unrated course asks for the first vote');
  assert.equal((await voters[0].post('/courses/CSC2001F/verdict', { lekker: '1', year, tip: 'Tutorials are where it clicks' })).status, 303);
  assert.equal((await voters[0].post('/courses/CSC2001F/verdict', { lekker: '0', year, tip: 'Tutorials are where it clicks' })).status, 303, 'voting again changes the vote');
  let page = await anon.text('/courses/CSC2001F');
  assert.doesNotMatch(page, /Be the first to rate/, 'not once someone has voted');
  assert.match(page, /1 vote so far/, 'one student, one vote');
  assert.doesNotMatch(page, /say kwaai|verdict-bar/, 'no percentage from a single vote');

  await voters[1].post('/courses/CSC2001F/verdict', { lekker: '1', year });
  await voters[2].post('/courses/CSC2001F/verdict', { lekker: '1', year });
  page = await anon.text('/courses/CSC2001F');
  assert.match(page, /67%<\/strong> say kwaai/);
  assert.match(page, /width:67%.*67% kwaai.*33% nah/s, 'the split shows as a bar once there are enough votes');
  assert.match(page, /Tutorials are where it clicks/);

  const id = /\/verdicts\/(\d+)\/report/.exec(page)[1];
  assert.match((await anon.post(`/verdicts/${id}/report`, {})).headers.get('location'), /^\/login/, 'reporting needs a sign-in');
  await voters[0].post(`/verdicts/${id}/report`, {});
  assert.match(await anon.text('/courses/CSC2001F'), /Tutorials are where it clicks/, "a student can't report their own tip");
  await voters[1].post(`/verdicts/${id}/report`, {});
  await voters[1].post(`/verdicts/${id}/report`, {});
  assert.match(await anon.text('/courses/CSC2001F'), /Tutorials are where it clicks/, 'one student reporting twice counts once');
  await voters[2].post(`/verdicts/${id}/report`, {});
  assert.doesNotMatch(await anon.text('/courses/CSC2001F'), /Tutorials are where it clicks/, 'two different students hide the tip');
  const mod = fresh();
  await mod.signIn('mod001@myuct.ac.za');
  assert.match(await mod.text('/mod'), /Tutorials are where it clicks/);
  assert.equal((await mod.post(`/mod/verdicts/${id}/approve`, {})).status, 303);
  assert.match(await anon.text('/courses/CSC2001F'), /Tutorials are where it clicks/);

  // home shows each course's newest tip only, which the course page never locks
  await voters[1].post('/courses/CSC2001F/verdict', { lekker: '1', year, tip: 'Second tip here' });
  await voters[2].post('/courses/CSC2001F/verdict', { lekker: '1', year, tip: 'Newest tip here' });
  const home = await anon.text('/');
  assert.match(home, /Newest tip here/);
  assert.doesNotMatch(home, /Second tip here|Tutorials are where it clicks/, 'one tip per course on home');
  page = await anon.text('/courses/CSC2001F');
  assert.match(page, new RegExp(`id="${/#(tip-\d+)/.exec(home)[1]}"`), 'the home link lands on a readable tip');
});

test('a course with fewer than 5 reviews shows its scores but no comments, tips or lecturer breakdown', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const lecturerId = Number(sdb.prepare(`INSERT INTO lecturers (name, dept) VALUES ('Dr Small Class', 'MAM')`).run().lastInsertRowid);
  const review = (n) => sdb.prepare(`INSERT INTO reviews (course, lecturer_id, year, teaching, engagement, exams, support, difficulty, workload, overall, body)
    VALUES ('MAM1031F', ?, 2026, 3, 3, 3, 3, 3, 3, 3, ?)`).run(lecturerId, `Small class comment ${n}`);
  const tip = (n) => {
    const uid = sdb.prepare(`INSERT INTO users (email) VALUES (?)`).run(`smallclass00${n}@myuct.ac.za`).lastInsertRowid;
    sdb.prepare(`INSERT INTO verdicts (course, user_id, year, lekker, tip) VALUES ('MAM1031F', ?, 2026, 1, ?)`).run(uid, `Small class tip ${n}`);
  };
  for (const n of [1, 2, 3, 4]) { review(n); tip(n); }
  const anon = newBrowser();
  let page = await anon.text('/courses/MAM1031F');
  assert.match(page, /4 reviews/, 'the scores still count');
  assert.doesNotMatch(page, /Small class comment|Small class tip/, 'in a small class a comment can give its writer away');
  assert.doesNotMatch(page, /Who taught it/, 'nor the per-lecturer table');
  assert.match(page, /1 more review/, 'and it says how many more are needed');
  const lecturerPage = await anon.text(`/lecturers/${lecturerId}`);
  assert.doesNotMatch(lecturerPage, /Small class comment/, 'the lecturer page follows the course');
  assert.doesNotMatch(lecturerPage, /MAM1031F/, 'nor does it list the course with this lecturer\'s score, which is the per-lecturer table again');
  assert.doesNotMatch(await anon.text('/'), /Small class tip/, 'the home page too');

  review(5);
  tip(5);
  page = await anon.text('/courses/MAM1031F');
  assert.match(page, /Small class comment 5/, 'from 5 reviews, comments show');
  assert.match(page, /Small class tip 5/, 'from 5 tips, tips show');
  assert.match(page, /Who taught it/);
  assert.match(await anon.text(`/lecturers/${lecturerId}`), /Small class comment/);
  assert.match(await anon.text(`/lecturers/${lecturerId}`), /<span class="code">MAM1031F<\/span>/, 'from 5, the course is listed with the score');
  assert.match(await anon.text('/'), /Small class tip 5/);
}));

test('rule-breaking tips are held, contact details rejected, votes deleted with the account', async () => {
  const b = browser();
  await b.signIn('vot009@myuct.ac.za');
  const year = String(new Date().getFullYear());
  await b.post('/courses/CSC2002S/verdict', { lekker: '1', year, tip: 'email me at x@gmail.com' });
  assert.match(await b.text('/courses/CSC2002S'), /can&#39;t be posted/);
  await b.post('/courses/CSC2002S/verdict', { lekker: '0', year, tip: 'lecturer is an idiot' });
  assert.doesNotMatch(await browser().text('/courses/CSC2002S'), /lecturer is an idiot/);
  assert.match(await b.text('/account'), /Waiting for a moderator/);
  await b.post('/account/delete', {});
  const mod = browser();
  await mod.signIn('mod001@myuct.ac.za');
  assert.doesNotMatch(await mod.text('/mod'), /lecturer is an idiot/, 'held tip went with the account');
});

test('a held tip stays held when resubmitted, and a removed vote cannot be deleted and recast', async (t) => {
  const db = openDb(':memory:');
  seed(db, { samples: false });
  const own = createApp(db, { moderators: new Set(['mod001@myuct.ac.za']), devMode: true, commentsFrom: 1 }).listen(0);
  t.after(() => own.close());
  await new Promise((r) => own.once('listening', r));
  const fresh = () => browser(() => `http://localhost:${own.address().port}`);
  const year = String(new Date().getFullYear());
  const author = fresh();
  await author.signIn('stk001@myuct.ac.za');
  const vote = { lekker: '1', year, tip: 'Sticky tip text' };
  await author.post('/courses/CSC2002S/verdict', vote);
  const anon = fresh();
  const id = /\/verdicts\/(\d+)\/report/.exec(await anon.text('/courses/CSC2002S'))[1];
  for (const n of [1, 2]) {
    const reader = fresh();
    await reader.signIn(`stk00${n + 1}@myuct.ac.za`);
    await reader.post(`/verdicts/${id}/report`, {});
  }
  assert.doesNotMatch(await anon.text('/courses/CSC2002S'), /Sticky tip text/, 'two reports hide it');
  await author.post('/courses/CSC2002S/verdict', vote);
  assert.doesNotMatch(await anon.text('/courses/CSC2002S'), /Sticky tip text/, 'resubmitting the same words does not bring it back');

  const mod = fresh();
  await mod.signIn('mod001@myuct.ac.za');
  await mod.post(`/mod/verdicts/${id}/remove`, {});
  await author.post(`/verdicts/${id}/delete`, {});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM verdicts WHERE id = ?').get(id).n, 1, 'a removed vote cannot be deleted');
  await author.post('/courses/CSC2002S/verdict', { lekker: '0', year });
  assert.match(await author.text('/courses/CSC2002S'), /removed your vote|can&#39;t vote on it again/, 'and cannot be cast again');
});

test('readers see the first 2 comments until they vote once, then all of them', async (t) => {
  const db = openDb(':memory:');
  seed(db, { samples: false });
  const add = db.prepare(`INSERT INTO reviews (course, year, teaching, engagement, exams, support, difficulty, workload, overall, body, created_at)
    VALUES ('CSC2001F', 2025, 4, 4, 4, 4, 3, 3, 4, ?, ?)`);
  for (const n of [1, 2, 3, 4]) add.run(`Gate comment number ${n}`, `2025-06-0${n} 10:00:00`);
  const own = createApp(db, { devMode: true, commentsFrom: 1 }).listen(0);
  t.after(() => own.close());
  await new Promise((r) => own.once('listening', r));
  const b = browser(() => `http://localhost:${own.address().port}`);

  let page = await b.text('/courses/CSC2001F');
  assert.match(page, /Gate comment number 4/); // newest first
  assert.match(page, /Gate comment number 3/);
  assert.doesNotMatch(page, /Gate comment number [12]/, 'hidden comments are not sent to the browser at all');
  assert.match(page, /2 more comments on this page/);
  assert.match(page, /<b>\d\.\d<\/b>/, 'scores stay public');

  await b.signIn('gat001@myuct.ac.za');
  assert.doesNotMatch(await b.text('/courses/CSC2001F'), /Gate comment number 1/, 'signing in alone is not enough');
  await b.post('/courses/MAM1020F/verdict', { lekker: '1', year: '2025' });
  page = await b.text('/courses/CSC2001F');
  for (const n of [1, 2, 3, 4]) assert.match(page, new RegExp(`Gate comment number ${n}`));
  assert.doesNotMatch(page, /more comments? on this page/);
});

test('course pages carry a link preview and a WhatsApp share link', async () => {
  const page = await (await fetch(`${base}/courses/EEE3099S`)).text();
  assert.match(page, /<meta property="og:title" content="EEE3099S [^"]+ · Kwaai">/);
  assert.match(page, /<meta property="og:description" content="EEE3099S [^"]*Workload \d\.\d\/5[^"]*">/);
  assert.match(page, new RegExp(`<meta property="og:url" content="${base}/courses/EEE3099S">`));
  // WhatsApp needs an absolute PNG to show a picture with the link
  assert.match(page, new RegExp(`<meta property="og:image" content="${base}/og-card.png">`));
  assert.match(page, /<meta name="twitter:card" content="summary_large_image">/);
  assert.equal((await fetch(`${base}/og-card.png`)).headers.get('content-type'), 'image/png');
  assert.match(page, /href="https:\/\/wa\.me\/\?text=Is%20EEE3099S%20kwaai%20or%20nah%3F/);
  assert.match(await (await fetch(`${base}/rules`)).text(), /<meta property="og:description" content="Course ratings, workload scores/);
});

test('semester planner: add by code or search, remove, and shared links do not overwrite your plan', async () => {
  const b = browser();
  let res = await b.get('/plan?add=eee3099s');
  assert.equal(res.headers.get('location'), '/plan?c=EEE3099S');
  res = await b.get('/plan?c=EEE3099S&add=CSC1016S');
  assert.equal(res.headers.get('location'), '/plan?c=EEE3099S,CSC1016S');
  let page = await b.text('/plan?c=EEE3099S,CSC1016S');
  assert.match(page, /class="plan-label">(Chilled|Survivable|Cooked|Fully cooked)</);
  assert.match(page, /From student reviews of 2 of these courses/);
  assert.match(page, /<h2 id="term-s2">Semester 2<\/h2>/);
  assert.doesNotMatch(page, /id="term-s1"/, 'an empty semester is left out');
  assert.match(page, /href="https:\/\/wa\.me\/\?text=My%20plan%20on%20Kwaai\.%20Semester%202%3A%20EEE3099S%2C%20CSC1016S/);

  // the bug that started this: CSC1015F is written "CSC1015F/S" in the 2026 handbook
  const other = browser();
  assert.equal((await other.get('/plan?c=CSC1016S&add=csc1015f')).headers.get('location'), '/plan?c=CSC1016S,CSC1015F');
  assert.match(await other.text('/plan?c=EEE3099S&add=csc1015'), /CSC1015S/, 'a code without its semester letter lists both');

  assert.match(await b.text('/plan?c=EEE3099S&add=dynamics'), /MEC2047F/, 'a name search lists matches to pick from');
  assert.match(await b.text('/plan?add=zzzznotacourse'), /No course matches/);
  assert.equal((await b.get('/plan')).headers.get('location'), '/plan?c=EEE3099S,CSC1016S', 'the plan is remembered');

  await b.get('/plan?c=MAM1020F'); // a friend's link
  assert.equal((await b.get('/plan')).headers.get('location'), '/plan?c=EEE3099S,CSC1016S', 'viewing a shared plan keeps yours');

  assert.equal((await b.get('/plan?c=EEE3099S,CSC1016S&remove=EEE3099S')).headers.get('location'), '/plan?c=CSC1016S');
  page = await b.text('/plan?c=APG4001S');
  assert.match(page, /Shows once students review these courses/, 'no made-up score for courses nobody reviewed');
  page = await b.text('/plan?c=CSC1016S,CSC1015S');
  assert.match(page, /CSC1016S lists CSC1015S in its entry requirements, but CSC1015S isn't finished before CSC1016S starts/);
  page = await b.text('/plan?c=CSC1016S,CSC1015S,CSC1015F');
  assert.doesNotMatch(page, /isn't finished before/, 'CSC1015F in semester 1 meets the requirement');
  assert.match(page, /Same course twice/);
  assert.match(page, /Entry requirement in your plan: CSC1015F/);
  assert.match(page, /Minimum of 45% aggregate in practical work/, 'DP rules from the handbook');
  assert.match(await b.text('/plan?c='), /Your plan is empty/);

  // old codes add what replaced them; courses not running in 2026 are flagged
  res = await b.get('/plan?c=CSC1015F&add=mam1000w');
  assert.equal(res.headers.get('location'), '/plan?c=CSC1015F,MAM1031F,MAM1032S');
  assert.match(await b.text('/plan?c=CSC1015F,MAM1031F,MAM1032S'), /MAM1000W has been replaced by MAM1031F and MAM1032S/);
  assert.match(await b.text('/plan?c=CML4503F'), /the handbook says CML4503F is not offered in 2026/);
  assert.match(await b.text('/courses/PHI2043S'), /list PHI2043S in degree tables but don&#39;t describe it|list PHI2043S in degree tables but don't describe it/);
  // suggestions as you type: codes that start with what you typed come first
  const found = await (await b.get('/api/courses?q=csc1')).json();
  assert.ok(found.length > 3 && found.length <= 8);
  assert.ok(found.every((c) => c.code.startsWith('CSC1')), found.map((c) => c.code).join());
  assert.ok(found.some((c) => c.code === 'CSC1015F'));
  assert.deepEqual(Object.keys(found[0]).sort(), ['code', 'credits', 'dept_name', 'reviews', 'title']);
  assert.ok((await (await b.get('/api/courses?q=mathematical%20stat')).json()).some((c) => c.code === 'STA1006S'), 'title search');
  assert.deepEqual(await (await b.get('/api/courses?q=c')).json(), [], 'one letter is too short');
  assert.match(await b.text('/'), /data-suggest="go"/);
  // layered browse: faculties, then departments, then year folders
  const top = await b.text('/courses');
  assert.match(top, /layer-card/);
  assert.doesNotMatch(top.match(/<div class="layer-grid">[\s\S]*?<\/div>/)[0], /course-card|year-folder/, 'the first layer lists faculties, not courses');
  assert.doesNotMatch(top, /year-folder/);
  assert.ok((top.match(/class="card course-card"/g) || []).length <= 6, 'only a short most-reviewed row sits under the faculties');
  // ratings are coloured by how good they are; workload and exam difficulty aren't good or bad, so they stay ink
  assert.match(await b.text('/rankings?cat=best'), /class="score  score-(good|mid|low)"/);
  assert.doesNotMatch(await b.text('/rankings?cat=workload'), /score-(good|mid|low)/);
  assert.match(await b.text('/courses?faculty=ebe'), /href="\/courses\?faculty=ebe&dept=EEE"/);
  const eee = await b.text('/courses?faculty=ebe&dept=EEE');
  assert.match(eee, /<details class="year-folder" open>/);
  assert.match(eee, /2nd year/);
  assert.match(eee, /href="\/courses\/EEE3099S"/);
  assert.equal((await b.get('/courses?dept=ZZZ')).status, 404);
  assert.match(await b.text('/courses?faculty=nope'), /layer-card/, 'an unknown faculty falls back to the top');
  const sta = await b.text('/courses/STA1006S');
  assert.match(sta, /Mathematical Statistics I/);
  assert.match(sta, /Convener: <a href="\/lecturers\/\d+">S Salau<\/a>/);
  assert.match(sta, /Teaching staff in Statistical Sciences \(\d+\)/);
  assert.match(sta, /not necessarily lecturers on STA1006S/);
});

test('planner checks: semesters, lecture clashes, which group to pick, exam share', () => {
  const course = (code, periods, extra = {}) => ({ code, credits: 18, n: 0, periods, period_choice: periods.includes('|') ? 1 : 0, days: 'Monday|Tuesday|Wednesday|Thursday|Friday', entry: '', exam_weight: null, ...extra });
  assert.deepEqual(['CSC1015F', 'CSC1016S', 'MAM1000W', 'STA1000L'].map(termsOf), [['s1'], ['s2'], ['s1', 's2'], []]);

  // CSC1015F can go 4th or 5th; MAM1031F is fixed at 4th, so the student must pick 5th for CSC1015F
  let p = analysePlan([course('CSC1015F', '4|5', { exam_weight: 60 }), course('MAM1031F', '4', { exam_weight: 70 }), course('MAM1000W', '', { credits: 36 })]);
  const s1 = p.terms[0];
  assert.equal(s1.timetable.fits, true);
  assert.deepEqual(s1.timetable.picks, [{ code: 'CSC1015F', periods: [5] }]);
  assert.deepEqual(s1.timetable.untimed, ['MAM1000W']);
  assert.equal(s1.credits, 54, 'a year course is half of each semester');
  assert.equal(s1.examShare, 65);
  assert.equal(p.terms[1].credits, 18);

  // two fixed courses in the same slot clash; on different days they don't
  p = analysePlan([course('AAA1000F', '2'), course('BBB1000F', '2')]);
  assert.deepEqual(p.terms[0].timetable.clashes, [{ a: 'AAA1000F', b: 'BBB1000F', periods: [2] }]);
  p = analysePlan([course('AAA1000F', '2', { days: 'Monday' }), course('BBB1000F', '2', { days: 'Tuesday' })]);
  assert.equal(p.terms[0].timetable.fits, true);

  // "passed or taken concurrently" allows the same semester; a plain requirement doesn't
  const together = 'MAM1031F & MAM1032S must have been passed or be taken concurrently.';
  p = analysePlan([course('PHY1004W', '', { entry: together }), course('MAM1031F', ''), course('MAM1032S', '')]);
  assert.deepEqual(p.entry.PHY1004W.tooLate, []);
  p = analysePlan([course('MAM1032S', '', { entry: 'MAM1031F' }), course('MAM1031S', '')]);
  assert.deepEqual(p.entry.MAM1032S.tooLate, ['MAM1031S']);
});

test('about you: what the major still needs, credit checks, passed courses count', async () => {
  // a 1st-year Science student planning year 2 of Statistics & Data Science
  const p = parseProfile({ f: 'sci', m: 'sci:STA13,nope:XXX99', y: '2', done: 'csc1015f, CSC1016S,MAM1031F,junk' });
  assert.deepEqual(p, { faculty: 'sci', majors: ['sci:STA13'], year: 2, done: ['CSC1015F', 'CSC1016S', 'MAM1031F'] });
  const [needs] = majorNeeds(p, ['MAM1032S', 'STA2004F']);
  const open = needs.open.map((g) => `${g.year}:${g.pick}:${g.options.map((o) => o.codes.join('+')).join('|')}`);
  assert.ok(!open.some((g) => g.startsWith('1:1:CSC1015F')), 'CSC1015F passed');
  assert.ok(open.includes('1:1:STA100xF|STA100xS'), 'any first-year STA course still needed');
  assert.ok(!open.some((g) => g.includes('STA2004F|STA2030S')), 'STA2004F planned covers the choice');
  assert.ok(open.includes('2:1:MAM2010F'));

  // Science: at most 72 credits a semester, 144 credits by the end of year 2 to re-register
  const row = (code, credits, nqf = 6) => ({ code, credits, nqf, entry: '', periods: '', days: '' });
  const planned = ['STA2004F', 'MAM2010F', 'MAM2011F', 'CSC2001F', 'XXX2001F'].map((c) => row(c, 24)).concat(row('STA2005S', 24));
  const plan = analysePlan(planned);
  const passed = [row('CSC1015F', 18, 5), row('CSC1016S', 18, 5)];
  const a = creditAdvice(p, plan, planned, passed, [needs]);
  assert.equal(a.semesters[0].over, true, '120 credits in semester 1 is over 72');
  assert.deepEqual(a.readmit, { need: 144, have: 36 + 144, unit: 'credits' });
  assert.equal(a.load, 'ok', '144 for the year is within 72 to 144; the semester split is the problem');

  // BBusSci counts semester courses and needs 528 credits
  const b = creditAdvice(parseProfile({ m: 'com:CB004STA13', y: '1' }), analysePlan([]), [], [], majorNeeds(parseProfile({ m: 'com:CB004STA13', y: '1' }), []));
  assert.equal(b.total, 528);
  assert.equal(b.readmit.unit, 'semester courses');

  // passed courses meet entry requirements; none of the mentioned courses passed or planned is flagged
  const e = analysePlan([row('CSC2001F', 24), { ...row('PHY2004W', 48), entry: 'PHY1004W and MAM1031F' }], new Set(['CSC1015F', 'CSC1016S']));
  assert.equal(e.entry.PHY2004W.noneMet, true);
  const f = analysePlan([{ ...row('CSC2001F', 24), entry: 'CSC1015F and CSC1016S' }, row('CSC1015S', 18)], new Set(['CSC1015F', 'CSC1016S']));
  assert.deepEqual(f.entry.CSC2001F.met, ['CSC1015F', 'CSC1016S']);
  assert.deepEqual(f.alreadyPassed, ['CSC1015S']);
  // "may register for MAM2010F" isn't a requirement for MAM2011F
  assert.deepEqual(analysePlan([{ ...row('MAM2011F', 12), entry: 'MAM1031F. Students with 70% for MAM1010F may register for MAM2010F.' }, row('MAM2010F', 12)]).entry.MAM2011F.tooLate, []);
  assert.deepEqual(lecturePeriods('Mondays, Thursdays and some Wednesdays in 5th period.').days, ['Monday', 'Thursday']);

  // end to end: the form saves the answers into the plan's link and the cookie
  const br = browser();
  const res = await br.get('/plan?about=1&c=STA2004F&f=sci&y=2&m1=sci:STA13&m2=&done=CSC1015F&more=csc1016s, MAM1031F');
  assert.equal(res.headers.get('location'), '/plan?c=STA2004F&f=sci&m=sci:STA13&y=2&done=CSC1015F,CSC1016S,MAM1031F');
  assert.equal((await br.get('/plan')).headers.get('location'), '/plan?c=STA2004F&f=sci&m=sci:STA13&y=2&done=CSC1015F,CSC1016S,MAM1031F', 'remembered');
  assert.equal((await br.get('/plan?c=STA2004F&f=sci&m=sci:STA13&y=2&done=CSC1015F&add=MAM2010F')).headers.get('location'), '/plan?c=STA2004F,MAM2010F&f=sci&m=sci:STA13&y=2&done=CSC1015F', 'adding keeps the answers');
  const page = await br.text('/plan?c=STA2004F&f=sci&m=sci:STA13&y=2&done=CSC1015F,CSC1016S,MAM1031F');
  assert.match(page, /2nd year · Science · Statistics &amp; Data Science · 3 courses passed/);
  assert.match(page, /you need 144 credits by the end of year 2/);
  assert.match(page, /Still needed up to 2nd year/);
  assert.match(page, /aria-label="Add MAM1032S to the plan"/);
  assert.match(page, /name="done" value="CSC1015F" checked/, 'first-year courses of the major can be ticked off');
  assert.equal((await br.get('/plan?c=STA2004F&about=clear')).headers.get('location'), '/plan?c=STA2004F');
});

test('week view end to end: pick a group, add a block, subscribe, the calendar follows the plan, delete it', async () => {
  const b = browser();
  let res = await b.get('/week?c=CEM1000W,MAM1031F&pick=CEM1000W.P&opt=2');
  assert.equal(res.headers.get('location'), '/week?c=CEM1000W,MAM1031F&pk=CEM1000W.P2');
  res = await b.get('/week?c=CEM1000W,MAM1031F&pk=CEM1000W.P2&add_block=1&day=1&start=16:00&end=18:00&label=Soccer!');
  assert.equal(res.headers.get('location'), '/week?c=CEM1000W,MAM1031F&pk=CEM1000W.P2&bl=1~1600~1800~Soccer');
  assert.equal((await b.get('/week?c=CEM1000W,MAM1031F&pk=CEM1000W.P2&bl=1~1600~1800~Soccer&add_block=1&day=1&start=18:00&end=16:00')).status, 303, 'a backwards time is refused with a message');
  assert.equal((await b.get('/week')).headers.get('location'), '/week?c=CEM1000W,MAM1031F&pk=CEM1000W.P2&bl=1~1600~1800~Soccer', 'the week is remembered');
  const page = await b.text('/week?c=CEM1000W,MAM1031F&pk=CEM1000W.P2&bl=1~1600~1800~Soccer');
  assert.match(page, /About \d+ hours of work a week/);
  assert.match(page, /Pick your groups/);
  assert.match(page, /Fri 14:00–17:00/);
  assert.match(page, /Soccer/);
  assert.match(await b.text('/plan?c=CEM1000W'), /href="\/week\?c=CEM1000W"/, 'the planner links to the week');

  // subscribe: a random link that serves the year and follows changes to this device's plan
  assert.equal((await b.post('/week/subscribe', {})).status, 303);
  const withLink = await b.text('/week?c=CEM1000W,MAM1031F&pk=CEM1000W.P2&bl=1~1600~1800~Soccer');
  const calUrl = /value="(http[^"]+\/cal\/[A-Za-z0-9_-]{22}\.ics)"/.exec(withLink)[1];
  assert.match(withLink, /calendar\.google\.com\/calendar\/render\?cid=webcal/);
  const cal = await (await fetch(calUrl)).text();
  assert.match(cal, /SUMMARY:CEM1000W practical/);
  assert.match(cal, /SUMMARY:Soccer/);
  assert.doesNotMatch(cal, /STA1006S/);
  await b.get('/plan?c=CEM1000W,MAM1031F&pk=CEM1000W.P2&bl=1~1600~1800~Soccer&add=STA1006S');
  assert.match(await (await fetch(calUrl)).text(), /SUMMARY:STA1006S lecture/, 'adding a course updates the subscribed calendar');
  assert.equal((await b.post('/week/unsubscribe', {})).status, 303);
  assert.equal((await fetch(calUrl)).status, 404);
  assert.equal((await fetch(`${base}/cal/nope.ics`)).status, 404);
  const ics = await fetch(`${base}/week.ics?c=MAM1031F`);
  assert.match(ics.headers.get('content-type'), /text\/calendar/);
  assert.match(await b.text('/week?c='), /Your plan is empty/);
});

test('course details from students: two agree before it reaches timetables, reports hide it, moderators decide', async () => {
  // the rules on their own
  assert.deepEqual(parseFact({ kind: 'lecture', day: 'Tuesday', start: '10:00', end: '10:45' }).key, 'lecture|Tuesday|10:00|10:45');
  assert.match(parseFact({ kind: 'tut', day: 'Tuesday', start: '11:00', end: '10:00' }).error, /end time after/);
  assert.match(parseFact({ kind: 'event', type: 'test', date: '1999-01-01' }, { year: 2027 }).error, /date this year/);
  assert.equal(parseFact({ kind: 'event', type: 'test', title: '', date: '2027-03-15' }, { year: 2027 }).data.title, 'Class test');
  assert.deepEqual(weekTopics([{ week: 1, text: 'Limits' }, { week: 2, text: 'Derivatives' }], [{ week: 2, text: 'Chain rule', n: 2, confirmed: true, key: 'k' }]).map((t) => [t.week, t.text, t.source]),
    [[1, 'Limits', 'handbook'], [2, 'Chain rule', 'students']]);
  assert.equal(draftTopics('This course introduces calculus and its uses in science.').length, 0, 'prose is not split into fake weekly topics');

  const a = browser();
  const b = browser();
  await a.signIn('fct001@myuct.ac.za');
  await b.signIn('fct002@myuct.ac.za');
  const slot = { kind: 'lecture', day: 'Tuesday', start: '10:00', end: '10:45' };
  // STA1000F's handbook entry has no lecture period: one student isn't enough to put it on timetables
  await a.post('/courses/STA1000F/facts', slot);
  let page = await a.text('/courses/STA1000F');
  assert.match(page, /Lecture Tuesday 10:00–10:45 <span class="meta">1 student so far, needs one more to confirm/);
  let week = await a.text('/week?c=STA1000F');
  assert.match(week, /Use Tue 10:00–10:45/, 'an unconfirmed time is offered, not placed');
  await b.post('/courses/STA1000F/facts', slot); // a second student confirms
  assert.match(await b.text('/courses/STA1000F'), /2 students confirmed/);
  week = await b.text('/week?c=STA1000F');
  assert.match(week, /STA1000F<\/strong>\s*<span>Lecture/, 'confirmed: on the timetable');
  assert.doesNotMatch(week, /Not on the timetable yet[^]*STA1000F<\/a> lecture/);

  // a test date shows on the week page and in the calendar file, marked unconfirmed until a second student agrees
  const test1 = { kind: 'event', type: 'test', title: 'Test 1', date: `${new Date().getFullYear() + 1}-03-15`, time: '17:30' };
  assert.equal((await a.post('/courses/STA1000F/facts', test1)).status, 303);
  assert.match(await a.text('/week?c=STA1000F'), /Coming up in your courses[^]*Test 1/);
  let ics = await (await fetch(`${base}/week.ics?c=STA1000F`)).text();
  assert.match(ics, /SUMMARY:STA1000F Test 1 \(unconfirmed\)/);
  await b.post('/courses/STA1000F/facts', test1);
  ics = await (await fetch(`${base}/week.ics?c=STA1000F`)).text();
  assert.match(ics, /SUMMARY:STA1000F Test 1\r\n/);

  // weekly topics: the handbook draft, then what students say
  page = await a.text('/courses/STA1006S');
  assert.match(page, /Week 1<\/strong> Types of data variables <span class="meta">rough guide from the handbook/);
  await a.post('/courses/STA1006S/facts', { kind: 'topic', week: '1', text: 'Data types and graphs' });
  assert.match(await a.text('/courses/STA1006S'), /Week 1<\/strong> Data types and graphs/);
  // text is screened like comments: a phone number never goes up
  await a.post('/courses/STA1006S/facts', { kind: 'topic', week: '2', text: 'WhatsApp me on 082 555 1234' });
  assert.doesNotMatch(await a.text('/courses/STA1006S'), /082 555 1234/);

  // two reports hide it until a moderator approves
  const c = browser();
  await c.signIn('fct003@myuct.ac.za');
  await b.post('/courses/STA1006S/facts/report', { key: 'topic|1|data types and graphs' });
  await c.post('/courses/STA1006S/facts/report', { key: 'topic|1|data types and graphs' });
  assert.doesNotMatch(await a.text('/courses/STA1006S'), /Data types and graphs/);
  const mod = browser();
  await mod.signIn('mod002@myuct.ac.za'); // a second moderator: mod001 has used up its sign-in requests in other tests
  assert.match(await mod.text('/mod'), /Week 1: Data types and graphs/);
  assert.equal((await mod.post('/mod/facts/approve', { course: 'STA1006S', key: 'topic|1|data types and graphs' })).status, 303);
  assert.match(await a.text('/courses/STA1006S'), /Data types and graphs/);

  // signed out: read only; deleting the account takes the student's details with it
  assert.match(await browser().text('/courses/STA1000F'), /Sign in with your UCT email<\/a> to add or confirm details/);
  assert.equal((await browser().post('/courses/STA1000F/facts', slot)).status, 303);
  assert.ok((await (await a.get('/account/data')).json()).course_details_you_added.length >= 3);
  await a.post('/account/delete', {});
  assert.match(await b.text('/courses/STA1000F'), /1 student so far/, 'only the other student\'s time is left');
});

test('marks and DP: handbook weights, what you need in the exam, subminimum, nothing stored on the server', async () => {
  const items = Marks.parseAssessment('Class record 30% and a 3-hour exam counting 70%. Weights will be adjusted');
  assert.deepEqual(items.map((i) => [i.name, i.weight, i.exam]), [['Class record', 30, false], ['Exam', 70, true]]);
  assert.deepEqual(Marks.parseAssessment('Coursework counts 40%, one 3-hour examination in June counts 60%.').map((i) => i.name), ['Coursework', 'Examination']);
  assert.deepEqual(Marks.parseAssessment('Portfolio of work', null), [], 'no clear split: no guess');
  assert.deepEqual(Marks.parseAssessment('Portfolio of work', 60).map((i) => i.weight), [40, 60], 'the handbook exam share still splits it');
  assert.equal(Marks.dpMinimum('Class record of at least 35%.'), 35);
  assert.equal(Marks.dpMinimum('An average of 30% in marked class work, and attendance at 80% of practicals.'), 30);
  assert.equal(Marks.examSubminimum('Subminima of 40% are required in practical and theory examination papers.'), 40);

  // 55% class record at 30%: a pass needs (50 - 16.5) / 0.7 = 47.9% in the exam
  let r = Marks.compute(items, [55, ''], { dpMin: 35, examSub: 40 });
  assert.equal(r.dp, 'ok');
  assert.deepEqual(r.needed.map((n) => n.need), [47.9, 62.1, 76.4, 83.6]);
  // a strong class mark: the 40% exam subminimum is what counts for a pass
  r = Marks.compute(items, [95, ''], { examSub: 40 });
  assert.deepEqual([r.needed[0].need, r.needed[0].subBites], [40, true]);
  r = Marks.compute(items, [10, ''], { dpMin: 35 }); // a first would need (75 - 3) / 0.7 = 102.9%
  assert.equal(r.dp, 'below');
  assert.equal(r.needed.find((n) => n.target === 75).possible, false);
  assert.match(Marks.describe(r).map((l) => l.text).join(' '), /Below the 35% DP minimum[^]*For a first: out of reach/);
  // two parts of the class work, one marked: the other is assumed to go the same way
  r = Marks.compute([{ name: 'T1', weight: 20 }, { name: 'T2', weight: 20 }, { name: 'Exam', weight: 60, exam: true }], [60, '', '']);
  assert.deepEqual([r.classSoFar, r.markedShare], [60, 50]);

  // the page: a card per planned course with the handbook's weights; without JavaScript it posts and gets the answer back
  const b = browser();
  const page = await b.text('/marks?c=STA1006S,CSC1015F');
  assert.match(page, /Your marks stay on this device/);
  assert.match(page, /id="mk-STA1006S"/);
  assert.match(page, /name="n0" value="Class record"/);
  assert.match(page, /name="dp" value="35"/, 'DP minimum from the handbook');
  assert.match(page, /<script src="\/marks-math\.js" defer>/);
  const res = await b.post('/marks?c=STA1006S', { code: 'STA1006S', n0: 'Class record', w0: '30', m0: '55', n1: 'Exam', w1: '70', e1: '1', m1: '', dp: '35', sub: '' });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(await res.text(), /To pass: you need 47\.9% in the exam/);
  assert.match(await b.text('/marks'), /Any course/, 'with no plan, a quick calculator');

  // today and the home page shortcut
  assert.match(await b.text('/today?c='), /Nothing planned yet/);
  const today = await b.text('/today?c=MAM1031F,CSC1016S');
  assert.match(today, /data-dp-alerts data-courses="\[/);
  assert.match(today, /Next two weeks/);
  await b.get('/plan?c=MAM1031F&add=CSC1016S');
  const home = await b.text('/');
  assert.match(home, /<section class="card your-day" aria-labelledby="your-day">[\s\S]*?href="\/today">Your day, deadlines and DP/, 'a plan on this device opens home on your day');
  assert.match(home, /<h2 class="hero-again">Look up a course<\/h2>/);
  const fresh = await browser().text('/');
  assert.doesNotMatch(fresh, /your-day/, 'no plan, no day card');
  assert.match(fresh, /<h1>Find out if a course is <em class="hl">kwaai<\/em> before you register\.<\/h1>/, 'new visitors get the pitch');
});

test('the year: revision plan from exam dates, month by month, in the calendar, and an installable app', async () => {
  // 7 days as a base, +2 for a 70% exam, +5 when students rate the exams 5/5: start 14 days before
  const [r] = revisionPlan([{ code: 'AAA1000F', date: '2027-06-01', title: 'Exam', type: 'exam' }], [{ code: 'AAA1000F', exam_weight: 70, difficulty: 5 }], '2027-05-01');
  assert.deepEqual([r.days, r.start, r.countdown, r.startIn], [14, '2027-05-18', 31, 17]);
  assert.match(r.reasons.join(), /70% of the mark,students rate its exams 5\/5/);
  const [easy] = revisionPlan([{ code: 'B', date: '2027-06-01' }], [{ code: 'B', exam_weight: 40, difficulty: 1 }]);
  assert.equal(easy.days, 5, 'never less than 5 days');
  const months = yearTimeline(2027, [{ code: 'AAA1000F', type: 'exam', title: 'Exam', date: '2027-06-01', confirmed: true }], [r]);
  assert.deepEqual(months.map((m) => m.key), ['2027-02', '2027-03', '2027-05', '2027-06', '2027-07', '2027-08', '2027-12']);
  assert.ok(months.find((m) => m.key === '2027-05').items.some((i) => i.kind === 'revise'));

  // end to end: two students add an exam date, and it reaches the year page and the calendar file with a revision day
  const a = browser();
  const b = browser();
  await a.signIn('yr001@myuct.ac.za');
  await b.signIn('yr002@myuct.ac.za');
  const y = planYearOf();
  const exam = { kind: 'event', type: 'exam', title: 'Final exam', date: `${y}-06-02`, time: '09:00' };
  await a.post('/courses/MAM1031F/facts', exam);
  await b.post('/courses/MAM1031F/facts', exam);
  const page = await a.text('/year?c=MAM1031F,CSC1016S');
  assert.match(page, new RegExp(`Your ${y}`));
  assert.match(page, /MAM1031F<\/a> <strong>Final exam<\/strong>/);
  assert.match(page, /Start revising on <strong>/);
  assert.match(page, /No exam date yet for <a href="\/courses\/CSC1016S#course-week">CSC1016S/);
  assert.match(page, /Month by month/);
  const ics = await (await fetch(`${base}/week.ics?c=MAM1031F`)).text();
  assert.match(ics, /SUMMARY:Start revising MAM1031F/);
  assert.match(ics, /SUMMARY:MAM1031F Final exam\r\n/);
  assert.match(await a.text('/week?c=MAM1031F'), /href="\/year\?c=MAM1031F">Whole year/);

  // installable: a manifest and a service worker that's always checked for updates
  assert.match(await a.text('/'), /<link rel="manifest" href="\/manifest\.webmanifest">/);
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  assert.equal(manifest.start_url, '/today');
  // iOS and some Android launchers ignore SVG icons
  for (const icon of manifest.icons.filter((i) => i.type === 'image/png')) assert.equal((await fetch(`${base}${icon.src}`)).status, 200);
  assert.match(await a.text('/'), /<link rel="apple-touch-icon" href="\/kwaai-icon-180\.png">/);
  const sw = await fetch(`${base}/sw.js`);
  assert.equal(sw.headers.get('cache-control'), 'no-cache');
  const swText = await sw.text();
  assert.match(swText, /NEVER = \/\^\\\/\(login\|auth/, 'sign-in and account pages are never cached');
  assert.doesNotMatch(swText, /VERSION = 'kwaai-v1'/, 'v1 served old styles forever; installed apps must drop it');
  assert.match(swText, /cache\.put\(req, res\.clone\(\)\)/, 'styles and scripts are refreshed behind the saved copy');
});

test('a demo password keeps every page private until it is given', async (t) => {
  const db = openDb(':memory:');
  seed(db, { samples: false });
  const demo = createApp(db, { demoPassword: 'lekker-demo' }).listen(0);
  t.after(() => demo.close());
  await new Promise((r) => demo.once('listening', r));
  const url = `http://localhost:${demo.address().port}/courses`;
  const basic = (pw) => ({ authorization: `Basic ${Buffer.from(`anyone:${pw}`).toString('base64')}` });
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: basic('wrong') })).status, 401);
  assert.equal((await fetch(url, { headers: basic('lekker-demo') })).status, 200);
});

test('pages carry the university accent, and /universities lists who is live', async () => {
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /<body style="--uni:#0b3c5d;--uni-soft:#e3ecf2">/);
  assert.match(home, /class="uni-chip"[^>]*>.*UCT<\/a>/s);
  const page = await (await fetch(`${base}/universities`)).text();
  assert.match(page, /University of Cape Town[\s\S]*Browse \d+ courses/);
  assert.match(page, /University of the Witwatersrand[\s\S]*Coming soon/);
  assert.doesNotMatch(home + page, /LekkerOrNah/);
});

test('home page is a student hub first, with lecturer classes and the study timer as extras', async () => {
  const home = await (await fetch(`${base}/`)).text();
  assert.ok(home.indexOf('Student hub') < home.indexOf('Set up a class'), 'student hub comes first');
  assert.match(home, /href="\/login\?next=%2Fclasses"[\s\S]*?Set up a class/);
  assert.match(home, /href="\/study"[\s\S]*?Study timer and friends/);
  assert.ok(home.indexOf('>Planner<') < home.indexOf('>Study<'), 'Study is the last header link');
});

test('review form starts with nothing picked; lecturer pages say how to ask for removal; More is grouped', () => withAdminServer({}, async ({ browser: newBrowser }) => {
  const student = newBrowser();
  await student.signIn('form001@myuct.ac.za');
  const form = await student.text('/courses/CSC1016S/review');
  assert.equal((form.match(/type="radio" name="(teaching|engagement|exams|support|difficulty|workload)" value="[1-5]"/g) || []).length, 30, 'six scales of 1 to 5');
  assert.doesNotMatch(form, /type="radio" name="teaching" value="\d" checked/, 'no default rating');
  assert.doesNotMatch(form, /type="range"/);
  assert.match(form, /name="teaching" value="1" +required/);
  assert.match(await student.text('/'), /<p class="more-head"[^>]*>Study<\/p>[\s\S]*<p class="more-head"[^>]*>Courses<\/p>[\s\S]*<p class="more-head"[^>]*>Account<\/p>/);
}));

test('staff land on Classes and see no student tabs; students keep theirs', () => withAdminServer({}, async ({ browser: newBrowser }) => {
  const staff = newBrowser();
  await staff.signIn('nav.lecturer@uct.ac.za');
  assert.equal((await staff.get('/')).headers.get('location'), '/classes');
  const page = await staff.text('/classes');
  assert.match(page, /<nav class="nav"[\s\S]*?>Classes<[\s\S]*?>Courses<[\s\S]*?>About<[\s\S]*?>Account</);
  assert.doesNotMatch(page.match(/<nav class="nav"[\s\S]*?<\/nav>/)[0], /Planner|My week|Marks|Study|Rankings/);
  assert.doesNotMatch(page.match(/<nav class="tabbar"[\s\S]*?<\/nav>/)[0], /Today|Planner|Study/);
  const student = newBrowser();
  await student.signIn('nav001@myuct.ac.za');
  assert.equal((await student.get('/')).status, 200, 'students stay on the home page');
  assert.match((await student.text('/')).match(/<nav class="tabbar"[\s\S]*?<\/nav>/)[0], /Planner/);
}));

test('home page offers the two paths: rate a course and plan a semester', async () => {
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /Rate it kwaai or nah/);
  assert.match(home, /href="\/plan"[^>]*>[\s\S]*?Plan your semesters/);
  assert.match(home, /href="\/login\?next=%2Fcourses"/, 'signed out, rating starts with sign-in and comes back to courses');
});

test('privacy, terms and about pages render, and every page says who makes Kwaai', async () => {
  for (const p of ['/privacy', '/terms', '/about']) assert.equal((await fetch(base + p)).status, 200, p);
  const privacy = await (await fetch(`${base}/privacy`)).text();
  assert.match(privacy, /Class lists from lecturers/, 'the notice covers class data');
  assert.match(privacy, /Fly\.io/, 'and names the host we actually use');
  assert.match(await (await fetch(`${base}/terms`)).text(), /Classes \(for staff\)/);
  assert.match(await (await fetch(`${base}/rules`)).text(), /id="classes"/);
  const about = await (await fetch(`${base}/about`)).text();
  assert.match(about, /<a href="https:\/\/ubayd\.me">Ubayd Hattas<\/a>/);
  assert.match(about, /<a href="https:\/\/jaswin\.me">Jaswin Chinthala<\/a>/);
  assert.match(about, /RateMyProfessors/);
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /made by two UCT students/);
  assert.match(home, /isn't affiliated with, endorsed by or run by any university/, 'the disclaimer stays');
  assert.doesNotMatch(privacy, /not which student wrote a review/, 'the people who run Kwaai can link a review to an account, so the notice must not say otherwise');
  assert.match(privacy, /id="anonymity"/, 'it says plainly who could find out who wrote a review');
  assert.equal(privacy.match(/Your study (timer )?sessions<\/strong>/g).length, 1, 'study sessions are described once');
  for (const what of [/Classes you join<\/strong>/, /Class lists from lecturers/, /pulse check/i, /Staff accounts\.<\/strong>/, /random device id/, /by 31 January of the year after the class/, /attendance already recorded for you stays stored/, /A class rep, a student the lecturer picks/, /class announcements that members have reported/, /class records included/])
    assert.match(privacy, what, `the notice covers what classes collect: ${what}`);
  assert.match(await (await fetch(`${base}/terms`)).text(), /@uct\.ac\.za/, 'the terms mention staff accounts');
  assert.match(await (await fetch(`${base}/terms`)).text(), /If you&#39;re a class rep|If you're a class rep/);
});

test('re-running the seed keeps real reviews and only swaps demo data', () => {
  const db = openDb(':memory:');
  seed(db, { samples: true });
  db.prepare("INSERT INTO users (email) VALUES ('pqr001@myuct.ac.za')").run();
  db.prepare(`INSERT INTO reviews (course, year, user_id, teaching, engagement, exams, support, difficulty, workload, overall)
    VALUES ('MEC2047F', 2025, 1, 4, 4, 4, 4, 4, 4, 4)`).run();
  seed(db, { samples: false });
  const count = (sql) => db.prepare(sql).get().n;
  assert.equal(count('SELECT COUNT(*) AS n FROM reviews WHERE is_sample = 0'), 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM reviews WHERE is_sample = 1'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM lecturers WHERE is_sample = 1'), 0);
  assert.ok(count('SELECT COUNT(*) AS n FROM courses') > 900);
});

test('re-seeding after a handbook update keeps students\' reviews and votes', () => {
  const db = openDb(':memory:');
  seed(db, { samples: true });
  db.prepare(`INSERT INTO users (email) VALUES ('keep001@myuct.ac.za')`).run();
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'keep001@myuct.ac.za'`).get().id;
  db.prepare(`INSERT INTO reviews (user_id, course, year, teaching, engagement, exams, support, difficulty, workload, overall, tags, body, is_sample)
    VALUES (?, 'CSC1015F', 2026, 4, 4, 4, 4, 3, 3, 4, '', 'A real review that must survive.', 0)`).run(uid);
  seed(db, { samples: true });
  seed(db, { samples: false });
  const n = (sql) => db.prepare(sql).get().n;
  assert.equal(n(`SELECT COUNT(*) AS n FROM reviews WHERE is_sample = 0`), 1);
  assert.equal(n(`SELECT COUNT(*) AS n FROM reviews WHERE body = 'A real review that must survive.'`), 1);
  assert.equal(n(`SELECT COUNT(*) AS n FROM reviews WHERE is_sample = 1`), 0, 'a production re-seed drops the samples');
});

test('study timer: start, heartbeats, stop, one at a time, and account deletion', async () => {
  const anon = browser();
  assert.match(await anon.text('/study'), /Start without saving/, 'signed out, the timer still works on the device');
  assert.match(await anon.text('/study'), /class="card panel study-perks"[\s\S]*?href="\/login\?next=%2Fstudy"/, 'signed out, Study shows what signing in adds');
  assert.match((await anon.post('/study/start', { course: '', minutes: '25' })).headers.get('location'), /^\/login/);

  const s = browser();
  await s.signIn('study001@myuct.ac.za');
  const json = { headers: { accept: 'application/json' } };
  assert.equal((await s.post('/study/start', { course: 'NOPE1234F', minutes: '25' }, json)).status, 400);
  const started = await (await s.post('/study/start', { course: 'CSC1015F', minutes: '25' }, json)).json();
  assert.equal(started.running, true);
  assert.equal(started.plannedMin, 25);
  assert.equal((await s.post('/study/start', { course: '', minutes: '50' }, json)).status, 409, 'one timer at a time');
  assert.match(await s.text('/study?course=CSC1015F'), /Studying CSC1015F/);

  const uid = db.prepare(`SELECT id FROM users WHERE email = 'study001@myuct.ac.za'`).get().id;
  const back = (sql, ...args) => db.prepare(`UPDATE study_sessions SET ${sql} WHERE user_id = ? AND status = 'running'`).run(...args, uid);
  back('started_at = started_at - 120000, last_beat = last_beat - 120000');
  let beat = await (await s.post('/study/beat', {}, json)).json();
  assert.ok(beat.creditedSec >= 119 && beat.creditedSec <= 122, `two minutes since the start, got ${beat.creditedSec}`);
  back('last_beat = last_beat - 240000, started_at = started_at - 240000');
  beat = await (await s.post('/study/beat', {}, json)).json();
  assert.ok(beat.creditedSec >= 359, 'a four-minute gap (phone locked) still counts');
  const stop = await s.post('/study/stop', {});
  assert.equal(stop.status, 303);
  assert.match(await s.text('/study'), /Logged 6 min of CSC1015F./);

  // a padded session: started 40 minutes ago, heartbeats all along, still only 25 + 5 minutes
  await s.post('/study/start', { course: '', minutes: '25' }, json);
  back('started_at = started_at - 2400000, last_beat = last_beat - 60000, credited_sec = 1770');
  beat = await (await s.post('/study/beat', {}, json)).json();
  assert.equal(beat.creditedSec, 1800);
  assert.equal(beat.running, false, 'closed once past its length plus grace');
  // a tab left closed: the next visit closes the session with what it had
  await s.post('/study/start', { course: '', minutes: '25' }, json);
  back('last_beat = last_beat - 900000');
  assert.match(await s.text('/study'), /Start the timer/);

  const data = await (await s.get('/account/data')).json();
  assert.equal(data.study_sessions.length, 3);
  assert.equal(data.study_sessions.filter((x) => x.status === 'running').length, 0);
  await s.post('/account/delete', {});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM study_sessions WHERE user_id = ?').get(uid).n, 0, 'deleting the account deletes the study log');
});

test('Today and the week link to the study timer', async () => {
  const today = await (await fetch(`${base}/today?c=CSC1015F,MAM1031F`)).text();
  assert.match(today, /href="\/study\?course=CSC1015F"/);
  const week = await (await fetch(`${base}/week?c=CSC1015F,MAM1031F&st=1`)).text();
  assert.match(week, /href="\/study\?course=(CSC1015F|MAM1031F)">Start the timer/, 'suggested study blocks start a timer for their course');
  assert.match(await (await fetch(`${base}/study?course=MAM1031F`)).text(), /<input type="radio" name="course" value="MAM1031F" checked>/, 'the course asked for is picked');
});

test('study dashboard: totals, heatmap, a day\'s detail and this week by course', async () => {
  const s = browser();
  await s.signIn('board001@myuct.ac.za');
  let page = await s.text('/study');
  assert.match(page, /Your first session shows up here/, 'empty state');
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'board001@myuct.ac.za'`).get().id;
  const today = Study.saDay(Date.now());
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', ?, ?, 0, 0, 50, ?, 'done')`);
  add.run(uid, 'CSC1015F', today, 50 * 60);
  add.run(uid, '', today, 10 * 60);
  add.run(uid, 'MAM1031F', Study.addDay(today, -400), 3600); // older than a year: not on the heatmap
  page = await s.text('/study?c=CSC1015F');
  assert.match(page, /<dt>Today<\/dt><dd data-count="60">1 h<\/dd>/);
  assert.ok(page.includes(`class="h3 h-today" href="/study?day=${today}#day"`),'an hour today is the second-darkest shade');
  assert.equal((page.match(/class="h\d/g) || []).length, (page.match(/<a class="h\d/g) || []).length + 5, 'every past day is a cell (plus 5 legend swatches)');
  assert.match(page, /CSC1015F<\/a> Computer Science 1015[\s\S]*?1 h|50 min of about \d+ h/);
  assert.match(page, /Plus 10 min of general study/);
  assert.match(page, /Every day you studied, as a list/);
  assert.doesNotMatch(page, /MAM1031F 1 h/, 'sessions older than a year stay off the dashboard');
  page = await s.text(`/study?day=${today}`);
  assert.match(page, /id="day"[\s\S]*?CSC1015F<\/a> · 50 min[\s\S]*?General study · 10 min/);
  assert.match(await s.text('/study?day=nonsense'), /Your study/, 'a bad day is ignored');
  assert.doesNotMatch(await browser().text('/study'), /Your study/, 'signed out: no dashboard');
});

test('the streak shows on Study, Today and the home page once a student has studied', async () => {
  const s = browser();
  await s.signIn('streak001@myuct.ac.za');
  assert.doesNotMatch(await s.text('/'), /study streak/, 'nothing to show before the first session');
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'streak001@myuct.ac.za'`).get().id;
  const today = Study.saDay(Date.now());
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 50, ?, 'done')`);
  add.run(uid, Study.addDay(today, -1), 40 * 60);
  add.run(uid, today, 10 * 60);
  const badge = (n, unit) => new RegExp(`<span class="streak-n">${n}</span> ${unit}</span>`);
  for (const p of ['/', '/today']) assert.match(await s.text(p), new RegExp(`${badge(1, 'day').source} study streak`), p);
  const study = await s.text('/study');
  assert.match(study, new RegExp(`<dt>Streak</dt><dd><span class="streak" data-streak="1" >`), 'not lit yet: today has only 10 minutes');
  assert.match(study, /Study 20 more minutes today to keep it going|the vacation/);
  add.run(uid, today, 25 * 60);
  const lit = await s.text('/study');
  assert.match(lit, new RegExp(`<dt>Streak</dt><dd><span class="streak is-lit" data-streak="2" data-celebrate="${today}" data-milestone="">`), 'lit, and celebrated once today');
  assert.match(lit, new RegExp(`${badge(2, 'days').source}[\\s\\S]*?Today counts\\.`));
});

test('a daily study reminder can go in the calendar', async () => {
  assert.equal(parseWeek({ sr: '2000' }).reminder, '20:00');
  assert.equal(parseWeek({ sr: '2500' }).reminder, '', 'not a time');
  assert.deepEqual(weekParams(parseWeek({ sr: '0700', st: '1' })), { st: '1', sr: '0700' });
  const ics = icsFor([], parseWeek({ sr: '2000' }), { year: 2027 });
  assert.match(ics, /DTSTART:20270208T180000Z\r\nDTEND:20270208T183000Z\r\nRRULE:FREQ=DAILY;UNTIL=20271217T215900Z/, '20:00 South African time every day of the year\'s terms');
  assert.match(ics, /SUMMARY:Study for 30 minutes[\s\S]*BEGIN:VALARM/);
  assert.doesNotMatch(icsFor([], parseWeek({}), { year: 2027 }), /Study for 30 minutes/, 'off unless asked for');
  const page = await (await fetch(`${base}/week?c=CSC1015F&sr=2000`)).text();
  assert.match(page, /<option value="2000" selected>20:00<\/option>/);
  assert.match(await (await fetch(`${base}/week.ics?c=CSC1015F&sr=2000`)).text(), /Study for 30 minutes/);
});

test('leaderboards: opt in, named or anonymous, faculty boards, reports and leaving', async () => {
  assert.match((await browser().get('/study/leaderboards')).headers.get('location'), /^\/login/, 'signed-in students only');
  const [a, b, c] = [browser(), browser(), browser()];
  await a.signIn('board101@myuct.ac.za');
  await b.signIn('board102@myuct.ac.za');
  await c.signIn('board103@myuct.ac.za');
  const id = (e) => db.prepare('SELECT id FROM users WHERE email = ?').get(e).id;
  const today = Study.saDay(Date.now());
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 90, ?, 'done')`);
  add.run(id('board101@myuct.ac.za'), today, 60 * 60);
  add.run(id('board102@myuct.ac.za'), today, 90 * 60);
  add.run(id('board103@myuct.ac.za'), today, 120 * 60); // studied most, but never joined

  const form = await a.text('/account/profile');
  assert.match(form, /<input type="checkbox" name="join" value="1" >/, 'the box starts unticked');
  assert.match(form, /<option value="CSC05" >Computer Science<\/option>/, 'the major menu sends the code the server checks');
  assert.equal((await a.post('/account/profile', { join: '1', show: 'name', display_name: 'call me on 082 123 4567' })).status, 400);
  assert.equal((await a.post('/account/profile', { join: '1', show: 'name', display_name: 'Thandi M', faculty: 'sci', major: 'CSC05', year: '2' })).status, 303);
  assert.match(await a.text('/account/profile'), /<option value="CSC05" selected>Computer Science<\/option>/, 'and shows it chosen next time');
  await b.post('/account/profile', { join: '1', show: 'anon', display_name: 'Secret Name', faculty: 'sci', major: 'CSC05', year: '1' });

  let page = await a.text('/study/leaderboards?period=day');
  assert.match(page, /board-rank">1<\/span>\s*<span class="board-name"><svg class="emblem emblem-sm tier-bronze"[\s\S]*?<\/svg><span class="board-who">1st-year Computer Science student<\/span><span class="sr-only">, Bronze I<\/span>/, 'anonymous: the rank badge but no name style');
  assert.match(page, /board-rank">2<\/span>\s*<span class="board-name"><svg class="emblem emblem-sm tier-bronze"[\s\S]*?<\/svg><span class="board-who">Thandi M<\/span><span class="sr-only">, Bronze I<\/span> <span class="badge">You/);
  assert.doesNotMatch(page, /Secret Name/, 'an anonymous student\'s name never shows');
  assert.doesNotMatch(page, /2 h/, 'a student who never joined is not on the board');
  assert.match(page, /2 students on this board/);
  assert.match(await c.text('/study/leaderboards?period=week'), /You're not on the leaderboards/);
  assert.doesNotMatch(await a.text('/study/leaderboards?period=day&scope=faculty&f=hum'), /Thandi M/, 'other faculties\' boards');
  assert.match(await a.text('/study/leaderboards?period=day&scope=faculty&f=sci'), /Thandi M/);

  // two reports hide the name until a moderator decides
  const aid = id('board101@myuct.ac.za');
  assert.equal((await a.post('/study/report-name', { user: aid })).status, 404, 'no reporting yourself');
  await b.post('/study/report-name', { user: aid });
  assert.match(await c.text('/study/leaderboards?period=day'), /Thandi M/, 'one report hides nothing');
  await c.post('/study/report-name', { user: aid });
  page = await c.text('/study/leaderboards?period=day');
  assert.doesNotMatch(page, /Thandi M/);
  assert.match(page, /2nd-year Computer Science student/);
  const mod = browser();
  await mod.signIn('mod002@myuct.ac.za');
  assert.match(await mod.text('/mod'), /Student #\d+ · 2 reports[\s\S]*?Thandi M/);
  await mod.post(`/mod/names/${aid}/allow`, {});
  assert.match(await c.text('/study/leaderboards?period=day'), /Thandi M/);

  // leaving, and deleting the account
  assert.ok((await (await a.get('/account/data')).json()).leaderboard_profile.display_name === 'Thandi M');
  await a.post('/account/profile', {});
  assert.doesNotMatch(await b.text('/study/leaderboards?period=day'), /Thandi M|2nd-year/);
  const bid = id('board102@myuct.ac.za');
  await b.post('/account/delete', {});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM profiles WHERE user_id = ?').get(bid).n, 0, 'deleting the account removes the profile');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM name_reports WHERE user_id = ?').get(bid).n, 0, 'and the reports it made');
});

test('study groups: start, invite, join, the group board, owner powers, leaving and deletion', async () => {
  const [owner, friend, stranger] = [browser(), browser(), browser()];
  await owner.signIn('group001@myuct.ac.za');
  await friend.signIn('group002@myuct.ac.za');
  await stranger.signIn('group003@myuct.ac.za');
  const id = (e) => db.prepare('SELECT id FROM users WHERE email = ?').get(e).id;
  assert.match((await browser().get('/groups')).headers.get('location'), /^\/login/);

  assert.equal((await owner.post('/groups', { name: 'x', me: 'Sam' })).status, 400, 'group names need 2 characters');
  const made = await owner.post('/groups', { name: 'Res 3rd floor', me: 'Sam' });
  assert.equal(made.status, 303);
  const code = /^\/g\/([A-HJ-NP-Z2-9]{8})$/.exec(made.headers.get('location'))[1];
  let page = await owner.text(`/g/${code}`);
  assert.match(page, /Res 3rd floor/);
  assert.ok(page.includes('https://wa.me/?text=') && page.includes(`%2Fg%2F${code}"`), 'a WhatsApp invite with the link');

  // joining by code, with lower case and from the /groups box
  assert.match((await friend.get(`/groups/join?code=${code.toLowerCase()}`)).headers.get('location'), new RegExp(`/g/${code}$`));
  page = await friend.text(`/g/${code.toLowerCase()}`);
  assert.match(page, /Join Res 3rd floor/);
  assert.doesNotMatch(page, /\bSam\b/, 'non-members don\'t see who is in it');
  assert.equal((await friend.post(`/g/${code}/join`, { me: 'call 082 123 4567' })).status, 400);
  assert.equal((await friend.post(`/g/${code}/join`, { me: 'Lindi' })).status, 303);
  assert.match((await friend.get('/groups/join?code=ZZZZZZZZ')).headers.get('location'), /^\/groups$/, 'an unknown code goes back with a message');

  const today = Study.saDay(Date.now());
  db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 50, 2700, 'done')`).run(id('group002@myuct.ac.za'), today);
  page = await owner.text(`/g/${code}?period=day`);
  assert.match(page, /board-rank">1<\/span>\s*<span class="board-name">Lindi<\/span>\s*<span class="board-time" data-count="45">45 min/);
  assert.match(page, /<span class="board-name">Sam <span class="badge">You<\/span><\/span>\s*<span class="board-time" >No study yet/);
  assert.doesNotMatch(await friend.text(`/g/${code}`), /action="\/g\/[A-Z0-9]+\/remove"/, 'only the owner can remove people');

  // the owner removes the stranger after they join; the owner leaving hands the group to the next member
  await stranger.post(`/g/${code}/join`, { me: 'Pat' });
  await owner.post(`/g/${code}/remove`, { user: id('group003@myuct.ac.za') });
  assert.match(await stranger.text(`/g/${code}`), /Join Res 3rd floor/, 'removed members are back outside');
  await owner.post(`/g/${code}/leave`, {});
  assert.match(await friend.text(`/g/${code}`), /Delete the group/, 'the next member is the owner now');
  await friend.post('/account/profile', { join: '1', show: 'anon' });
  await friend.post('/account/profile', {}); // leaving the public leaderboards...
  assert.match(await friend.text(`/g/${code}`), /Delete the group/, '...keeps the student in their groups');
  assert.equal((await friend.get('/account/data').then((r) => r.json())).study_groups[0].your_name_there, 'Lindi');
  await friend.post('/account/delete', {});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM study_groups WHERE code = ?').get(code).n, 0, 'the last member leaving deletes the group');
});

test('studying now: course pages from 3 students, the university count, and group members', async () => {
  const users = [];
  for (const n of [1, 2, 3, 4]) {
    const b = browser();
    await b.signIn(`live00${n}@myuct.ac.za`);
    users.push({ b, id: db.prepare('SELECT id FROM users WHERE email = ?').get(`live00${n}@myuct.ac.za`).id });
  }
  const now = Date.now();
  const run = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, status) VALUES (?, 'uct', ?, ?, ?, ?, 50, 'running')`);
  run.run(users[0].id, 'STA1000F', Study.saDay(now), now - 20 * 60_000, now - 30_000);
  run.run(users[1].id, 'STA1000F', Study.saDay(now), now - 5 * 60_000, now - 10_000);
  run.run(users[3].id, 'STA1000F', Study.saDay(now), now - 30 * 60_000, now - 3 * 60_000); // stale: no heartbeat for 3 minutes
  const anon = browser();
  assert.doesNotMatch(await anon.text('/courses/STA1000F'), /studying STA1000F/, 'two students are too few to show');
  run.run(users[2].id, 'STA1000F', Study.saDay(now), now - 60_000, now - 5_000);
  assert.match(await anon.text('/courses/STA1000F'), /3 students are studying STA1000F on Kwaai right now/, 'the stale one is not counted');
  assert.match(await anon.text('/study'), /\d+ UCT students? (is|are) studying on Kwaai right now/);
  assert.match(await anon.text('/'), /\d+ UCT students are studying on Kwaai right now\. <a href="\/study">Join them/, 'the home page shows the live count too');
  assert.match(await anon.text('/courses/STA1000F'), /href="\/study\?course=STA1000F">Study this course/);

  // a group sees which members are studying, what, and for how long
  const made = await users[0].b.post('/groups', { name: 'Stats crew', me: 'Ama' });
  const code = made.headers.get('location').slice(3);
  await users[1].b.post(`/g/${code}/join`, { me: 'Bo' });
  await users[3].b.post(`/g/${code}/join`, { me: 'Dee' });
  const page = await users[1].b.text(`/g/${code}`);
  assert.match(page, /Studying now[\s\S]*?<strong>Ama<\/strong> · <a class="code" href="\/courses\/STA1000F">STA1000F<\/a> · 20 min in/);
  assert.match(page, /<strong>Bo<\/strong> \(you\)/);
  assert.doesNotMatch(page, /<strong>Dee<\/strong>/, 'a stale timer is not "studying now"');
  db.prepare(`DELETE FROM study_sessions WHERE course = 'STA1000F' AND status = 'running'`).run();
});

test('course pages show real weekly hours once 5 students have timed the course', async () => {
  const today = Study.saDay(Date.now());
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', 'PHY1012F', ?, 0, 0, 90, ?, 'done')`);
  const student = (n) => {
    db.prepare(`INSERT INTO users (email) VALUES (?) ON CONFLICT DO NOTHING`).run(`hours00${n}@myuct.ac.za`);
    return db.prepare('SELECT id FROM users WHERE email = ?').get(`hours00${n}@myuct.ac.za`).id;
  };
  // each started 27 days ago (4 weeks including today) and logged 4 hours a week in total
  for (const n of [1, 2, 3, 4]) add.run(student(n), Study.addDay(today, -27), 16 * 3600);
  let page = await (await fetch(`${base}/courses/PHY1012F`)).text();
  assert.match(page, /No timed study figure yet/);
  assert.match(page, /Its 18 credits suggest about \d+ h a week in total/);
  add.run(student(5), Study.addDay(today, -27), 16 * 3600);
  page = await (await fetch(`${base}/courses/PHY1012F`)).text();
  assert.match(page, /About 4 h a week<\/strong> of timed study, from 5 students who track PHY1012F/);
  db.prepare(`DELETE FROM study_sessions WHERE course = 'PHY1012F'`).run();
});

test('the weekly recap on /study and the Wrapped card', async () => {
  const s = browser();
  await s.signIn('wrap001@myuct.ac.za');
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'wrap001@myuct.ac.za'`).get().id;
  const today = Study.saDay(Date.now());
  const monday = Study.addDay(today, -Study.weekdayOf(today));
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', ?, ?, 0, 0, 90, ?, 'done')`);
  add.run(uid, 'CSC1015F', Study.addDay(monday, -6), 90 * 60); // last Tuesday
  add.run(uid, 'CSC1015F', Study.addDay(monday, -5), 60 * 60); // last Wednesday
  add.run(uid, '', Study.addDay(monday, -12), 50 * 60); // the week before
  let page = await s.text('/study');
  assert.match(page, /Last week[\s\S]*?<strong>2 h 30 min<\/strong> over 2 days, up 200% on the week before\./);
  assert.match(page, /Most time on CSC1015F \(2 h 30 min\)/);
  assert.doesNotMatch(page, /You came/, 'no rank for a student who is not on the leaderboards');
  await s.post('/account/profile', { join: '1', show: 'anon', faculty: 'sci' });
  assert.match(await s.text('/study'), /You came \d+(st|nd|rd|th) at UCT and \d+(st|nd|rd|th) in Science\./);

  // Wrapped, for the semester that holds last Tuesday (if it was in a semester at all)
  const terms = require('../data/terms.json').years;
  const tue = Study.addDay(monday, -6);
  const sem = Object.entries(terms).flatMap(([y, t]) => ['s1', 's2'].map((k) => ({ year: y, term: k, ...t[k] }))).find((x) => tue >= x.start && tue <= x.end);
  if (sem) {
    page = await s.text(`/study/wrapped?year=${sem.year}&term=${sem.term}`);
    const inSem = [[Study.addDay(monday, -6), 90], [Study.addDay(monday, -5), 60], [Study.addDay(monday, -12), 50]].filter(([d]) => d >= sem.start && d <= sem.end);
    const hours = Math.round(inSem.reduce((n, [, m]) => n + m, 0) / 6) / 10;
    assert.ok(page.includes(`class="wrapped-big" data-count="${inSem.reduce((n, [, m]) => n + m, 0)}" data-unit="hours">${hours} h</p>`), `${hours} h of timed study in the semester`);
    assert.match(page, /<b>CSC1015F<\/b> Computer Science 1015/);
    assert.match(page, /Longest streak<\/dt><dd>2 days/);
    assert.doesNotMatch(/<article class="wrapped-card"[\s\S]*?<\/article>/.exec(page)[0], /wrap001/, 'no email on the card');
  }
  assert.equal((await s.get('/study/wrapped?year=1999&term=s1')).status, 200, 'an unknown semester falls back to the latest');
  assert.match((await browser().get('/study/wrapped')).headers.get('location'), /^\/login/);
});

test('admin sign-in: off without a hash, password checked, moderator powers, rate limited', async () => {
  assert.equal((await fetch(`${base}/admin/login`)).status, 404, 'no ADMIN_PASSWORD_HASH, no admin sign-in');
  const adb = openDb(':memory:');
  seed(adb, { samples: false });
  const srv = createApp(adb, { devMode: true, adminPasswordHash: Admin.hashPassword('test-only-password-123') }).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const root = `http://localhost:${srv.address().port}`;
  try {
    const b = browser(() => root);
    assert.match(await b.text('/admin/login'), /Admin sign-in/);
    assert.equal((await b.post('/admin/login', { username: 'kwaai', password: 'wrong-password' })).status, 401);
    assert.equal((await b.post('/admin/login', { username: 'someone', password: 'test-only-password-123' })).status, 401);
    const ok = await b.post('/admin/login', { username: 'Kwaai ', password: 'test-only-password-123' });
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.get('location'), '/study');
    const admin = adb.prepare(`SELECT * FROM users WHERE email = 'admin@kwaai.invalid'`).get();
    assert.deepEqual([admin.is_admin, admin.is_test], [1, 1]);
    assert.equal((await b.get('/mod')).status, 200, 'the admin can moderate');
    assert.match(await b.text('/study'), /Your study/, 'and sees the study dashboard');
    assert.equal((await browser(() => root).post('/login', { email: 'admin@kwaai.invalid' })).status, 400, 'the email sign-in can never reach it');
    // 5 tries per 15 minutes from one address (three used above), then even the right password waits
    assert.equal((await b.post('/admin/login', { username: 'kwaai', password: 'nope-nope-nope' })).status, 401);
    assert.equal((await b.post('/admin/login', { username: 'kwaai', password: 'nope-nope-nope' })).status, 401);
    assert.equal((await b.post('/admin/login', { username: 'kwaai', password: 'test-only-password-123' })).status, 429);
  } finally {
    srv.close();
  }
});

test('test accounts stay out of everything students see, and show for an admin', async () => {
  const now = Date.now();
  const today = Study.saDay(now);
  const ids = [1, 2, 3, 4, 5, 6].map((n) => {
    db.prepare(`INSERT INTO users (email, is_test) VALUES (?, 1) ON CONFLICT DO NOTHING`).run(`testonly${n}@kwaai.invalid`);
    return db.prepare('SELECT id FROM users WHERE email = ?').get(`testonly${n}@kwaai.invalid`).id;
  });
  db.prepare(`INSERT OR REPLACE INTO profiles (user_id, uni, display_name, show_name, faculty) VALUES (?, 'uct', 'Testy McTest', 1, 'sci')`).run(ids[0]);
  const done = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', 'BIO1000F', ?, 0, 0, 90, ?, 'done')`);
  done.run(ids[0], today, 5 * 3600);
  for (const id of ids.slice(1)) done.run(id, Study.addDay(today, -27), 16 * 3600); // five test students' course hours
  const running = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, status) VALUES (?, 'uct', 'BIO1000F', ?, ?, ?, 50, 'running')`);
  for (const id of ids.slice(0, 3)) running.run(id, today, now - 600_000, now - 5_000);

  const student = browser();
  await student.signIn('realone01@myuct.ac.za');
  await student.post('/account/profile', { join: '1', show: 'anon' });
  assert.doesNotMatch(await student.text('/study/leaderboards?period=day'), /Testy McTest/);
  const course = await student.text('/courses/BIO1000F');
  assert.doesNotMatch(course, /studying BIO1000F/);
  assert.match(course, /No timed study figure yet/);

  const admin = browser();
  await admin.signIn('realadmin01@myuct.ac.za');
  db.prepare(`UPDATE users SET is_admin = 1 WHERE email = 'realadmin01@myuct.ac.za'`).run();
  assert.match(await admin.text('/study/leaderboards?period=day'), /Testy McTest/);
  const seen = await admin.text('/courses/BIO1000F');
  assert.match(seen, /3 students are studying BIO1000F/);
  assert.match(seen, /About 4 h a week<\/strong> of timed study, from 5 students/);
  db.prepare(`DELETE FROM study_sessions WHERE course = 'BIO1000F'`).run();
});

test('test tools: only for the admin, only with TEST_TOOLS, and each one writes test data', async () => {
  // its own small servers: the shared one has used up its sign-ins for this 15 minutes
  const odb = openDb(':memory:');
  seed(odb, { samples: false });
  const offSrv = createApp(odb, { devMode: true, adminPasswordHash: Admin.hashPassword('test-only-password-123') }).listen(0);
  await new Promise((r) => offSrv.once('listening', r));
  try {
    const off = browser(() => `http://localhost:${offSrv.address().port}`);
    await off.post('/admin/login', { username: 'kwaai', password: 'test-only-password-123' });
    assert.equal((await off.get('/mod')).status, 200, 'signed in as the admin');
    assert.equal((await off.get('/admin/tools')).status, 404, 'no TEST_TOOLS, no tools, even for an admin');
    assert.doesNotMatch(await off.text('/study'), />Test tools</);
  } finally {
    offSrv.close();
  }

  const tdb = openDb(':memory:');
  seed(tdb, { samples: false });
  const srv = createApp(tdb, { devMode: true, testTools: true, adminPasswordHash: Admin.hashPassword('test-only-password-123') }).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const root = `http://localhost:${srv.address().port}`;
  try {
    const student = browser(() => root);
    await student.signIn('toolsstudent@myuct.ac.za');
    assert.equal((await student.get('/admin/tools')).status, 404, 'students never get the tools');
    assert.equal((await student.post('/admin/tools/history', {})).status, 404);

    const a = browser(() => root);
    await a.post('/admin/login', { username: 'kwaai', password: 'test-only-password-123' });
    assert.match(await a.text('/admin/tools'), /Set a streak/);
    assert.match(await a.text('/study'), /href="\/admin\/tools"[^>]*>Test tools/, 'a header link while the tools are on');
    const aid = tdb.prepare(`SELECT id FROM users WHERE email = 'admin@kwaai.invalid'`).get().id;
    const sessions = () => tdb.prepare('SELECT COUNT(*) AS n FROM study_sessions WHERE user_id = ?').get(aid).n;
    const streakOn = async () => Number(/<dt>Streak<\/dt><dd><span class="streak[^"]*" data-streak="(\d+)"/.exec(await a.text('/study'))[1]);

    await a.post('/admin/tools/streak', { days: '7', ends: 'today' });
    const seven = await streakOn();
    assert.ok(seven >= 7, 'a 7-day streak (more only if the day before was a vacation)');
    if (seven === 7) assert.match(await a.text('/study'), /data-milestone="7 days\. A full week\."/, 'a milestone gets its line');
    assert.match(await a.text('/study'), /Today counts\./);
    await a.post('/admin/tools/streak', { days: '3', ends: 'yesterday' });
    assert.match(await a.text('/study'), /Study \d+ more minutes today to keep it going|the vacation/);

    const today = Study.saDay(Date.now());
    assert.equal((await a.post('/admin/tools/study', { day: today, course: 'NOPE1234X', minutes: '45' })).status, 303);
    assert.equal((await a.post('/admin/tools/study', { day: '2001-01-01', course: '', minutes: '45' })).status, 303);
    const before = sessions();
    await a.post('/admin/tools/study', { day: today, course: 'csc1015f', minutes: '45' });
    assert.equal(sessions(), before + 1, 'only the valid one was added');
    assert.match(await a.text(`/study?day=${today}`), /CSC1015F<\/a> · \d+ (h|min)/);

    await a.post('/admin/tools/history', {});
    assert.ok(sessions() > 100, 'six months of history');
    await a.post('/admin/tools/clear-mine', {});
    assert.equal(sessions(), 0);
    assert.equal(tdb.prepare(`SELECT is_test FROM users WHERE id = ?`).get(aid).is_test, 1, 'everything made here belongs to a test account');
  } finally {
    srv.close();
  }
});

// Fixes today's date for one test (the server runs in this process, so it sees it too): a study season needs a few
// days behind it, and there is no semester to show in January.
const inMarch = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-10T10:00:00Z') });

// A fresh server and database for one test, with the admin set up and signed in. The shared server is used by every
// test, so its per-address sign-in limit runs out; these start clean.
const fullReview = (yearsAgo, body = '') => ({ lecturer_id: 'none', year: String(new Date().getFullYear() - yearsAgo), teaching: 4, engagement: 4, exams: 4, support: 4, difficulty: 3, workload: 3, body, agree: '1' });

test('a removed review cannot be deleted, or dodged by posting for another year', () => withAdminServer({}, async ({ db: sdb, admin, browser: newBrowser }) => {
  const author = newBrowser();
  await author.signIn('rmv001@myuct.ac.za');
  await author.post('/courses/MEC2047F/review', fullReview(0, 'First go'));
  const { id } = sdb.prepare(`SELECT id FROM reviews`).get();
  await admin.post(`/mod/reviews/${id}/remove`, {});
  assert.doesNotMatch(await author.text('/account'), new RegExp(`/reviews/${id}/delete`), 'no Delete button that would be refused');
  await author.post(`/reviews/${id}/delete`, {});
  assert.equal(sdb.prepare('SELECT status FROM reviews WHERE id = ?').get(id)?.status, 'removed');
  await author.post('/courses/MEC2047F/review', fullReview(1, 'First go'));
  const again = sdb.prepare('SELECT status, flags FROM reviews WHERE id != ?').get(id);
  assert.equal(again.status, 'held');
  assert.match(again.flags, /Author had a review or tip removed on this course/);
  const other = newBrowser();
  await other.signIn('rmv002@myuct.ac.za');
  await other.post('/courses/MEC2047F/review', fullReview(0, 'Someone else'));
  assert.match(await newBrowser().text('/courses/MEC2047F'), /1 review\b/, 'other students are published as usual');
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM reviews WHERE status = 'published'`).get().n, 1);
}));

test('deleting a reported review does not get later ones round a moderator', () => withAdminServer({}, async ({ db: sdb, admin, browser: newBrowser }) => {
  const signedIn = async (email) => { const b = newBrowser(); await b.signIn(email); return b; };
  const reader = await signedIn('dlr009@myuct.ac.za');
  const complain = {
    report: (id) => reader.post(`/reviews/${id}/report`, { reason: 'spam' }),
    takedown: (id) => newBrowser().post('/takedown', { review_id: String(id), name: 'A Person', email: 'a@example.com', details: 'Please remove' }),
    nothing: () => {},
  };
  for (const [n, how] of Object.keys(complain).entries()) {
    const author = await signedIn(`dlr00${n}@myuct.ac.za`);
    const mine = () => sdb.prepare(`SELECT r.id, r.status, r.flags FROM reviews r JOIN users u ON u.id = r.user_id WHERE u.email = ?`).get(`dlr00${n}@myuct.ac.za`);
    await author.post('/courses/MEC2047F/review', fullReview(0, 'First go'));
    const first = mine().id;
    await complain[how](first);
    assert.equal(mine().status, 'published', `${how} does not hide it`);
    await author.post(`/reviews/${first}/delete`, {});
    assert.equal(mine(), undefined, 'a reported review can still come down');
    await author.post('/courses/MEC2047F/review', fullReview(0, 'Second go'));
    const second = mine();
    if (how === 'nothing') { assert.equal(second.status, 'published'); continue; }
    assert.equal(second.status, 'held', how);
    assert.match(second.flags, /Author deleted a reported review, or a removed review or tip, on this course/);
    await admin.post(`/mod/reviews/${second.id}/approve`, {});
    assert.equal(mine().status, 'published');
  }
}));

test('deleting the account and signing up again does not undo a removal', () => withAdminServer({}, async ({ db: sdb, admin, browser: newBrowser }) => {
  const email = 'dla001@myuct.ac.za';
  const author = newBrowser();
  await author.signIn(email);
  await author.post('/courses/MEC2047F/review', fullReview(0, 'First go'));
  await admin.post(`/mod/reviews/${sdb.prepare('SELECT id FROM reviews').get().id}/remove`, {});
  await author.post('/account/delete', {});
  const back = newBrowser();
  await back.signIn(email);
  const vote = async (tip) => {
    await back.post('/courses/MEC2047F/verdict', { lekker: '1', year: String(new Date().getFullYear()), tip, agree: '1' });
    return sdb.prepare('SELECT status FROM verdicts').get().status;
  };
  assert.equal(await vote('Start the project early'), 'held');
  assert.equal(await vote(''), 'published');
  await back.post('/courses/MEC2047F/review', fullReview(0));
  await back.post('/courses/MAM1031F/review', fullReview(0));
  const status = (course) => sdb.prepare('SELECT status FROM reviews WHERE course = ?').get(course).status;
  assert.equal(status('MEC2047F'), 'held');
  assert.equal(status('MAM1031F'), 'published');
  const holds = sdb.prepare('SELECT * FROM review_holds').all();
  assert.equal(holds.length, 1);
  assert.doesNotMatch(holds[0].who, /dla001|MEC2047F/i);
  assert.deepEqual(JSON.parse(await back.text('/account/data')).courses_where_your_posts_are_checked_first, ['MEC2047F']);
  sdb.exec(`UPDATE review_holds SET created_at = datetime('now', '-13 months')`);
  cleanUp(sdb);
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM review_holds').get().n, 0);
}));

test('a new review never inherits the approval of a deleted one', () => withAdminServer({}, async ({ db: sdb, admin, browser: newBrowser }) => {
  const author = newBrowser();
  await author.signIn('reu001@myuct.ac.za');
  await author.post('/courses/MEC2047F/review', fullReview(0, 'he is an idiot honestly'));
  const first = sdb.prepare(`SELECT id FROM reviews WHERE status = 'held'`).get().id;
  await admin.post(`/mod/reviews/${first}/approve`, {});
  await author.post(`/reviews/${first}/delete`, {});
  await author.post('/courses/MEC2047F/review', fullReview(0, 'Second go'));
  const { id } = sdb.prepare('SELECT id FROM reviews').get();
  assert.notEqual(id, first);
  const reader = newBrowser();
  await reader.signIn('reu002@myuct.ac.za');
  await reader.post(`/reviews/${id}/report`, { reason: 'defamation' });
  assert.equal(sdb.prepare('SELECT status FROM reviews WHERE id = ?').get(id).status, 'held');
}));

test('the comment and ranking thresholds count students, not reviews', () => withAdminServer({}, async ({ browser: newBrowser }) => {
  const student = async (n, code, reviews) => {
    const b = newBrowser();
    await b.signIn(`cnt00${n}@myuct.ac.za`);
    for (const r of reviews) assert.equal((await b.post(`/courses/${code}/review`, r)).status, 303);
  };
  await student(1, 'MEC2047F', [fullReview(0, 'Only comment here')]);
  await student(2, 'MEC2047F', [0, 1, 2, 3].map((y) => fullReview(y)));
  const anon = newBrowser();
  let page = await anon.text('/courses/MEC2047F');
  assert.doesNotMatch(page, /Only comment here/);
  assert.match(page, /2 reviewers so far.*3 more reviewers to go/);
  for (const n of [3, 4, 5]) await student(n, 'MEC2047F', [fullReview(0)]);
  assert.match(await anon.text('/courses/MEC2047F'), /Only comment here/);

  await student(6, 'MAM1031F', [0, 1, 2].map((y) => fullReview(y)));
  for (const n of [7, 8, 9]) await student(n, 'STA1006S', [fullReview(0)]);
  const ranks = await anon.text('/rankings?cat=best');
  assert.match(ranks, /STA1006S/);
  assert.doesNotMatch(ranks, /MAM1031F/);
}));

async function withAdminServer(options, fn) {
  const sdb = openDb(':memory:');
  seed(sdb, { samples: false });
  const srv = createApp(sdb, { devMode: true, adminPasswordHash: Admin.hashPassword('test-only-password-123'), ...options }).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const root = () => `http://localhost:${srv.address().port}`;
  try {
    const admin = browser(root);
    await admin.post('/admin/login', { username: 'kwaai', password: 'test-only-password-123' });
    await fn({ db: sdb, admin, browser: () => browser(root) });
  } finally {
    srv.close();
  }
}

test('test tools: fake students fill the boards and a group, course hours, and clearing all test data', () => withAdminServer({ testTools: true }, async ({ db: sdb, admin, browser: newBrowser }) => {
  const made = await admin.post('/admin/tools/students', {});
  const groupPage = made.headers.get('location');
  assert.match(groupPage, /^\/g\/[A-HJ-NP-Z2-9]{8}$/);
  const group = await admin.text(groupPage);
  assert.match(group, /Test group/);
  assert.match(group, /Studying now[\s\S]*?Thandi M/, 'four are studying now');
  assert.equal((group.match(/class="board-row/g) || []).length, 9, 'you and eight test students');
  const board = await admin.text('/study/leaderboards?period=month');
  assert.match(board, /Thandi M/);
  assert.match(board, /2nd-year Computer Science student|1st-year Applied Statistics student/, 'anonymous ones by year and major');
  assert.match(await admin.text('/study'), /[4-9]\d* UCT students are studying on Kwaai right now|\b4 UCT students/, 'live count for the admin');

  const student = newBrowser();
  await student.signIn('realstudent@myuct.ac.za');
  assert.doesNotMatch(await student.text('/study/leaderboards?period=month'), /Thandi M/, 'students never see test students');

  assert.match((await admin.post('/admin/tools/course-hours', { course: 'nope' })).headers.get('location'), /\/admin\/tools$/);
  const hours = await admin.post('/admin/tools/course-hours', { course: 'csc1015f' });
  assert.equal(hours.headers.get('location'), '/courses/CSC1015F');
  // at least the six from this tool (the test students' general history can include CSC1015F too)
  assert.match(await admin.text('/courses/CSC1015F'), /h a week<\/strong> of timed study, from ([6-9]|1\d) students/);
  assert.match(await student.text('/courses/CSC1015F'), /No timed study figure yet/, 'students see no test hours');

  await admin.post('/admin/tools/clear-all', {});
  const count = (sql) => sdb.prepare(sql).get().n;
  assert.equal(count(`SELECT COUNT(*) AS n FROM users WHERE is_test = 1 AND is_admin = 0`), 0, 'test students deleted');
  assert.equal(count(`SELECT COUNT(*) AS n FROM study_groups`), 0);
  assert.equal(count(`SELECT COUNT(*) AS n FROM study_sessions WHERE user_id IN (SELECT id FROM users WHERE is_test = 1)`), 0);
  assert.equal(count(`SELECT COUNT(*) AS n FROM users WHERE email = 'realstudent@myuct.ac.za'`), 1, 'real students untouched');
  assert.equal((await admin.get('/admin/tools')).status, 200, 'the admin is still signed in');
}));

test('the streak celebration plays once a day and stays still for people who prefer less motion', async () => {
  const css = await (await fetch(`${base}/style.css`)).text();
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.streak\.is-lit \.flame, \.streak\.celebrate \.flame, \.streak\.celebrate \.streak-n, \.milestone-note \{ animation: none; \} \.confetti \{ display: none; \} \}/);
  const js = await (await fetch(`${base}/app.js`)).text();
  assert.match(js, /const KEY = 'kwaai\.celebrated';/, 'remembered per device');
  assert.match(js, /prefers-reduced-motion: reduce/);
});

test('the running timer sits in a progress ring, and the signed-out timer gets the same ring', () => withAdminServer({}, async ({ admin, browser: newBrowser }) => {
  const anon = await newBrowser().text('/study');
  assert.match(anon, /<template data-ring-svg><svg class="ring"[\s\S]*?class="ring-check"/);
  await admin.post('/study/start', { course: 'CSC1015F', minutes: '25' });
  const page = await admin.text('/study');
  assert.match(page, /<div class="timer-ring" data-ring data-total="1500">\s*<svg class="ring"[\s\S]*?<p class="study-clock" role="timer"/);
  assert.doesNotMatch(page, /data-ring-svg/, 'signed in, the ring is already on the page');
  const css = await (await fetch(`${base}/style.css`)).text();
  assert.match(css, /\.timer-ring\.done \.ring-check \{ opacity: 1;/, 'the check mark appears when the session ends');
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.ring-fill \{ transition: none; \}/);
}));

test('numbers count up, the heatmap fills in and rows slide in, all still under reduced motion', () => withAdminServer({}, async ({ db: sdb, admin }) => {
  const id = sdb.prepare(`SELECT id FROM users WHERE email = 'admin@kwaai.invalid'`).get().id;
  sdb.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 90, 4500, 'done')`).run(id, Study.saDay(Date.now()));
  const page = await admin.text('/study');
  assert.match(page, /<dd data-count="75">1 h 15 min<\/dd>/, 'the server writes the final text; the count-up only animates towards it');
  assert.match(page, /<div class="heatmap" data-reveal role="img"/);
  const css = await (await fetch(`${base}/style.css`)).text();
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.heatmap\.pre-reveal > \* \{ opacity: 1; transform: none; transition: none; \} \.goal-track i, \.board-row, \.board-row\.board-you \{ animation: none; \} \}/);
  const js = await (await fetch(`${base}/app.js`)).text();
  assert.match(js, /if \(window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches \|\| !\('IntersectionObserver' in window\)\) return;/, 'no motion, or an old browser: numbers just show');
}));

test('every bit of site-wide motion has a reduced-motion rule', async () => {
  const css = await (await fetch(`${base}/style.css`)).text();
  const calm = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([^@]*?)\}\s*\}/g)].map((m) => m[1]).join(' ');
  for (const selector of ['.nav a', '.btn', '.path', 'a.card.today-strip', '.flash', '.chip', 'main#main', '.board-row', '.goal-track i', '.confetti', '.ring-fill', '.live-dot']) {
    assert.ok(calm.includes(selector), `${selector} stops moving under reduced motion`);
  }
});

test('a link that changes one setting keeps the courses saved on this device', async () => {
  const b = browser();
  await b.get('/plan?add=CSC1015S');
  const week = await b.text('/week?t=s2');
  assert.doesNotMatch(week, /Your plan is empty/, 'switching semester by link keeps the saved courses');
  assert.match(week, /CSC1015S/);
  assert.match(await b.text('/week?c=MAM1032S&t=s2'), /MAM1032S/, 'a link with its own courses still shows those');
});

test('a friend\'s plan link offers to become your plan', async () => {
  const b = browser();
  await b.get('/plan?add=STA1000S');
  let page = await b.text('/plan?c=CSC1015S,MAM1032S');
  assert.match(page, /This plan came from a link/);
  const plan = /action="\/plan\/adopt">[\s\S]*?name="plan" value="([^"]*)"/.exec(page)[1].replace(/&amp;/g, '&');
  await b.get('/plan?c=CSC1015S,MAM1032S&adopt=1');
  assert.equal((await b.get('/plan')).headers.get('location'), '/plan?c=STA1000S', 'a link alone no longer replaces the plan saved on this device');
  assert.doesNotMatch(await b.text('/today'), /CSC1015S|MAM1032S/);
  const res = await b.post('/plan/adopt', { plan });
  assert.equal(res.status, 303);
  page = await b.text(res.headers.get('location'));
  assert.match(page, /This is your plan now/);
  assert.doesNotMatch(page, /This plan came from a link/);
  assert.match(await b.text('/today'), /CSC1015S|MAM1032S/, 'Today uses the adopted plan');
  assert.doesNotMatch(await b.text('/plan?add=PHY1013S').then(() => b.text('/plan')), /This plan came from a link/, 'your own plan never shows the banner');
});

test('phones get a tab bar: four tabs, a More sheet, and the right one lit', async () => {
  const study = await (await fetch(`${base}/plan`)).text();
  const bar = /<nav class="tabbar" aria-label="App">[\s\S]*?<\/nav>/.exec(study)[0];
  assert.deepEqual([...bar.matchAll(/<a href="(\/[a-z]+)" class="tab"/g)].map((m) => m[1]), ['/today', '/plan', '/week', '/courses']);
  assert.match(bar, /<a href="\/plan" class="tab" aria-current="page">/);
  assert.match(bar, /<details class="tab tab-more" data-tab-more>\s*<summary >/, 'More is not lit on a tab page');
  for (const href of ['/study', '/marks', '/study/leaderboards', '/groups', '/rankings']) assert.match(bar, new RegExp(`<a href="${href}"`));
  assert.doesNotMatch(bar, /\/mod|\/admin\/tools/, 'no admin links for visitors');
  const marks = await (await fetch(`${base}/marks`)).text();
  assert.match(marks, /<summary aria-current="page">/, 'a More page lights More');
  assert.match(marks, /<a href="\/marks" aria-current="page">/);
  assert.doesNotMatch(/<nav class="tabbar"[\s\S]*?<\/nav>/.exec(marks)[0], /class="tab" aria-current/, 'and no tab with it');
  assert.match(study, /viewport-fit=cover/, 'room for the home bar on phones with no button');
});

test('custom timer: the fields are on the page and a custom length starts a session', () => withAdminServer({}, async ({ admin }) => {
  const page = await admin.text('/study');
  assert.match(page, /<input type="radio" name="minutes" value="custom">/);
  for (const name of ['focus', 'break', 'rounds', 'long', 'auto']) assert.match(page, new RegExp(`name="${name}"`), name);
  const started = await (await admin.post('/study/start', { minutes: 'custom', focus: '40', course: '' }, { headers: { accept: 'application/json' } })).json();
  assert.equal(started.plannedMin, 40);
  const css = await (await fetch(`${base}/style.css`)).text();
  assert.match(css, /\.study-form:has\(input\[name="minutes"\]\[value="custom"\]:checked\) \.custom-timer \{ display: grid; \}/, 'the fields show only while Custom is picked, no script needed');
}));

test('timer sounds: the settings are on /study and the sound file is served and saved for offline', async () => {
  const page = await (await fetch(`${base}/study`)).text();
  assert.match(page, /<details class="card panel sound-settings" data-sound-settings>/);
  assert.match(page, /<select name="focus"><option value="bell" selected>Bell<\/option><option value="birds" >Birdsong<\/option>/);
  assert.match(page, /<select name="break">[\s\S]*?<option value="birds" selected>Birdsong<\/option>/);
  assert.match(page, /<script src="\/sounds\.js" defer><\/script>/);
  const js = await (await fetch(`${base}/sounds.js`)).text();
  for (const name of ['bell', 'birds', 'chime', 'marimba', 'beep']) assert.ok(js.includes(`    ${name}: (c, out) =>`), name);
  assert.match(await (await fetch(`${base}/sw.js`)).text(), /'\/sounds\.js'/);
});

test('marks rows carry labels for the phone layout, and phone fields are big enough not to zoom', async () => {
  const page = await (await fetch(`${base}/marks`)).text();
  for (const label of ['Part', 'Weight (%)', 'Final exam', 'Your mark (%)']) assert.ok(page.includes(`<td data-label="${label}"`), label);
  const css = await (await fetch(`${base}/style.css`)).text();
  assert.match(css, /\.marks-table td\[data-label\]::before \{ content: attr\(data-label\);/);
  assert.match(css, /@media \(max-width: 680px\) \{\s*input, select, textarea,[^}]*\{ font-size: 16px; \}/, 'no zoom on iPhones');
});

test('the vote box folds the optional tip away, and opens it once you have one', () => withAdminServer({}, async ({ admin }) => {
  assert.match(await admin.text('/courses/CSC1015F'), /<details class="verdict-extra" >\s*<summary>Add a tip for next year/);
  await admin.post('/courses/CSC1015F/verdict', { lekker: '1', year: String(new Date().getFullYear()), tip: 'Do every past paper' });
  const page = await admin.text('/courses/CSC1015F');
  assert.match(page, /<details class="verdict-extra" open>/);
  assert.match(page, /value="Do every past paper"/);
}));

test('getting onto home screens: shortcuts, the install banner, and the study timer offline', async () => {
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  assert.equal(manifest.shortcuts[0].url, '/study', 'Start studying is the first shortcut');
  assert.equal(manifest.display, 'standalone');
  const page = await (await fetch(`${base}/today`)).text();
  assert.match(page, /<aside class="install-banner card" data-install hidden aria-label="Add Kwaai to your home screen">/, 'hidden until the script decides');
  const sw = await (await fetch(`${base}/sw.js`)).text();
  assert.match(sw, /const OFFLINE_PAGES = \[[^\]]*'\/study'/, 'the study page is saved for offline');
  const js = await (await fetch(`${base}/app.js`)).text();
  assert.match(js, /if \(offline && navigator\.onLine !== false\) return;/, 'online and signed in, the server times it');
  assert.match(js, /if \(s\.days < 2 \|\|/, 'the banner waits for a second day');
});

test('fonts come from Kwaai itself: no other site, preloaded, allowed by the CSP and saved for offline', async () => {
  const res = await fetch(`${base}/`);
  const page = await res.text();
  assert.doesNotMatch(page, /fonts\.googleapis|fonts\.gstatic/);
  assert.match(page, /<link rel="preload" href="\/fonts\/inter-latin\.woff2" as="font" type="font\/woff2" crossorigin>/);
  assert.match(res.headers.get('content-security-policy'), /font-src 'self';/);
  for (const file of ['inter-latin.woff2', 'bricolage-grotesque-latin.woff2']) {
    const font = await fetch(`${base}/fonts/${file}`);
    assert.equal(font.status, 200, file);
    assert.equal(Buffer.from(await font.arrayBuffer()).subarray(0, 4).toString(), 'wOF2', `${file} is a WOFF2 font`);
  }
  assert.match(await (await fetch(`${base}/sw.js`)).text(), /'\/fonts\/inter-latin\.woff2'/);
});

test('our CSS and JS go out gzipped, with an ETag, and nothing outside public is reachable', async () => {
  const res = await fetch(`${base}/style.css`, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  assert.match(res.headers.get('content-type'), /text\/css/);
  const tag = res.headers.get('etag');
  assert.ok(tag);
  assert.match(await res.text(), /\.tabbar/, 'the browser gets the real CSS back');
  assert.equal((await fetch(`${base}/style.css`, { headers: { 'accept-encoding': 'gzip', 'if-none-match': tag } })).status, 304);
  assert.equal((await fetch(`${base}/sw.js`)).headers.get('cache-control'), 'no-cache');
  assert.notEqual((await fetch(`${base}/..%2Fsrc%2Fapp.js`)).status, 200);
  assert.notEqual((await fetch(`${base}/%2e%2e/src/app.js`)).status, 200);
});

test('staff sign in with @uct.ac.za, and can read but not rate', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const staff = newBrowser();
  await staff.signIn('jane.lecturer@uct.ac.za');
  assert.equal(sdb.prepare(`SELECT role FROM users WHERE email = 'jane.lecturer@uct.ac.za'`).get().role, 'staff');
  assert.match(await staff.text('/courses/CSC1015F'), /Computer Science 1015/, 'staff can read course pages');
  assert.equal((await staff.get('/courses/CSC1015F/review')).status, 403);
  assert.equal((await staff.post('/courses/CSC1015F/verdict', { lekker: '1', year: String(new Date().getFullYear()) })).status, 403, 'no votes from staff');
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM verdicts`).get().n, 0);
  const student = newBrowser();
  await student.signIn('stud001@myuct.ac.za');
  assert.equal(sdb.prepare(`SELECT role FROM users WHERE email = 'stud001@myuct.ac.za'`).get().role, 'student');
  assert.equal((await student.get('/courses/CSC1015F/review')).status, 200, 'students still can');
  assert.equal((await newBrowser().post('/login', { email: 'someone@gmail.com' })).status, 400);
  assert.ok((await newBrowser().text('/login')).includes(String.raw`pattern="[A-Za-z0-9._%+\-]+@(myuct\.)?uct\.ac\.za"`), 'the form takes both addresses');
}));

test('the Class tab posts announcements and dates and comes back to itself; the class page is tabbed', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const lecturer = newBrowser();
  await lecturer.signIn('tab.lecturer@uct.ac.za');
  const path = (await lecturer.post('/classes', { course: 'CSC1015F', year: '2027', me: 'Dr T' })).headers.get('location');
  const page = await lecturer.text(path);
  for (const tab of ['students', 'attendance', 'class', 'setup']) assert.match(page, new RegExp(`<div class="class-tab" id="tab-${tab}" data-tab="${tab}">`), tab);
  assert.match(page, /<nav class="class-tabs"[\s\S]*?See it as students do/);
  const code = sdb.prepare('SELECT code FROM classes').get().code;
  const posted = await lecturer.post(`/c/${code}/announcements`, { body: 'Prac 3 moved to Thursday', back: `${path}#announcements` });
  assert.equal(posted.headers.get('location').split('?')[0], `${path}#announcements`);
  const dated = await lecturer.post(`/c/${code}/dates`, { type: 'test', title: 'Test 1', date: '2099-03-01', back: `${path}#dates` });
  assert.equal(dated.headers.get('location').split('?')[0], `${path}#dates`);
  const after = await lecturer.text(path);
  assert.match(after, /id="tab-class"[\s\S]*Prac 3 moved to Thursday[\s\S]*Test 1/);
  const away = await lecturer.post(`/c/${code}/announcements`, { body: 'Another one', back: 'https://evil.example/x' });
  assert.equal(away.headers.get('location').split('?')[0], `/c/${code}#announcements`, 'an outside address is ignored');
}));

test('pages lecturers can reach use plain wording and no emoji', async () => {
  const missing = await fetch(`${base}/no-such-page`);
  const page = await missing.text();
  assert.equal(missing.status, 404);
  assert.match(page, /Page not found/);
  assert.doesNotMatch(page, /big-emoji/);
  assert.doesNotMatch(await (await fetch(`${base}/rules`)).text(), /[Rr]oast/);
  const form = JSON.stringify([...require('../src/ratings').QUALITY, ...require('../src/ratings').SCALES, ...require('../src/ratings').TAGS]);
  assert.doesNotMatch(form, /Funny|funny|Chilled|Brutal|Fun & interactive/);
});

test('accessibility basics: 12px text floor, no fake menu, decorative emoji hidden, touch targets', async () => {
  const css = await (await fetch(`${base}/style.css`)).text();
  assert.deepEqual([...css.matchAll(/font-size:\s*(\.\d+)rem/g)].map((m) => Number(m[1])).filter((n) => n < 0.75), [], 'no text under 12px');
  assert.match(css, /@media \(pointer: coarse\)[\s\S]*min-height: 44px/);
  const bar = await (await fetch(`${base}/plan`)).text();
  assert.doesNotMatch(bar, /role="menu/, 'a list of links, not an application menu');
  assert.match(await (await fetch(`${base}/rules`)).text(), /<h2><span aria-hidden="true">✅<\/span> Do<\/h2>/);
});

test('stylesheet uses design tokens: colours only in :root (plus animation stops), type from the scale', async () => {
  const css = await (await fetch(`${base}/style.css`)).text();
  const rest = css.slice(css.indexOf('}', css.indexOf(':root')));
  const stray = [...rest.matchAll(/#[0-9a-fA-F]{3,6}/g)].map((m) => m[0].toLowerCase()).filter((h) => !['#f7f7f2', '#956b00', '#3aa597', '#9dbbf5', '#6b2fb3'].includes(h));
  assert.deepEqual(stray, [], 'every other colour is a token');
  assert.deepEqual([...rest.matchAll(/font-size:\s*([\d.]+)rem/g)].map((m) => m[1]).filter((v) => !['2.6', '1.9', '2'].includes(v) && Number(v) < 2), [], 'small and medium sizes use --t-*');
  for (const t of ['--s-4', '--t-md', '--r-lg', '--tier-gold', '--info']) assert.match(css, new RegExp(`${t}:`));
});

test('lecturer pages say how staff ask for a review to be removed', async () => {
  assert.match(await (await fetch(`${base}/lecturers/1`)).text(), /Is this you\? Staff signed in with a @uct\.ac\.za email can <a href="\/takedown">/);
});

test('flashcards: add, review and reschedule; private to the student; staff refused; gone with the account', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const today = Study.saDay(Date.now());
  const a = newBrowser();
  await a.signIn('card001@myuct.ac.za');
  assert.match(await a.text('/cards'), /No cards yet/);
  assert.equal((await a.post('/cards', { course: 'NOPE1234X', front: 'Q', back: 'A' })).status, 303);
  assert.equal((await a.post('/cards', { course: 'csc1015f', front: 'x'.repeat(501), back: 'A' })).status, 303);
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM cards').get().n, 0, 'a bad course and a too-long side add nothing');
  assert.match((await a.post('/cards', { course: 'csc1015f', front: 'What is a list?', back: 'An ordered, mutable sequence' })).headers.get('location'), /^\/cards\?course=CSC1015F/);
  const card = sdb.prepare('SELECT * FROM cards').get();
  assert.deepEqual([card.course, card.due, card.reps], ['CSC1015F', today, 0]);
  assert.match(await a.text('/today'), /1 flashcard due/);
  assert.match(await a.text('/study'), /1 card due today/);

  const review = await a.text('/cards/review');
  assert.match(review, /What is a list\?[\s\S]*<summary[^>]*>Show the answer[\s\S]*An ordered, mutable sequence[\s\S]*name="grade" value="good"/, 'question, then a reveal holding the answer and grades');
  assert.equal((await a.post(`/cards/${card.id}/grade`, { grade: 'meh' })).status, 400);
  assert.equal((await a.post(`/cards/${card.id}/grade`, { grade: 'good' })).status, 303);
  const after = sdb.prepare('SELECT * FROM cards WHERE id = ?').get(card.id);
  assert.deepEqual([after.due, after.interval, after.reps], [Study.addDay(today, 1), 1, 1]);
  assert.match(await a.text('/cards/review'), /All done/);

  const b = newBrowser();
  await b.signIn('card002@myuct.ac.za');
  assert.doesNotMatch(await b.text('/cards'), /What is a list/);
  assert.equal((await b.post(`/cards/${card.id}/grade`, { grade: 'easy' })).status, 404, "another student's card is a 404");
  assert.equal((await b.post(`/cards/${card.id}/delete`, {})).status, 404);
  assert.equal(sdb.prepare('SELECT due FROM cards WHERE id = ?').get(card.id).due, Study.addDay(today, 1), 'and is unchanged');

  const staff = newBrowser();
  await staff.signIn('card.lecturer@uct.ac.za');
  assert.equal((await staff.get('/cards')).status, 403);
  assert.equal((await staff.post('/cards', { course: 'CSC1015F', front: 'Q', back: 'A' })).status, 403);

  const data = await (await a.get('/account/data')).json();
  assert.equal(data.flashcards.length, 1);
  assert.equal(data.flashcards[0].front, 'What is a list?');
  assert.equal((await a.post('/account/delete', {})).status, 303);
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM cards').get().n, 0, 'deleting the account deletes its cards');
}));

test('lecturers make classes: join link and QR, and nobody else sees the class page', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const lecturer = newBrowser();
  await lecturer.signIn('jane.smith@uct.ac.za');
  assert.match(await lecturer.text('/classes'), /<h2>New class<\/h2>/, 'staff get the new-class form');
  assert.equal((await lecturer.post('/classes', { course: 'NOPE1234X', me: 'Dr J Smith' })).status, 400);
  const made = await lecturer.post('/classes', { course: 'csc1015f', year: '2027', goal: '', name: '', me: 'Dr J Smith' });
  assert.equal(made.status, 303);
  const path = made.headers.get('location');
  assert.match(path, /^\/classes\/\d+$/);
  const cls = sdb.prepare('SELECT * FROM classes').get();
  assert.deepEqual([cls.course, cls.year, cls.name], ['CSC1015F', 2027, 'CSC1015F 2027']);
  assert.ok(cls.goal_week_min >= 60, 'the goal comes from the credits');
  const page = await lecturer.text(path);
  assert.match(page, new RegExp('/c/' + cls.code));
  assert.match(page, /<div class="class-qr" role="img"[^>]*><svg /, 'a real QR code, not escaped text');
  assert.match(await lecturer.text('/classes'), /CSC1015F 2027/);

  const student = newBrowser();
  await student.signIn('stud101@myuct.ac.za');
  assert.doesNotMatch(await student.text('/classes'), /New class/, 'students get no form');
  assert.equal((await student.post('/classes', { course: 'CSC1015F', me: 'Me' })).status, 403);
  assert.equal((await student.get(path)).status, 404, 'not theirs to see');
  const other = newBrowser();
  await other.signIn('other.lecturer@uct.ac.za');
  assert.equal((await other.get(path)).status, 404, 'another lecturer neither');
}));

// a lecturer with a CSC1015F class on a fresh server; returns its code
async function makeClass(newBrowser, email = 'jane.smith@uct.ac.za') {
  const lecturer = newBrowser();
  await lecturer.signIn(email);
  const made = await lecturer.post('/classes', { course: 'CSC1015F', year: '2027', goal: '6', name: '', me: 'Dr J Smith' });
  const page = await lecturer.text(made.headers.get('location'));
  return { lecturer, code: /\/c\/([A-HJ-NP-Z2-9]{8})/.exec(page)[1], adminPath: made.headers.get('location') };
}

test('students join a class: they see what is shared first, choose a name or anonymous, and can leave', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { code } = await makeClass(newBrowser);
  assert.match((await newBrowser().get('/c/' + code)).headers.get('location'), /^\/login\?next=%2Fc%2F/, 'sign in first, then back here');
  const s = newBrowser();
  await s.signIn('abcxyz001@myuct.ac.za');
  const join = await s.text('/c/' + code.toLowerCase());
  assert.match(join, /Join CSC1015F 2027/);
  assert.match(join, /Your student number: <strong>ABCXYZ001<\/strong>/, 'the number the lecturer will see, shown before joining');
  assert.match(join, /with Dr J Smith/);
  assert.doesNotMatch(join, /your streak/, 'the dashboard shows no streak, so joining must not promise one');
  assert.equal((await s.post('/c/' + code + '/join', { show: 'name', name: 'x' })).status, 400, 'a shown name needs 2 characters');
  assert.equal((await s.post('/c/' + code + '/join', { show: 'anon', name: '' })).status, 303);
  const m = sdb.prepare('SELECT * FROM class_members WHERE role = ?').get('student');
  assert.equal(m.anonymous, 1);
  assert.ok(m.consent_at, 'joining records consent');
  const page = await s.text('/c/' + code);
  assert.match(page, /You're in this class as <strong>Anonymous<\/strong>/);
  assert.match(await s.text('/today'), /CSC1015F/, 'the course went into the plan');
  assert.equal((await s.get('/classes/' + sdb.prepare('SELECT id FROM classes').get().id)).status, 404, 'a student never gets the lecturer page');

  const staff = newBrowser();
  await staff.signIn('another.staff@uct.ac.za');
  assert.match(await staff.text('/c/' + code), /Classes are for students to join/);
  assert.equal((await staff.post('/c/' + code + '/join', { show: 'name', name: 'Prof X' })).status, 403);

  assert.equal((await s.get('/account/data').then((r) => r.json())).classes[0].course, 'CSC1015F');
  await s.post('/c/' + code + '/leave', {});
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM class_members WHERE role = 'student'`).get().n, 0, 'leaving removes you');
  assert.match(await s.text('/c/' + code), /Join CSC1015F 2027/, 'and you are back outside');
  assert.equal((await newBrowser().get('/c/ZZZZZZZZ')).status, 303);
}));

test('deleting a lecturer account deletes their classes; deleting a student removes their memberships', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code } = await makeClass(newBrowser);
  const s = newBrowser();
  await s.signIn('abcxyz002@myuct.ac.za');
  await s.post('/c/' + code + '/join', { show: 'name', name: 'Thandi M' });
  await s.text('/c/' + code); // puts them on the class list as 'joined'
  const classId = sdb.prepare('SELECT id FROM classes').get().id;
  const sess = sdb.prepare(`INSERT INTO attendance_sessions (class_id, label, started_at) VALUES (?, 'Tut 1', ?)`).run(classId, Date.now()).lastInsertRowid;
  sdb.prepare(`INSERT INTO attendance (session_id, number, user_id, marked_at, how) VALUES (?, 'ABCXYZ002', NULL, ?, 'tutor')`).run(sess, Date.now());
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM class_roster WHERE number = 'ABCXYZ002'`).get().n, 1);
  // a second class whose lecturer pasted the official list with this student on it; they checked in by QR
  const { code: code2 } = await makeClass(newBrowser, 'other.lecturer@uct.ac.za');
  const class2 = sdb.prepare('SELECT id FROM classes WHERE code = ?').get(code2).id;
  sdb.prepare(`INSERT INTO class_roster (class_id, number, name, source) VALUES (?, 'ABCXYZ002', 'T Mokoena', 'list')`).run(class2);
  await s.post('/c/' + code2 + '/join', { show: 'name', name: 'Thandi M' });
  const userId = sdb.prepare(`SELECT id FROM users WHERE email = 'abcxyz002@myuct.ac.za'`).get().id;
  const sess2 = sdb.prepare(`INSERT INTO attendance_sessions (class_id, label, started_at) VALUES (?, 'Prac 1', ?)`).run(class2, Date.now()).lastInsertRowid;
  sdb.prepare(`INSERT INTO attendance (session_id, number, user_id, marked_at, how, device) VALUES (?, 'ABCXYZ002', ?, ?, 'qr', 'phone1')`).run(sess2, userId, Date.now());
  await s.post('/account/delete', {});
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM class_members WHERE role = 'student'`).get().n, 0);
  assert.deepEqual(sdb.prepare(`SELECT class_id, source FROM class_roster WHERE number = 'ABCXYZ002'`).all().map((r) => ({ ...r })), [{ class_id: class2, source: 'list' }],
    'their joined class-list row goes; the lecturer\'s pasted list stays');
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM attendance WHERE session_id = ?`).get(sess).n, 0, 'marks in a class they only joined are deleted');
  assert.deepEqual({ ...sdb.prepare(`SELECT user_id, device FROM attendance WHERE session_id = ?`).get(sess2) }, { user_id: null, device: '' },
    'on the lecturer\'s own list the mark stays, unlinked from the account, so their DP isn\'t lost');
  assert.equal((await lecturer.post('/account/delete', {})).status, 303, 'no foreign key gets in the way');
  assert.deepEqual(sdb.prepare('SELECT id FROM classes').all().map((c) => c.id), [class2], "only the other lecturer's class is left");
}));

test('the class page: this week against the goal, a ranking of only that course, anonymous names, and Today', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { code } = await makeClass(newBrowser); // goal 6 h
  const join = async (email, body) => { const b = newBrowser(); await b.signIn(email); await b.post('/c/' + code + '/join', body); return b; };
  const a = await join('aaa001@myuct.ac.za', { show: 'name', name: 'Thandi M' });
  await join('bbb002@myuct.ac.za', { show: 'anon', name: 'Secret Person' });
  await join('ccc003@myuct.ac.za', { show: 'name', name: 'Sipho K' });
  const id = (e) => sdb.prepare('SELECT id FROM users WHERE email = ?').get(e).id;
  const today = Study.saDay(Date.now());
  const add = sdb.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', ?, ?, 0, 0, 120, ?, 'done')`);
  add.run(id('aaa001@myuct.ac.za'), 'CSC1015F', today, 90 * 60);
  add.run(id('bbb002@myuct.ac.za'), 'CSC1015F', today, 120 * 60);
  add.run(id('ccc003@myuct.ac.za'), 'MAM1031F', today, 300 * 60); // another course: doesn't count here
  const page = await a.text('/c/' + code + '?period=day');
  assert.match(page, /board-rank">1<\/span>\s*<span class="board-name">Anonymous<\/span>/, 'anonymous classmates stay anonymous');
  assert.doesNotMatch(page, /Secret Person|BBB002|AAA001/, 'no hidden names or student numbers');
  assert.match(page, /board-rank">2<\/span>\s*<span class="board-name"><svg class="emblem emblem-sm tier-bronze"[\s\S]*?<\/svg><span class="board-who">Thandi M<\/span><span class="sr-only">, Bronze I<\/span> <span class="badge">You<\/span>/);
  assert.doesNotMatch(page, /Sipho K<\/span>\s*<span class="board-time" data-count="300"/, 'other courses never count');
  assert.match(page, /1 classmate hasn(&#39;|')t timed any CSC1015F study today/);
  assert.match(page, /<strong>1 h 30 min<\/strong> of CSC1015F this week, of a 6 h goal/);
  assert.match(page, /aria-label="90 of 360 minutes this week"/);
  const todayPage = await a.text('/today');
  assert.match(todayPage, /Your classes this week[\s\S]*?CSC1015F 2027[\s\S]*?1 h 30 min of 6 h/);
}));

test('the lecturer dashboard: student numbers, progress, a nudge filter, CSV, editing and removing', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser); // goal 6 h
  const join = async (email, body) => { const b = newBrowser(); await b.signIn(email); await b.post('/c/' + code + '/join', body); return b; };
  const keen = await join('keen001@myuct.ac.za', { show: 'name', name: 'Keen Kid' });
  await join('quiet002@myuct.ac.za', { show: 'anon', name: 'Quiet Kid' });
  await join('dash003@myuct.ac.za', { show: 'name', name: '-Dash Kid' });
  const id = (e) => sdb.prepare('SELECT id FROM users WHERE email = ?').get(e).id;
  const today = Study.saDay(Date.now());
  sdb.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', 'CSC1015F', ?, 0, 0, 120, ?, 'done')`)
    .run(id('keen001@myuct.ac.za'), today, 6 * 3600);

  const page = await lecturer.text(adminPath);
  assert.match(page, /<td class="code" data-label="Student number">KEEN001<\/td>\s*<td class="dash-name" data-label="Name">Keen Kid<\/td>\s*<td data-label="This week">6 h<\/td>/, 'the lecturer sees student numbers and progress, top of the default sort');
  assert.match(page, /QUIET002<\/td>\s*<td class="dash-name" data-label="Name">Quiet Kid <span class="meta">\(anonymous to classmates\)<\/span>/, 'and who chose to be anonymous to classmates');
  assert.match(page, /<dt>Students<\/dt><dd>3<\/dd>/);
  assert.match(page, /<dt>Need a nudge<\/dt><dd>2<\/dd>/, 'the two who have not studied the course');
  const nudge = await lecturer.text(adminPath + '?filter=nudge');
  assert.doesNotMatch(nudge, /KEEN001/);
  assert.match(nudge, /QUIET002/);
  assert.match(await lecturer.text(adminPath + '?sort=name'), /-Dash Kid[\s\S]*Keen Kid[\s\S]*Quiet Kid/);

  const csv = await lecturer.get(adminPath + '/students.csv');
  assert.match(csv.headers.get('content-disposition'), /attachment; filename="CSC1015F-2027-students\.csv"/);
  const text = await csv.text();
  assert.match(text, /^student_number,name,anonymous_to_classmates,role,minutes_this_week/);
  assert.match(text, /\r\nDASH003,'-Dash Kid,no,student,0,/, 'a name that looks like a formula gets a leading quote');
  assert.match(text, /\r\nKEEN001,Keen Kid,no,student,360,360,100,/);

  assert.equal((await keen.get(adminPath)).status, 404, 'students never get the dashboard');
  assert.equal((await keen.get(adminPath + '/students.csv')).status, 404);
  assert.equal((await keen.post(adminPath + '/edit', { name: 'Hacked', goal: '1' })).status, 404);

  await lecturer.post(adminPath + '/edit', { name: 'CSC1015F Group A', goal: '8' });
  assert.deepEqual(Object.values(sdb.prepare('SELECT name, goal_week_min FROM classes').get()), ['CSC1015F Group A', 480]);
  await lecturer.post(adminPath + '/remove', { user: String(id('dash003@myuct.ac.za')) });
  assert.doesNotMatch(await lecturer.text(adminPath), /DASH003/);
  assert.equal((await lecturer.post(adminPath + '/remove', { user: String(id('jane.smith@uct.ac.za')) })).status, 404, 'the lecturer cannot remove themselves');
}));

test('class dates: the lecturer adds a test date and it reaches the class, Today, the course page and calendars', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code } = await makeClass(newBrowser);
  const member = newBrowser();
  await member.signIn('memb001@myuct.ac.za');
  await member.post('/c/' + code + '/join', { show: 'name', name: 'Member One' });
  const soon = Study.addDay(Study.saDay(Date.now()), 5);

  assert.equal((await member.post('/c/' + code + '/dates', { type: 'test', date: soon, title: 'Fake test' })).status, 404, 'students cannot add dates');
  assert.match((await lecturer.post('/c/' + code + '/dates', { type: 'party', date: soon })).headers.get('location'), /#dates$/);
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM class_dates').get().n, 0, 'a bad type is refused');
  await lecturer.post('/c/' + code + '/dates', { type: 'test', date: soon, time: '14:00', title: 'Test 1' });

  assert.match(await member.text('/c/' + code), /<strong>Test 1<\/strong>[^<]*14:00 <span class="meta">from Dr J Smith<\/span>/);
  assert.match(await member.text('/today'), /Test 1[\s\S]{0,200}From the lecturer/, 'members see it on Today');
  const outsider = newBrowser();
  await outsider.get('/plan?add=CSC1015F');
  assert.match(await outsider.text('/courses/CSC1015F'), /<strong>Test 1<\/strong>[^<]*14:00 <span class="badge badge-official">From the lecturer<\/span>/, 'the course page shows it to anyone');
  assert.match(await outsider.text('/week.ics?c=CSC1015F'), /SUMMARY:CSC1015F Test 1/, 'and it goes into calendars');

  const id = sdb.prepare('SELECT id FROM class_dates').get().id;
  assert.equal((await member.post('/c/' + code + '/dates/' + id + '/delete', {})).status, 404);
  await lecturer.post('/c/' + code + '/dates/' + id + '/delete', {});
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM class_dates').get().n, 0);
}));

test('QR attendance: tutors, a rotating code, confirm to check in, no double marks, and closing', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const C = require('../src/classes');
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const tutor = newBrowser();
  await tutor.signIn('tutor001@myuct.ac.za');
  assert.match((await lecturer.post(adminPath + '/tutors', { email: 'nobody9@myuct.ac.za', name: 'Nobody' })).headers.get('location'), /#tutors$/);
  await lecturer.post(adminPath + '/tutors', { email: 'tutor001@myuct.ac.za', name: 'Sam Tutor' });
  assert.equal(sdb.prepare(`SELECT role FROM class_members WHERE name = 'Sam Tutor'`).get().role, 'tutor');
  assert.match(await tutor.text(adminPath), /Tut and prac attendance/, 'tutors see the dashboard');

  const join = async (email) => { const b = newBrowser(); await b.signIn(email); await b.post('/c/' + code + '/join', { show: 'name', name: email.slice(0, 6) }); return b; };
  const s1 = await join('stud001@myuct.ac.za');
  await join('stud002@myuct.ac.za');
  assert.equal((await s1.post(adminPath + '/attendance', { label: 'Tut 3' })).status, 404, 'students cannot start attendance');
  const started = await tutor.post(adminPath + '/attendance', { label: 'Tut 3' });
  const screen = started.headers.get('location');
  assert.match(screen, /^\/attend\/\d+$/);
  const sid = Number(screen.split('/').pop());
  assert.match(await tutor.text(screen), /<div class="attend-qr"[^>]*><svg /);
  assert.equal((await s1.get(screen)).status, 404, 'students never get the tutor screen');

  const secret = sdb.prepare(`SELECT value FROM meta WHERE key = 'attendance_secret'`).get().value;
  const key = (back = 0) => C.attendanceKey(secret, sid, C.slotAt(Date.now()) - back);
  assert.match(await s1.text(`/a/${sid}?k=${key(5)}`), /That code has expired/);
  assert.equal((await s1.post(`/a/${sid}`, { k: key(5) })).status, 400);
  const confirm = await s1.text(`/a/${sid}?k=${key()}`);
  assert.match(confirm, /Mark me present/, 'scanning only opens the confirm page');
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 0, 'nothing is marked by just opening the link');
  assert.match(await s1.text(`/a/${sid}`), /That code has expired/, 'no code, no check-in');
  assert.match(await (await s1.post(`/a/${sid}`, { k: key() })).text(), /You're marked present/);
  await s1.post(`/a/${sid}`, { k: key() });
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 1, 'once only');

  const outsider = newBrowser();
  await outsider.signIn('outs001@myuct.ac.za');
  assert.match(await outsider.text(`/a/${sid}?k=${key()}`), /not in this class on Kwaai yet/);

  await tutor.post(`/attend/${sid}/add`, { number: 'stud002' });
  await tutor.post(`/attend/${sid}/add`, { number: 'outs001' });
  const live = await (await tutor.get(`/attend/${sid}/live`)).json();
  assert.equal(live.count, 2, 'the tutor added one; the outsider is not in the class');
  assert.ok(live.qr.startsWith('<svg'));
  assert.equal(sdb.prepare(`SELECT how FROM attendance a JOIN users u ON u.id = a.user_id WHERE u.email = 'stud002@myuct.ac.za'`).get().how, 'tutor');

  await tutor.post(`/attend/${sid}/end`, {});
  assert.match(await s1.text(`/a/${sid}?k=${key()}`), /You're marked present|has closed/);
  const late = await join('late001@myuct.ac.za');
  assert.match(await late.text(`/a/${sid}?k=${key()}`), /This attendance session has closed/);
}));

test('attendance shows up for the student, on the dashboard and in the CSV', () => withAdminServer({}, async ({ browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const s = newBrowser();
  await s.signIn('attd001@myuct.ac.za');
  await s.post('/c/' + code + '/join', { show: 'name', name: 'Att Student' });
  const first = (await lecturer.post(adminPath + '/attendance', { label: 'Tut 1' })).headers.get('location');
  await lecturer.post(first + '/add', { number: 'ATTD001' });
  await lecturer.post(first + '/end', {});
  const second = (await lecturer.post(adminPath + '/attendance', { label: 'Tut 2' })).headers.get('location');
  await lecturer.post(second + '/end', {});

  const page = await s.text('/c/' + code);
  assert.match(page, /Your attendance: 1 of 2/);
  assert.match(page, /<span>Tut 2<\/span> <span class="meta">Not marked<\/span>[\s\S]*<span>Tut 1<\/span> <span class="ok-text">Present<\/span>/);
  assert.match(await lecturer.text(adminPath), /<td data-label="Attendance">1 of 2<\/td>/);
  const csv = await (await lecturer.get(adminPath + '/students.csv')).text();
  assert.match(csv, /needs_a_nudge,sessions_attended,sessions_held,on_kwaai,on_class_list,sessions_excused,tut_dp,prac_dp,flags\r\n/);
  assert.match(csv, /\r\nATTD001,Att Student,no,student,.*,1,2,yes,no,0,,,[^\r]*\r\n/);
}));

test('class reps: full name and badge, can add dates, never the dashboard or student numbers', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const rep = newBrowser();
  await rep.signIn('repp001@myuct.ac.za');
  await rep.post('/c/' + code + '/join', { show: 'anon', name: '' });
  const other = newBrowser();
  await other.signIn('othr002@myuct.ac.za');
  await other.post('/c/' + code + '/join', { show: 'name', name: 'Other Student' });
  const repId = sdb.prepare(`SELECT id FROM users WHERE email = 'repp001@myuct.ac.za'`).get().id;

  assert.equal((await rep.post(adminPath + '/rep', { user: String(repId), make: '1', name: 'Self Promoted' })).status, 404, 'only the lecturer appoints reps');
  await lecturer.post(adminPath + '/rep', { user: String(repId), make: '1', name: 'Thandi' });
  assert.equal(sdb.prepare('SELECT role FROM class_members WHERE user_id = ?').get(repId).role, 'student', 'a full name needs a surname');
  await lecturer.post(adminPath + '/rep', { user: String(repId), make: '1', name: 'Thandi Mokoena' });
  const m = sdb.prepare('SELECT role, name, anonymous FROM class_members WHERE user_id = ?').get(repId);
  assert.deepEqual([m.role, m.name, m.anonymous], ['rep', 'Thandi Mokoena', 0], 'a rep is never anonymous');

  const today = Study.saDay(Date.now());
  sdb.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', 'CSC1015F', ?, 0, 0, 60, 1800, 'done')`).run(repId, today);
  assert.match(await other.text('/c/' + code + '?period=day'), /Thandi Mokoena <span class="badge badge-rep">Class rep<\/span>/, 'classmates see the full name and badge');
  const repPage = await rep.text('/c/' + code);
  assert.match(repPage, /You're the class rep\./);
  assert.match(repPage, /Add a test, prac or deadline/, 'reps can add dates');
  assert.doesNotMatch(repPage, /OTHR002|REPP001/, 'and never see student numbers');
  assert.equal((await rep.get(adminPath)).status, 404, 'or the dashboard');
  await rep.post('/c/' + code + '/dates', { type: 'prac', date: Study.addDay(today, 3), title: 'Prac 2' });
  assert.match(await other.text('/c/' + code), /Prac 2[\s\S]{0,120}from Thandi Mokoena \(class rep\)/);

  await lecturer.post(adminPath + '/rep', { user: String(repId) });
  assert.equal(sdb.prepare('SELECT role FROM class_members WHERE user_id = ?').get(repId).role, 'student');
}));

test('a class rep who added a date can still delete their account, and the date stays', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const rep = newBrowser();
  await rep.signIn('dele001@myuct.ac.za');
  await rep.post('/c/' + code + '/join', { show: 'name', name: 'Dele Rep' });
  const repId = sdb.prepare(`SELECT id FROM users WHERE email = 'dele001@myuct.ac.za'`).get().id;
  await lecturer.post(adminPath + '/rep', { user: String(repId), make: '1', name: 'Dele Adeyemi' });
  await rep.post('/c/' + code + '/dates', { type: 'test', date: Study.addDay(Study.saDay(Date.now()), 5), title: 'Test 3' });
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM class_dates WHERE added_by = ?').get(repId).n, 1);

  const res = await rep.post('/account/delete', {});
  assert.equal(res.status, 303, 'deleting the account works');
  assert.equal(sdb.prepare('SELECT 1 FROM users WHERE id = ?').get(repId), undefined, 'the account is gone');
  assert.match(await lecturer.text('/c/' + code), /Test 3[\s\S]{0,120}from the class/, 'the date stays, without the name of who added it');
}));

test('class announcements: staff and reps post, members see them on Today until read, reports hide them', () => withAdminServer({ moderators: new Set(['mod001@myuct.ac.za']) }, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const join = async (email, name) => {
    const b = newBrowser();
    await b.signIn(email);
    await b.post('/c/' + code + '/join', { show: 'name', name });
    return b;
  };
  const s1 = await join('anna001@myuct.ac.za', 'Anna Student');
  const s2 = await join('bong002@myuct.ac.za', 'Bongi Student');
  const rep = await join('repp003@myuct.ac.za', 'Thandi');
  const repId = sdb.prepare(`SELECT id FROM users WHERE email = 'repp003@myuct.ac.za'`).get().id;
  await lecturer.post(adminPath + '/rep', { user: String(repId), make: '1', name: 'Thandi Mokoena' });

  assert.equal((await s1.post('/c/' + code + '/announcements', { body: 'Free marks for all' })).status, 404, 'students cannot post');
  assert.doesNotMatch(await s1.text('/c/' + code), /Post an announcement/);
  await lecturer.post('/c/' + code + '/announcements', { body: 'Slides on www.example.com' });
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM class_announcements').get().n, 0, 'links are refused');
  await lecturer.post('/c/' + code + '/announcements', { body: 'Prac 3 moved to Thursday' });
  await rep.post('/c/' + code + '/announcements', { body: 'Test venue: LT1' });

  const today = await s1.text('/today');
  assert.match(today, /From your classes/);
  assert.match(today, /Prac 3 moved to Thursday[\s\S]{0,300}Dr J Smith · Lecturer/);
  assert.match(today, /Test venue: LT1[\s\S]{0,300}Thandi Mokoena · Class rep/);
  assert.doesNotMatch(await rep.text('/today'), /Test venue: LT1/, 'your own announcement stays off your Today');

  const [repPost, lecturerPost] = sdb.prepare('SELECT id FROM class_announcements ORDER BY id DESC').all().map((r) => r.id);
  assert.equal((await s1.post(`/announcements/${lecturerPost}/read`, {})).status, 303);
  assert.doesNotMatch(await s1.text('/today'), /Prac 3 moved/, 'Got it takes it off Today');
  assert.match(await s1.text('/today'), /Test venue: LT1/);
  await s1.text('/c/' + code);
  assert.doesNotMatch(await s1.text('/today'), /From your classes/, 'opening the class page counts as reading');

  const outsider = newBrowser();
  await outsider.signIn('outs009@myuct.ac.za');
  assert.equal((await outsider.post(`/announcements/${repPost}/report`, {})).status, 404, 'only members report');
  assert.equal((await s1.post(`/c/${code}/announcements/${repPost}/delete`, {})).status, 404, 'a student cannot delete');
  await s1.post(`/announcements/${repPost}/report`, {});
  await s1.post(`/announcements/${repPost}/report`, {});
  assert.match(await s2.text('/c/' + code), /Test venue: LT1/, 'one member reporting twice counts once');
  await s2.post(`/announcements/${repPost}/report`, {});
  assert.doesNotMatch(await s2.text('/c/' + code), /Test venue: LT1/, 'two members hide it');
  const mod = newBrowser();
  await mod.signIn('mod001@myuct.ac.za');
  assert.match(await mod.text('/mod'), /Hidden class announcements[\s\S]*Test venue: LT1/);
  await mod.post(`/mod/announcements/${repPost}/allow`, {});
  assert.match(await s2.text('/c/' + code), /Test venue: LT1/, 'a moderator can put it back');

  await lecturer.post(`/c/${code}/announcements/${repPost}/delete`, {});
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM class_announcements WHERE id = ?').get(repPost).n, 0, 'the lecturer deletes any announcement');
  await rep.post('/c/' + code + '/announcements', { body: 'Bring a calculator' });
  await rep.text('/c/' + code);
  await rep.post('/account/delete', {});
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(repId).n, 0, 'the account is gone');
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM class_announcements WHERE posted_by = ?').get(repId).n, 0, 'with their announcements');
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM announcement_reads WHERE user_id = ?').get(repId).n, 0, 'and what they read');
}));

test('pulse checks: staff ask, each student answers once, only counts are kept, closing stops answers', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const join = async (email, name) => {
    const b = newBrowser();
    await b.signIn(email);
    await b.post('/c/' + code + '/join', { show: 'name', name });
    return b;
  };
  const s1 = await join('puls001@myuct.ac.za', 'Pulse One');
  const s2 = await join('puls002@myuct.ac.za', 'Pulse Two');
  const s3 = await join('puls003@myuct.ac.za', 'Pulse Three');
  const ask = { question: "How's the pace this week?", option1: 'Too slow', option2: 'About right', option3: 'Too fast', option4: '' };

  assert.equal((await s1.post(adminPath + '/pulse', ask)).status, 404, 'students cannot ask');
  assert.match(await lecturer.text(adminPath), /Pulse checks[\s\S]*value="How&#39;s the pace this week\?"/, 'the form starts with the pace question');
  await lecturer.post(adminPath + '/pulse', ask);
  const pid = sdb.prepare('SELECT id FROM class_pulses').get().id;
  assert.deepEqual(sdb.prepare('PRAGMA table_info(pulse_answered)').all().map((c) => c.name), ['pulse_id', 'user_id'], 'nothing records which answer anyone chose');

  const today = await s1.text('/today');
  assert.match(today, /Quick question from your classes[\s\S]*How(&#39;|')s the pace this week\?[\s\S]*About right/);
  assert.equal((await s1.post(`/c/${code}/pulse/${pid}`, { choice: '2', back: 'today' })).headers.get('location'), '/today');
  await s1.post(`/c/${code}/pulse/${pid}`, { choice: '0' });
  assert.doesNotMatch(await s1.text('/today'), /Quick question/, 'answered questions leave Today');
  assert.match(await s1.text('/c/' + code), /You(&#39;|')ve answered\. Nobody can see which answer you picked/);
  await s2.post(`/c/${code}/pulse/${pid}`, { choice: '1' });
  await s3.post(`/c/${code}/pulse/${pid}`, { choice: '7' });
  assert.equal((await lecturer.post(`/c/${code}/pulse/${pid}`, { choice: '0' })).status, 404, 'the lecturer does not answer');
  assert.equal(sdb.prepare('SELECT counts FROM class_pulses WHERE id = ?').get(pid).counts, '[0,1,1]', 'one answer each, a second try and a bad choice change nothing');

  const dash = await lecturer.text(adminPath);
  assert.match(dash, /2 answers · open until/);
  assert.match(dash, /About right<\/span>[\s\S]{0,200}1 \(50%\)/);
  assert.doesNotMatch(dash, /Pulse One[\s\S]{0,100}(Too fast|About right)/, 'no names next to answers');

  await lecturer.post(`${adminPath}/pulse/${pid}/close`, {});
  assert.match(await lecturer.text(adminPath), /2 answers · closed/);
  await s3.post(`/c/${code}/pulse/${pid}`, { choice: '0' });
  assert.equal(sdb.prepare('SELECT counts FROM class_pulses WHERE id = ?').get(pid).counts, '[0,1,1]', 'closed questions take no answers');
  assert.doesNotMatch(await s3.text('/c/' + code), /Quick question/);

  await lecturer.post(adminPath + '/pulse', { ...ask, question: 'Was the tut useful?', option1: 'Yes', option2: 'No', option3: '' });
  sdb.prepare('UPDATE class_pulses SET closes_at = ? WHERE question = ?').run(Date.now() - 1, 'Was the tut useful?');
  assert.doesNotMatch(await s3.text('/today'), /Was the tut useful/, 'and they close by themselves after a week');
}));

test('test tools for classes: the role switch, a class you run, a class you are in, and signing in as a test student', () => withAdminServer({ testTools: true }, async ({ db: sdb, admin, browser: newBrowser }) => {
  const adminRole = () => sdb.prepare(`SELECT role FROM users WHERE email = 'admin@kwaai.invalid'`).get().role;
  await admin.post('/admin/tools/role', { role: 'staff' });
  assert.equal(adminRole(), 'staff');
  assert.match(await admin.text('/admin/tools'), /viewing Kwaai as a <strong>lecturer/);
  await admin.post('/admin/tools/role', { role: 'student' });
  assert.equal(adminRole(), 'student');

  const dashPath = (await admin.post('/admin/tools/demo-lecturer', {})).headers.get('location');
  assert.match(dashPath, /^\/classes\/\d+$/);
  assert.equal(adminRole(), 'staff', 'running a class makes you a lecturer');
  const dash = await admin.text(dashPath);
  assert.match(dash, /TEST001/, 'test students have TEST numbers');
  assert.match(dash, /Need a nudge<\/dt><dd>[1-9]/, 'some are behind');
  assert.match(dash, /Thandi Mokoena <span class="badge badge-rep">Class rep/);
  assert.match(dash, /Tut 6/);
  assert.match(dash, /13 answers · open until/, 'the pulse check has answers');
  await admin.post('/admin/tools/demo-lecturer', {});
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM classes WHERE name = 'CSC1015F demo'`).get().n, 1, 'rebuilding replaces it');

  assert.match((await admin.post('/admin/tools/demo-student', {})).headers.get('location'), /^\/c\/[A-HJ-NP-Z2-9]{8}$/);
  const today = await admin.text('/today');
  assert.match(today, /Tutorial 4 moves to Thursday/);
  assert.match(today, /Was this week(&#39;|')s tutorial useful\?/);
  const link = /href="https?:\/\/[^/"]+(\/a\/(\d+)\?k=([^"]+))">Check in to today/.exec(await admin.text('/admin/tools'));
  assert.ok(link, 'the tools page links to the open tut');
  assert.match(await admin.text(link[1]), /Mark me present/);
  await admin.post(`/a/${link[2]}`, { k: link[3] });
  assert.match(await admin.text(link[1]), /You(&#39;|')re marked present/);

  assert.match((await admin.post('/admin/tools/become', { student: '99' })).headers.get('location'), /^\/admin\/tools/, 'only the 15 test students');
  await admin.post('/admin/tools/become', { student: '2' });
  const asStudent = await admin.text('/classes');
  assert.match(asStudent, /signed in as a test student \(test-student-3@kwaai\.invalid\)/);
  assert.match(asStudent, /CSC1015F demo/, 'they are in the demo class');
  assert.equal((await admin.get('/admin/tools')).status, 404, 'a test student never has the tools');

  const { code } = await makeClass(newBrowser);
  const again = newBrowser();
  await again.post('/admin/login', { username: 'kwaai', password: 'test-only-password-123' });
  await again.post('/admin/tools/clear-all', {});
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM classes WHERE name LIKE '% demo'`).get().n, 0, 'demo classes are gone');
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM classes WHERE code = ?').get(code).n, 1, 'real classes stay');
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@kwaai.invalid' AND is_admin = 0`).get().n, 0, 'test accounts are gone');
  assert.equal(adminRole(), 'student');
}));

test('class test tools are off without TEST_TOOLS', () => withAdminServer({}, async ({ admin }) => {
  for (const path of ['/admin/tools/role', '/admin/tools/demo-lecturer', '/admin/tools/demo-student', '/admin/tools/become']) {
    assert.equal((await admin.post(path, { role: 'staff', student: '0' })).status, 404, path);
  }
}));

test('class list: the lecturer pastes it once with consent, members match by number, others show as not on Kwaai', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const joined = newBrowser();
  await joined.signIn('lstabc001@myuct.ac.za');
  await joined.post('/c/' + code + '/join', { show: 'name', name: 'Joined Early' });
  const list = 'Student number\tName\tTut\tPrac\nLSTABC001\tAbe Listed\tTut 1\tPrac A\nLSTDEF002\tDee Notyet\tTut 2\n';

  await lecturer.post(adminPath + '/roster', { list, mode: 'replace' });
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM class_roster WHERE source = 'list'`).get().n, 0, 'the first paste needs the tick');
  assert.equal((await joined.post(adminPath + '/roster', { list, mode: 'replace', confirm: '1' })).status, 404, 'only the lecturer');
  await lecturer.post(adminPath + '/roster', { list, mode: 'replace', confirm: '1' });
  assert.deepEqual(sdb.prepare('SELECT number, tut_group, source FROM class_roster ORDER BY number').all().map((r) => ({ ...r })), [
    { number: 'LSTABC001', tut_group: 'Tut 1', source: 'list' },
    { number: 'LSTDEF002', tut_group: 'Tut 2', source: 'list' },
  ]);

  const dash = await lecturer.text(adminPath);
  assert.match(dash, /<dt>Students<\/dt><dd>2<small> 1 on Kwaai<\/small>/);
  assert.match(dash, /Joined Early(?:(?!<\/tr>)[\s\S])*Make class rep/, 'a member on the list shows by their class name, with the member actions');
  assert.match(dash, /Dee Notyet <span class="badge badge-off">Not on Kwaai yet<\/span>(?:(?!<\/tr>)[\s\S])*Take off the list/);
  const csv = await (await lecturer.get(adminPath + '/students.csv')).text();
  assert.match(csv, /\r\nLSTDEF002,Dee Notyet,,student,,,,,,,0,0,no,yes,0,,,\r\n/);

  const later = newBrowser();
  await later.signIn('lstdef002@myuct.ac.za');
  await later.post('/c/' + code + '/join', { show: 'anon', name: '' });
  assert.doesNotMatch(await lecturer.text(adminPath), /Not on Kwaai yet/, 'joining later matches them to the list');
  await later.post('/c/' + code + '/leave', {});
  assert.match(await lecturer.text(adminPath), /Dee Notyet <span class="badge badge-off">/, 'leaving keeps a listed student on the list');

  const stranger = newBrowser();
  await stranger.signIn('strxyz009@myuct.ac.za');
  await stranger.post('/c/' + code + '/join', { show: 'name', name: 'Not Listed' });
  await lecturer.post(adminPath + '/roster', { list: 'LSTABC001\tAbe Listed', mode: 'replace' });
  assert.deepEqual(sdb.prepare('SELECT number, source FROM class_roster ORDER BY number').all().map((r) => [r.number, r.source]),
    [['LSTABC001', 'list'], ['STRXYZ009', 'joined']], 'replacing drops LSTDEF002, and members always stay on the register');
  await stranger.post('/c/' + code + '/leave', {});
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM class_roster WHERE number = 'STRXYZ009'`).get().n, 0, 'a member who was never listed leaves the register');

  await lecturer.post(adminPath + '/roster/clear', {});
  assert.deepEqual(sdb.prepare('SELECT number, source FROM class_roster').all().map((r) => [r.number, r.source]), [['LSTABC001', 'joined']], 'clearing keeps members');
}));

test('a first-year sized class list saves, and other forms keep their small limit', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, adminPath } = await makeClass(newBrowser);
  // 1,000 students with a name, a tut and a prac each: about 45 KB once the form encodes it
  const list = Array.from({ length: 1000 }, (_, i) => `BIGLST${String(i).padStart(3, '0')}\tStudent Number${i}\tTut ${i % 20}\tPrac ${i % 8}`).join('\n');
  const res = await lecturer.post(adminPath + '/roster', { list, mode: 'replace', confirm: '1' });
  assert.equal(res.status, 303, 'the list is accepted');
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM class_roster WHERE source = 'list'`).get().n, 1000);

  const tooLong = await lecturer.post('/takedown', { name: 'x', email: 'x@y.za', details: 'x'.repeat(30_000) });
  assert.equal(tooLong.status, 413, 'everything else keeps the 20 KB limit');
  assert.match(await tooLong.text(), /too long/);
}));

test('tut and prac groups: made from the class list, edited by the lecturer, picked by students, on their week, and a register per group', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  const classId = Number(adminPath.split('/').pop());
  await lecturer.post(adminPath + '/roster', { list: 'GRPAAA001\tAnn Listed\tTut 1\tPrac A\nGRPBBB002\tBen Listed\tTut 2', mode: 'replace', confirm: '1' });
  assert.deepEqual(sdb.prepare('SELECT kind, name FROM class_groups ORDER BY kind DESC, name').all().map((g) => `${g.kind} ${g.name}`), ['tut Tut 1', 'tut Tut 2', 'prac Prac A'], 'groups named on the list are made');

  const tut1 = sdb.prepare(`SELECT id FROM class_groups WHERE name = 'Tut 1'`).get().id;
  await lecturer.post(adminPath + '/groups', { group: String(tut1), name: 'Tut 1A', day: 'Wednesday', starts: '14:00', ends: '15:45', venue: 'Menzies 10', tutor: '' });
  assert.equal(sdb.prepare(`SELECT tut_group FROM class_roster WHERE number = 'GRPAAA001'`).get().tut_group, 'Tut 1A', 'renaming moves its students');
  await lecturer.post(adminPath + '/groups', { kind: 'tut', name: 'Tut 2', day: 'Friday', starts: '10:00', ends: '11:00' });
  assert.equal(sdb.prepare(`SELECT COUNT(*) AS n FROM class_groups WHERE name = 'Tut 2'`).get().n, 1, 'no second group with the same name');
  await lecturer.post(adminPath + '/groups', { kind: 'tut', name: 'Tut 3', day: 'Friday', starts: '10:00', ends: '11:45', venue: 'LT2' });
  const dash = await lecturer.text(adminPath);
  assert.match(dash, /<strong>Tut 1A<\/strong> <span class="meta">Tut · 1 student<\/span><br>\s*<span class="meta">Wednesday 14:00–15:45 · Menzies 10<\/span>/);

  // a listed student is put in a group by the list; another student picks their own
  const listed = newBrowser();
  await listed.signIn('grpaaa001@myuct.ac.za');
  await listed.post('/c/' + code + '/join', { show: 'name', name: 'Ann' });
  const page = await listed.text('/c/' + code);
  assert.match(page, /<strong>Tut:<\/strong> Tut 1A · Wednesday 14:00–15:45 · Menzies 10/);
  assert.match(page, /From your lecturer(&#39;|')s class list/);
  const tut3 = sdb.prepare(`SELECT id FROM class_groups WHERE name = 'Tut 3'`).get().id;
  await listed.post('/c/' + code + '/group', { kind: 'tut', group: String(tut3) });
  assert.equal(sdb.prepare(`SELECT tut_group FROM class_roster WHERE number = 'GRPAAA001'`).get().tut_group, 'Tut 1A', 'the list wins');
  const picker = newBrowser();
  await picker.signIn('grpccc003@myuct.ac.za');
  await picker.post('/c/' + code + '/join', { show: 'name', name: 'Cee' });
  await picker.post('/c/' + code + '/group', { kind: 'tut', group: String(tut3) });
  assert.equal(sdb.prepare(`SELECT tut_group FROM class_roster WHERE number = 'GRPCCC003'`).get().tut_group, 'Tut 3');

  // the group is on their week and Today (joining put CSC1015F in their plan)
  assert.match(await listed.text('/week?c=CSC1015F'), /title="CSC1015F [^"]*, 14:00 to 15:45">[\s\S]{0,300}· Menzies 10/, 'the group with its venue on the Wednesday grid');

  // a register for a group is named after it and counts as a tut
  const started = await lecturer.post(adminPath + '/attendance', { group: String(tut1), label: '' });
  const session = sdb.prepare('SELECT * FROM attendance_sessions WHERE id = ?').get(Number(started.headers.get('location').split('/').pop()));
  assert.match(session.label, /^Tut 1A, (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2}$/);
  assert.equal(session.kind, 'tut');
  assert.equal(session.group_id, tut1);

  // deleting a group leaves its students without one
  await lecturer.post(`${adminPath}/groups/${tut3}/delete`, {});
  assert.equal(sdb.prepare(`SELECT tut_group FROM class_roster WHERE number = 'GRPCCC003'`).get().tut_group, '');
  assert.equal((await picker.post(adminPath + '/groups', { kind: 'tut', name: 'Mine' })).status, 404, 'students cannot add groups');
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM class_groups WHERE class_id = ?').get(classId).n, 3);
}));

test('the tutor\'s register: a group\'s list in surname order, taps cycle the mark, mark everyone, and the shared-phone flag', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const C = require('../src/classes');
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  await lecturer.post(adminPath + '/roster', { list: 'REGZZZ001\tAnn Zulu\tTut 1\nREGAAA002\tBen Adams\tTut 1\nREGMMM003\tCat Moyo\tTut 2', mode: 'replace', confirm: '1' });
  const tut1 = sdb.prepare(`SELECT id FROM class_groups WHERE name = 'Tut 1'`).get().id;
  const sessionPath = (await lecturer.post(adminPath + '/attendance', { group: String(tut1) })).headers.get('location');
  const sid = Number(sessionPath.split('/').pop());

  const register = await lecturer.text(sessionPath);
  assert.match(register, /Ben Adams[\s\S]*Ann Zulu/, 'surname order');
  assert.doesNotMatch(register, /Cat Moyo/, 'only the group');
  assert.match(register, /<strong data-attend-count>0<\/strong> of 2 here/);

  const tap = (number, status) => lecturer.post(sessionPath + '/mark', { number, status }, { headers: { accept: 'application/json' } });
  assert.deepEqual(await (await tap('REGZZZ001', 'present')).json(), { number: 'REGZZZ001', status: 'present', count: 1 });
  await tap('REGZZZ001', 'late');
  assert.equal(sdb.prepare('SELECT status FROM attendance WHERE session_id = ? AND number = ?').get(sid, 'REGZZZ001').status, 'late');
  await tap('REGZZZ001', 'excused');
  assert.equal((await (await tap('REGZZZ001', 'absent')).json()).count, 0);
  assert.equal(sdb.prepare('SELECT COUNT(*) AS n FROM attendance WHERE session_id = ?').get(sid).n, 0, 'absent removes the mark');
  assert.equal((await tap('NOTONLIST9', 'present')).status, 400, 'only names on the class list');
  assert.equal((await lecturer.post(sessionPath + '/mark', { number: 'REGAAA002', status: 'present' })).headers.get('location'), `${sessionPath}#r-REGAAA002`, 'works without the script too');

  await lecturer.post(sessionPath + '/all', {});
  assert.deepEqual(sdb.prepare('SELECT number, status FROM attendance WHERE session_id = ? ORDER BY number').all(sid).map((r) => `${r.number} ${r.status}`), ['REGAAA002 present', 'REGZZZ001 present']);
  const outsider = newBrowser();
  await outsider.signIn('regmmm003@myuct.ac.za');
  assert.equal((await outsider.post(sessionPath + '/mark', { number: 'REGMMM003', status: 'present' })).status, 404, 'students cannot use the register');

  // two students checking in from the same phone are flagged
  const wholeClass = (await lecturer.post(adminPath + '/attendance', { kind: 'tut' })).headers.get('location');
  const wid = Number(wholeClass.split('/').pop());
  const secret = sdb.prepare(`SELECT value FROM meta WHERE key = 'attendance_secret'`).get().value;
  const key = () => C.attendanceKey(secret, wid, C.slotAt(Date.now()));
  const a = newBrowser();
  await a.signIn('regzzz001@myuct.ac.za');
  await a.post('/c/' + code + '/join', { show: 'name', name: 'Ann' });
  await a.get(`/a/${wid}?k=${key()}`);
  assert.match(a.jar.kdev || '', /^[a-f0-9]{32}$/, 'the phone gets a device id');
  await a.post(`/a/${wid}`, { k: key() });
  const b = newBrowser();
  await b.signIn('regaaa002@myuct.ac.za');
  await b.post('/c/' + code + '/join', { show: 'name', name: 'Ben' });
  b.jar.kdev = a.jar.kdev; // Ben's check-in from Ann's phone
  await b.post(`/a/${wid}`, { k: key() });
  const marks = sdb.prepare('SELECT number, how, device FROM attendance WHERE session_id = ? ORDER BY number').all(wid);
  assert.deepEqual(marks.map((m) => `${m.number} ${m.how}`), ['REGAAA002 qr', 'REGZZZ001 qr']);
  const flagged = await lecturer.text(wholeClass);
  assert.match(flagged, /Checked in from the same phone as REGZZZ001/);
  assert.match(flagged, /Checked in from the same phone as REGAAA002/);
  const live = await (await lecturer.get(wholeClass + '/live')).json();
  assert.equal(live.marks.REGZZZ001, 'present');
  assert.equal(live.marks.REGMMM003, 'absent');

  // the student's own attendance: the group session counts for Ann (present via "everyone"), Cat isn't in Tut 1
  assert.match(await a.text('/c/' + code), /Your attendance: 2 of 2/);
}));

test('DP from the register: the rule, ok to warn to lost on the class page and Today, at-risk flags and group attendance', () => withAdminServer({}, async ({ db: sdb, browser: newBrowser }) => {
  const { lecturer, code, adminPath } = await makeClass(newBrowser);
  await lecturer.post(adminPath + '/roster', { list: 'DPSAAA001\tAmy Dee\tTut 1\nDPSBBB002\tBo Dee\tTut 1', mode: 'replace', confirm: '1' });
  assert.match((await lecturer.post(adminPath + '/dp', { tut_planned: '4', tut_pct: '120' })).headers.get('location'), /#dp$/);
  assert.equal(sdb.prepare('SELECT dp_tut_planned FROM classes').get().dp_tut_planned, 0, 'a bad % is refused');
  await lecturer.post(adminPath + '/dp', { tut_planned: '4', tut_pct: '75', prac_planned: '', prac_pct: '', late: '1' });
  assert.deepEqual({ ...sdb.prepare('SELECT dp_tut_planned, dp_tut_pct, dp_prac_planned, dp_late_counts FROM classes').get() }, { dp_tut_planned: 4, dp_tut_pct: 75, dp_prac_planned: 0, dp_late_counts: 1 });

  const amy = newBrowser();
  await amy.signIn('dpsaaa001@myuct.ac.za');
  await amy.post('/c/' + code + '/join', { show: 'name', name: 'Amy' });
  const tut1 = sdb.prepare(`SELECT id FROM class_groups WHERE name = 'Tut 1'`).get().id;
  const hold = async (marks) => {
    const path = (await lecturer.post(adminPath + '/attendance', { group: String(tut1) })).headers.get('location');
    for (const [number, status] of Object.entries(marks)) await lecturer.post(path + '/mark', { number, status });
    await lecturer.post(path + '/end', {});
  };

  await hold({ DPSAAA001: 'late', DPSBBB002: 'present' });
  assert.match(await amy.text('/c/' + code), /<strong>Tuts:<\/strong> 1 attended of 4 counted so far \(75% needed for DP\)\. You can miss 1 more and keep DP\./, 'late counts here');
  assert.doesNotMatch(await amy.text('/today'), /Attendance and DP/, 'nothing to warn about yet');

  await hold({ DPSBBB002: 'present' });
  assert.match(await amy.text('/c/' + code), /You can(&#39;|')t miss another and keep DP/);
  assert.match(await amy.text('/today'), /Attendance and DP[\s\S]*Tuts: can(&#39;|')t miss another/, 'Today warns before it is lost');

  await hold({ DPSBBB002: 'excused' });
  assert.match(await amy.text('/c/' + code), /You can(&#39;|')t reach DP on attendance any more/);
  assert.match(await amy.text('/today'), /Tuts: DP out of reach/);

  const risk = await lecturer.text(adminPath + '?filter=risk');
  assert.match(risk, /<dt>At risk<\/dt><dd>1<\/dd>/);
  assert.match(risk, /Amy(?:(?!<\/tr>)[\s\S])*Tuts: DP out of reach(?:(?!<\/tr>)[\s\S])*Missed the last two sessions/, 'flagged, with why (same-day labels say it plainly)');
  assert.doesNotMatch(risk, /Bo Dee/, 'Bo is fine: excused comes off what is needed');
  assert.match(risk, /Tut 1<\/strong>[\s\S]{0,400}50% attendance over 3 sessions/, 'group attendance: 3 of 6 places (excused is not attended)');
  const csv = await (await lecturer.get(adminPath + '/students.csv')).text();
  assert.match(csv, /\r\nDPSAAA001,Amy,[^\r]*,lost,,Missed [^\r]*\r\n/);
}));

test('attendance % for exports, and a letter per session for the register spreadsheet', () => {
  const C = require('../src/classes');
  const history = [
    { kind: 'tut', status: 'present', open: false }, { kind: 'tut', status: 'late', open: false },
    { kind: 'tut', status: 'excused', open: false }, { kind: 'tut', status: 'absent', open: false },
    { kind: 'prac', status: 'present', open: false }, { kind: 'tut', status: 'absent', open: true },
  ];
  assert.deepEqual(C.attendancePercent(history, 'tut', true), { attended: 2, held: 3, pct: 67 }, 'excused and the open session are left out');
  assert.deepEqual(C.attendancePercent(history, 'tut', false), { attended: 1, held: 3, pct: 33 });
  assert.deepEqual(C.attendancePercent(history), { attended: 3, held: 4, pct: 75 });
  assert.equal(C.attendancePercent([], 'tut').pct, null);
  assert.deepEqual(history.map(C.registerLetter), ['P', 'L', 'E', 'A', 'P', '']);
  assert.equal(C.registerLetter(undefined), '', 'a session that was not for them');
});

test('exports: the register for Excel and tut attendance as an Amathuba grade import', () => withAdminServer({}, async ({ browser: newBrowser }) => {
  const { lecturer, adminPath } = await makeClass(newBrowser);
  await lecturer.post(adminPath + '/roster', { list: 'EXPAAA001\tAmy Ex\tTut 1\nEXPBBB002\tBo Ex\tTut 2', mode: 'replace', confirm: '1' });
  const dash = await lecturer.text(adminPath);
  const tut1 = /<option value="(\d+)">Tut 1<\/option>/.exec(dash)[1];
  const s1 = (await lecturer.post(adminPath + '/attendance', { group: tut1, label: 'Tut 1 week 1' })).headers.get('location');
  await lecturer.post(s1 + '/mark', { number: 'EXPAAA001', status: 'late' });
  await lecturer.post(s1 + '/end', {});
  const whole = (await lecturer.post(adminPath + '/attendance', { kind: 'tut', label: 'All tuts week 2' })).headers.get('location');
  await lecturer.post(whole + '/mark', { number: 'EXPBBB002', status: 'present' });
  await lecturer.post(whole + '/end', {});
  await lecturer.post(adminPath + '/dp', { tut_planned: '10', tut_pct: '80' }); // late does not count here

  const reg = await (await lecturer.get(adminPath + '/register.csv')).text();
  const lines = reg.trim().split('\r\n');
  assert.match(lines[0], /^student_number,name,tut_group,prac_group,Tut 1 week 1 \(\d{4}-\d{2}-\d{2}\),All tuts week 2 \(\d{4}-\d{2}-\d{2}\),attended,held,attendance_percent,excused,tut_dp,prac_dp$/);
  assert.equal(lines[1], 'EXPAAA001,Amy Ex,Tut 1,,L,A,0,2,0,0,warn,', 'late does not count, so 2 of the 2 allowed misses are used');
  assert.equal(lines[2], 'EXPBBB002,Bo Ex,Tut 2,,,P,1,1,100,0,ok,', 'Bo was not in Tut 1: that cell is empty');

  const am = await (await lecturer.get(adminPath + '/amathuba.csv')).text();
  assert.equal(am, 'OrgDefinedId,Username,Tut attendance Points Grade <Numeric MaxPoints:100>,End-of-Line Indicator\r\n#EXPAAA001,#expaaa001,0,#\r\n#EXPBBB002,#expbbb002,100,#\r\n');

  const student = newBrowser();
  await student.signIn('expaaa001@myuct.ac.za');
  assert.equal((await student.get(adminPath + '/register.csv')).status, 404, 'students cannot download');
  assert.match(dash, /Register for Excel/);
  assert.match(dash, /tut attendance as an Amathuba grade import/);
}));

test('ranks: lifetime hours from every timed day (each capped at 14 h), a season rank, on Study, Today and home', () => withAdminServer({}, async ({ db, browser }) => {
  const s = browser();
  await s.signIn('rank001@myuct.ac.za');
  let page = await s.text('/study');
  assert.match(page, /<h2 id="rank-card">Unranked<\/h2>/, 'a new student is unranked');
  assert.match(page, /1 h to Bronze I/);
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'rank001@myuct.ac.za'`).get().id;
  const today = Study.saDay(Date.now());
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 120, ?, 'done')`);
  const old = Study.addDay(today, -500); // older than the heatmap's year, still counts for the lifetime rank
  for (let i = 0; i < 10; i++) add.run(uid, old, 120 * 60); // 20 h on one day: capped at 14 h
  add.run(uid, today, 60 * 60);
  page = await s.text('/study');
  assert.match(page, /<h2 id="rank-card">Bronze III<\/h2>/, '14 h + 1 h = 15 h is Bronze III (10 h)');
  assert.match(page, /15 h of timed study, all time/);
  assert.match(page, /5 h to Silver I/);
  assert.match(page, /This season: Semester [12] \d{4}<\/p>\s*<p class="rank-season-row">[\s\S]*?Bronze I<\/span><\/span> <span class="meta">1 h<\/span>[\s\S]*?2 h to Bronze II\. The season starts again on/, 'only this semester counts for the season');
  assert.match(page, /role="progressbar" aria-label="Progress to Silver I" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"/);
  assert.match(await s.text('/today'), /class="rank-chip tier-bronze"[\s\S]*?Bronze III/);
  assert.match(await s.text('/'), /study streak <span class="rank-chip tier-bronze">/);
  assert.doesNotMatch(await browser().text('/study'), /id="rank-card"/, 'signed out: no rank');
}));

test('test tools: set my rank (exactly, or 10 minutes short), and fake students spread from Bronze I to Kwaai', () => withAdminServer({ testTools: true }, async ({ db: sdb, admin }) => {
  assert.match(await admin.text('/admin/tools'), /Set my rank[\s\S]*?<option value="6" selected>Gold I \(75 h\)<\/option>/);
  assert.match((await admin.post('/admin/tools/rank', { step: '6', under: '0' })).headers.get('location'), /^\/study/);
  assert.match(await admin.text('/study'), /<h2 id="rank-card">Gold I<\/h2>[\s\S]*?75 h of timed study, all time/);
  assert.match(await admin.text('/study'), /rank-season-row">[\s\S]*?Unranked<\/span><\/span> <span class="meta">0 min/, 'banked hours stay out of the season');
  await admin.post('/admin/tools/rank', { step: '6', under: '1' });
  let page = await admin.text('/study');
  assert.match(page, /<h2 id="rank-card">Silver III<\/h2>/);
  assert.match(page, /10 min to Gold I/);
  await admin.post('/admin/tools/rank', { step: '0', under: '0' });
  assert.match(await admin.text('/study'), /<h2 id="rank-card">Bronze I<\/h2>/, 'going down replaces the old banked hours');
  assert.match((await admin.post('/admin/tools/rank', { step: '99' })).headers.get('location'), /^\/admin\/tools/);

  await admin.post('/admin/tools/students', {});
  const life = sdb.prepare(`SELECT SUM(MIN(m, 840)) AS n FROM (SELECT user_id, day, SUM(credited_sec / 60) AS m FROM study_sessions WHERE status = 'done'
    AND user_id IN (SELECT id FROM users WHERE email LIKE 'test-student-%') GROUP BY user_id, day) GROUP BY user_id ORDER BY n`).all().map((r) => r.n);
  assert.equal(life.length, 15);
  const tiers = new Set(life.map((m) => require('../src/ranks').rankOf(m).tier));
  assert.ok(tiers.size >= 5, `spread over the tiers, got ${[...tiers]}`);
  assert.ok(tiers.has('kwaai'), 'one of them is Kwaai');
}));

test('the rank tool is not there without TEST_TOOLS', () => withAdminServer({}, async ({ admin }) => {
  assert.equal((await admin.post('/admin/tools/rank', { step: '6' })).status, 404);
}));

test('the rank page: all time, this season, last season, and the ladder with what each tier unlocks', (t) => withAdminServer({}, async ({ db, browser }) => {
  inMarch(t);
  const s = browser();
  assert.match((await s.get('/study/rank')).headers.get('location'), /^\/login/, 'signed out: sign in first');
  await s.signIn('rankpage001@myuct.ac.za');
  let page = await s.text('/study/rank');
  assert.match(page, /<h2 id="rank-now">Unranked<\/h2>/);
  assert.match(page, /Your first season on Kwaai\./);
  assert.equal((page.match(/class="ladder-row tier-/g) || []).length, 6, 'six tiers on the ladder');
  assert.doesNotMatch(page, /is-reached/, 'nothing reached yet');
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'rankpage001@myuct.ac.za'`).get().id;
  const today = Study.saDay(Date.now());
  const Ranks = require('../src/ranks');
  const lastSeason = Ranks.previousSeason(Ranks.seasonOf(today, require('../data/terms.json').years), require('../data/terms.json').years);
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 120, ?, 'done')`);
  for (let i = 0; i < 6; i++) add.run(uid, Study.addDay(lastSeason.to, -i), 10 * 3600); // 60 h last season
  add.run(uid, today, 2 * 3600);
  page = await s.text('/study/rank');
  assert.match(page, /<h2 id="rank-now">Silver III<\/h2>/, '62 h all time');
  assert.match(page, /<h2 id="rank-season">Bronze I<\/h2>/, '2 h this season');
  assert.match(page, new RegExp(`Last season, ${lastSeason.name}, you finished <span class="rank-chip tier-gold">[^]*?Gold III</span></span> with 60 h[.]`), 'the season ladder: Gold III from 55 h');
  assert.match(page, /class="ladder-row tier-silver is-reached is-current">[\s\S]*?Silver <span class="badge">You<\/span>[\s\S]*?Unlocked: Your name in silver/);
  assert.match(page, /class="ladder-row tier-gold">[\s\S]*?All time: 75 h, 100 h, 150 h<\/span><span>A season: 30 h, 40 h, 55 h[\s\S]*?Unlocks: A gold gradient/);
  assert.match(await s.text('/study'), /href="\/study\/rank">See every rank/);
  assert.match(await s.text('/study/wrapped'), /class="wrapped-season">[\s\S]*?Season rank<\/small><span class="rank-chip tier-bronze">/, 'Wrapped shows the season rank');
}));

test('test tools: the rank gallery shows every step', () => withAdminServer({ testTools: true }, async ({ admin }) => {
  const page = await admin.text('/admin/tools/ranks');
  assert.equal((page.match(/<li class="card tier-/g) || []).length, 17, 'unranked and 16 steps');
  assert.match(page, /Kwaai<\/span><\/span><span class="meta">1000 h/);
}));

test('rank-ups: shown once on the next page, the first look at ranks, a new step, and the test tools', () => withAdminServer({ testTools: true }, async ({ db, admin, browser }) => {
  const s = browser();
  await s.signIn('rankup001@myuct.ac.za');
  assert.doesNotMatch(await s.text('/study'), /data-rankup/, 'no rank, nothing to celebrate');
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'rankup001@myuct.ac.za'`).get().id;
  const today = Study.saDay(Date.now());
  const add = (min) => db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 120, ?, 'done')`).run(uid, today, min * 60);
  add(70);
  let page = await s.text('/today');
  assert.match(page, /class="card panel rankup tier-bronze" data-rankup role="status"[\s\S]*?<h2 id="rankup-title">New rank: Bronze I<\/h2>/, 'from unranked to Bronze I: the all-time step wins over the season');
  assert.doesNotMatch(await s.text('/today'), /data-rankup/, 'shown once');
  add(4 * 60);
  page = await s.text('/study');
  assert.match(page, /<h2 id="rankup-title">New rank: Bronze II<\/h2>/);
  assert.match(page, /data-share-title="My rank on Kwaai" data-share-text="I&#39;m Bronze II on Kwaai: 5 h 10 min of timed study\."|data-share-text="I'm Bronze II on Kwaai/);
  assert.match(page, /href="\/study\/rank">See your rank/);
  assert.doesNotMatch(await s.text('/'), /data-rankup/);

  // students who already had hours when ranks arrived see an introduction instead
  db.prepare(`UPDATE users SET rank_seen = NULL, season_seen = NULL WHERE id = ?`).run(uid);
  assert.match(await s.text('/'), /<h2 id="rankup-title">Ranks are here\. You&#39;re Bronze II\.<\/h2>|Ranks are here\. You're Bronze II\./);

  // the test tools: 10 minutes short, then the session that crosses the line; and replaying the card
  await admin.post('/admin/tools/rank', { step: '6', under: '1' });
  assert.doesNotMatch(await admin.text('/study'), /New rank/, 'being 10 minutes short is not a rank-up');
  const aid = db.prepare(`SELECT id FROM users WHERE is_admin = 1`).get()?.id ?? db.prepare(`SELECT user_id AS id FROM sessions ORDER BY rowid DESC LIMIT 1`).get().id;
  db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 10, 600, 'done')`).run(aid, Study.addDay(today, -400));
  assert.match(await admin.text('/study'), /New rank: Gold I<\/h2>[\s\S]*?Unlocked: A gold gradient on your name\./);
  assert.match((await admin.post('/admin/tools/rank-up', { kind: 'step' })).headers.get('location'), /^\/study$/);
  assert.match(await admin.text('/study'), /New rank: Gold I/);
  await admin.post('/admin/tools/rank-up', { kind: 'intro' });
  assert.match(await admin.text('/study'), /Ranks are here/);
}));

test('name styles: locked until the rank unlocks them, shown on boards and in groups, never for anonymous or unlisted students', () => withAdminServer({}, async ({ db, browser }) => {
  const gold = browser();
  const quiet = browser();
  const shy = browser();
  await gold.signIn('fxgold001@myuct.ac.za');
  await quiet.signIn('fxquiet001@myuct.ac.za');
  await shy.signIn('fxshy001@myuct.ac.za');
  const id = (e) => db.prepare('SELECT id FROM users WHERE email = ?').get(e).id;
  const today = Study.saDay(Date.now());
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 120, ?, 'done')`);
  add.run(id('fxgold001@myuct.ac.za'), today, 60 * 60);
  for (let i = 1; i <= 7; i++) add.run(id('fxgold001@myuct.ac.za'), Study.addDay(today, -400 - i), 12 * 3600); // 85 h all time: Gold I
  add.run(id('fxquiet001@myuct.ac.za'), today, 30 * 60);
  add.run(id('fxshy001@myuct.ac.za'), today, 2 * 3600);

  let form = await gold.text('/account/profile');
  assert.match(form, /<legend>Name style<\/legend>[\s\S]*?you&#39;re <span class="rank-chip tier-gold">|you're <span class="rank-chip tier-gold">/);
  assert.match(form, /<input type="radio" name="name_fx" value="gold"  >/, 'Gold is open');
  assert.match(form, /<input type="radio" name="name_fx" value="platinum" disabled >[\s\S]*?Unlocks at Platinum/, 'Platinum is locked');
  assert.equal((await gold.post('/account/profile', { join: '1', show: 'name', display_name: 'Goldie', name_fx: 'platinum' })).status, 400, 'a locked style is refused');
  assert.equal((await gold.post('/account/profile', { join: '1', show: 'name', display_name: 'Goldie', name_fx: 'gold' })).status, 303);
  assert.match(await gold.text('/account/profile'), /value="gold"  checked>/);
  await shy.post('/account/profile', { join: '1', show: 'anon', display_name: 'Shy One', name_fx: '' });
  db.prepare(`UPDATE profiles SET name_fx = 'silver' WHERE user_id = ?`).run(id('fxshy001@myuct.ac.za')); // even if one were stored

  const board = await quiet.text('/study/leaderboards?period=day');
  assert.match(board, /<svg class="emblem emblem-sm tier-gold"[\s\S]*?<\/svg><span class="board-who name-fx fx-gold">Goldie<\/span><span class="sr-only">, Gold I<\/span>/, 'others see the badge and the gold style');
  assert.match(board, /<svg class="emblem emblem-sm tier-bronze"[\s\S]*?<\/svg><span class="board-who">[^<]*student<\/span>/, 'anonymous: badge, no style');
  assert.doesNotMatch(board, /fx-silver/);

  // a style above the rank (the hours were removed) isn't shown
  db.prepare(`UPDATE profiles SET name_fx = 'kwaai' WHERE user_id = ?`).run(id('fxgold001@myuct.ac.za'));
  assert.doesNotMatch(await quiet.text('/study/leaderboards?period=day'), /fx-kwaai/);
  db.prepare(`UPDATE profiles SET name_fx = 'gold' WHERE user_id = ?`).run(id('fxgold001@myuct.ac.za'));

  // a study group: the member on the boards gets the badge and style; a member who never joined the boards shows plain
  const made = await gold.post('/groups', { name: 'Fx group', me: 'Goldie' });
  const code = /^\/g\/([A-HJ-NP-Z2-9]{8})$/.exec(made.headers.get('location'))[1];
  await quiet.post(`/g/${code}/join`, { me: 'Quiet' });
  let group = await quiet.text(`/g/${code}`);
  assert.match(group, /<span class="board-who name-fx fx-gold">Goldie<\/span>/);
  group = await gold.text(`/g/${code}`);
  assert.match(group, /<span class="board-name">Quiet<\/span>/, 'not on the boards: a plain name for others');
}));

test('weekly quests on Study, Today and the rank page: progress, news once, the count, and the test tools', () => withAdminServer({ testTools: true }, async ({ db, admin, browser }) => {
  const s = browser();
  await s.signIn('quest001@myuct.ac.za');
  let page = await s.text('/study');
  assert.match(page, /<h2 id="quests-title">This week&#39;s quests<\/h2>|<h2 id="quests-title">This week's quests<\/h2>/);
  assert.equal((page.match(/<li class="quest[ "]/g) || []).length, 3, 'three quests');
  assert.match(page, /0 of 3 done\. New quests every Monday\./);
  assert.match(await s.text('/today'), /class="card today-strip quest-strip" href="\/study#quests"/);

  // enough study this week to finish every quest a week can draw
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'quest001@myuct.ac.za'`).get().id;
  const Quests = require('../src/quests');
  const monday = Quests.mondayOf(Study.saDay(Date.now()));
  const add = db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', ?, ?, ?, 0, 120, ?, 'done')`);
  for (let d = 0; d < 3; d++) {
    const day = Study.addDay(monday, d);
    add.run(uid, 'CSC1015F', day, Date.parse(`${day}T06:00:00Z`), 110 * 60); // 08:00 in South Africa
    add.run(uid, '', day, Date.parse(`${day}T12:00:00Z`), 20 * 60);
  }
  page = await s.text('/study');
  assert.match(page, /<p class="quest-news" role="status"><strong>Quests done:<\/strong>[^<]*\. That&#39;s all three: a full week\.<\/p>|That's all three: a full week\./);
  assert.match(page, /All three done\. A full week\./);
  assert.equal((page.match(/<li class="quest is-done"/g) || []).length, 3);
  assert.doesNotMatch(await s.text('/study'), /class="quest-news"/, 'the news shows once');
  assert.match(await s.text('/today'), /All three done this week\. New ones on Monday\./);
  assert.match(await s.text('/study/rank'), /Quests done so far: <strong>3<\/strong> · Full weeks \(all three\): <strong>1<\/strong>/);

  // the tools: a quiet last week brings the comeback quest; finishing the quests ticks all three
  await admin.post('/admin/tools/clear-mine', {});
  const aid = db.prepare(`SELECT id FROM users WHERE email = 'admin@kwaai.invalid'`).get()?.id;
  assert.ok(aid, 'the admin account');
  await admin.post('/admin/tools/quiet-week', {});
  page = await admin.text('/study');
  assert.match(page, /Welcome back: study 30 minutes on 2 days/);
  assert.match((await admin.post('/admin/tools/quests', {})).headers.get('location'), /^\/study#quests$/);
  page = await admin.text('/study');
  assert.equal((page.match(/<li class="quest is-done"/g) || []).length, 3, 'all three done');
}));

test('the rank card: the rank, season, streak and quests, and a name only if the student chose one', (t) => withAdminServer({}, async ({ db, browser }) => {
  inMarch(t);
  const s = browser();
  assert.match((await s.get('/study/rank/card')).headers.get('location'), /^\/login/);
  await s.signIn('card001@myuct.ac.za');
  const uid = db.prepare(`SELECT id FROM users WHERE email = 'card001@myuct.ac.za'`).get().id;
  const today = Study.saDay(Date.now());
  for (let i = 0; i < 3; i++) db.prepare(`INSERT INTO study_sessions (user_id, uni, course, day, started_at, last_beat, planned_min, credited_sec, status) VALUES (?, 'uct', '', ?, 0, 0, 120, ?, 'done')`).run(uid, Study.addDay(today, -i), 8 * 3600);
  let page = await s.text('/study/rank/card');
  assert.match(page, /class="wrapped-card rank-share tier-silver"/);
  assert.match(page, /<p class="rank-share-name">A UCT student<\/p>/, 'no display name: no name');
  assert.match(page, /<h1 id="rank-share-title">Silver I<\/h1>/, '24 h');
  assert.match(page, /24 hours of timed study/);
  assert.match(page, /<dt>This season<\/dt><dd>Silver III<\/dd>/, '24 h in a season is Silver III (Gold I is 30 h)');
  assert.match(page, /<dt>Best streak<\/dt><dd>3 days<\/dd>/);
  assert.doesNotMatch(/<article[\s\S]*?<\/article>/.exec(page)[0], /card001/, 'never the email on the card');
  await s.post('/account/profile', { join: '1', show: 'name', display_name: 'Card Holder' });
  page = await s.text('/study/rank/card');
  assert.match(page, /<p class="rank-share-name">Card Holder<\/p>/);
  assert.match(await s.text('/study/rank'), /href="\/study\/rank\/card">Get your rank card/);
}));

// every variable set explicitly, so a developer's .env can't fill one in
const productionEnv = (extra) => ({ ...process.env, NODE_ENV: 'production', TEST_TOOLS: '', BASE_URL: 'https://kwaai.test', EMAIL_FROM: 'Kwaai <a@kwaai.test>', MODERATORS: 'mod@myuct.ac.za',
  CONTACT_EMAIL: 'a@kwaai.test', BREVO_API_KEY: 'test', RESEND_API_KEY: '', DEMO_PASSWORD: '', DEMO_MODE: '', PORT: '0', DB_FILE: require('node:path').join(require('node:os').tmpdir(), `kwaai-refuse-${process.pid}.db`), ...extra });
const serverFile = require('node:path').join(__dirname, '..', 'server.js');
// starting Node alone can take over 7 s on a busy Windows laptop; the refusal itself is immediate
const startRefused = (extra) => require('node:child_process').spawnSync(process.execPath, [serverFile], { env: productionEnv(extra), encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' });

test('the server refuses to start in production with TEST_TOOLS=1', () => {
  const r = startRefused({ TEST_TOOLS: '1' });
  assert.equal(r.status, 1, r.stderr || r.stdout);
  assert.match(r.stderr, /TEST_TOOLS/);
});

test('the server refuses to start in production unless BASE_URL is a bare https address', () => {
  for (const BASE_URL of ['kwaai.test', 'http://kwaai.test', 'https://kwaai.test/app']) {
    const r = startRefused({ BASE_URL });
    assert.equal(r.status, 1, `${BASE_URL}: ${r.stderr || r.stdout}`);
    assert.match(r.stderr, /BASE_URL must look like/, BASE_URL);
  }
});

test('every environment variable the code reads is in the README and .env.example', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const files = ['server.js', ...['src', 'scripts'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`))];
  const used = new Set(files.flatMap((f) => [...fs.readFileSync(path.join(root, f), 'utf8').matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1])));
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  for (const v of used) {
    assert.ok(readme.includes(`\`${v}\``), `${v} is missing from the README table`);
    assert.ok(new RegExp(`^${v}=`, 'm').test(example), `${v} is missing from .env.example`);
  }
  assert.ok(used.size > 15, `the scan found only ${[...used]}`);
});

test('backups: a consistent copy, one a day, and none kept past 30 days', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { backup, backupIfDue } = require('../scripts/backup');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kwaai-backup-'));
  const db = openDb(path.join(dir, 'live.db'));
  db.prepare(`INSERT INTO meta (key, value) VALUES ('x', 'kept')`).run();
  const out = path.join(dir, 'backups');
  const first = backupIfDue(db, out);
  assert.ok(first, 'no backup yet, so one is due');
  const copy = openDb(first);
  assert.equal(copy.prepare(`SELECT value FROM meta WHERE key = 'x'`).get().value, 'kept');
  copy.close();
  assert.equal(backupIfDue(db, out), null, 'not twice in a day');
  const ago = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  fs.utimesSync(first, ago(1), ago(1));
  const old = path.join(out, 'lekker-old.db');
  fs.writeFileSync(old, '');
  fs.utimesSync(old, ago(31), ago(31));
  assert.ok(backupIfDue(db, out), 'a day later, another');
  assert.ok(!fs.existsSync(old), 'a 31-day-old backup is deleted');
  assert.ok(fs.existsSync(first), 'a 1-day-old one stays');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('backups: the production server makes one by itself when it starts', async (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kwaai-boot-'));
  const out = path.join(dir, 'backups');
  const child = require('node:child_process').spawn(process.execPath, [serverFile], { env: productionEnv({ DB_FILE: path.join(dir, 'live.db'), BACKUP_DIR: out }) });
  t.after(async () => {
    child.kill('SIGKILL');
    if (child.exitCode === null && child.signalCode === null) await new Promise((r) => child.once('exit', r));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let log = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no start within 30 s: ${log}`)), 30_000);
    child.stderr.on('data', (d) => { log += d; });
    child.stdout.on('data', (d) => { log += d; if (log.includes('Kwaai running')) { clearTimeout(timer); resolve(); } });
    child.once('exit', () => { clearTimeout(timer); reject(new Error(`server stopped: ${log}`)); });
  });
  assert.match(log, /backed up to/);
  assert.equal(fs.readdirSync(out).length, 1);
});

test('backups: a corrupt copy is deleted and reported, and older backups are kept', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { backup } = require('../scripts/backup');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kwaai-backup-bad-'));
  const keep = path.join(dir, 'lekker-keep.db');
  fs.writeFileSync(keep, '');
  fs.utimesSync(keep, new Date(0), new Date(0));
  const broken = { exec: (sql) => fs.writeFileSync(sql.match(/INTO '(.*)'/)[1], 'not a database') };
  assert.throws(() => backup(broken, dir), /integrity check/);
  assert.deepEqual(fs.readdirSync(dir), ['lekker-keep.db']);
  fs.rmSync(dir, { recursive: true, force: true });
});
