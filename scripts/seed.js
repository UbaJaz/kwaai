// Loads courses from data/*.json into the database. Safe to re-run: once real reviews exist it never deletes them,
// it only adds or updates courses and swaps the demo data.
// Demo data: made-up "Sample" lecturers and reviews, flagged is_sample=1 and badged in the UI.
// Off in production by default; SAMPLES=0 removes them, SAMPLES=1 adds them.
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { overallOf } = require('../src/ratings');

const DEPARTMENTS = {
  ACC: 'Accounting', APG: 'Architecture, Planning & Geomatics', BIO: 'Biological Sciences', CEM: 'Chemistry',
  CHE: 'Chemical Engineering', CIV: 'Civil Engineering', CML: 'Commercial Law', CON: 'Construction Economics & Management',
  CSC: 'Computer Science', EEE: 'Electrical Engineering', EGS: 'Environmental & Geographical Science',
  END: 'EBE Faculty (cross-department)', GEO: 'Geological Sciences', MAM: 'Mathematics & Applied Mathematics',
  MEC: 'Mechanical Engineering', PHY: 'Physics', STA: 'Statistical Sciences',
  // Science
  AGE: 'Archaeology', AST: 'Astronomy', MCB: 'Molecular & Cell Biology', SEA: 'Oceanography',
  // Commerce
  BUS: 'Business, Management & Actuarial Science', ECO: 'Economics', FTX: 'Finance & Tax', INF: 'Information Systems',
  // Humanities
  AFS: 'African & Gender Studies', ANS: 'Anthropology', ASL: 'Linguistics', DOH: 'Humanities Faculty (cross-department)',
  EDN: 'Education', ELL: 'English Literary Studies', FAM: 'Film & Media Studies', FIN: 'Fine Art', HST: 'Historical Studies',
  LIS: 'Library & Information Studies', MUZ: 'Music', PHI: 'Philosophy', POL: 'Politics & International Relations',
  PSY: 'Psychology', REL: 'Religious Studies', SLL: 'Languages & Literatures', SOC: 'Sociology', SWK: 'Social Work',
  TDP: 'Theatre, Dance & Performance',
  // Health Sciences and Law
  AHS: 'Health & Rehabilitation Sciences', FCE: 'Health Sciences Faculty (cross-department)', HSE: 'Health Sciences Education',
  HUB: 'Human Biology', IBS: 'Integrative Biomedical Sciences', MDN: 'Medicine', PPH: 'Public Health & Family Medicine',
  PRY: 'Psychiatry & Mental Health', PTY: 'Pathology', RAY: 'Radiation Medicine', AAE: 'Anaesthesia & Perioperative Medicine',
  CHM: 'Paediatrics & Child Health', OBS: 'Obstetrics & Gynaecology', PBL: 'Public Law', PVL: 'Private Law',
  DOL: 'Law Faculty (cross-department)', DOC: 'Commerce Faculty (cross-department)', GSB: 'Graduate School of Business',
  GPP: 'Nelson Mandela School of Public Governance', PED: 'Paediatrics & Child Health',
};

function seed(db, { samples = true } = {}) {
  // Never wipe real students' work. Once real reviews exist, only add or update courses and swap the demo data.
  const live = db.prepare('SELECT 1 FROM reviews WHERE is_sample = 0 UNION ALL SELECT 1 FROM verdicts UNION ALL SELECT 1 FROM course_facts LIMIT 1').get();
  if (live) {
    db.exec(`DELETE FROM reports WHERE review_id IN (SELECT id FROM reviews WHERE is_sample = 1);
      UPDATE takedowns SET review_id = NULL WHERE review_id IN (SELECT id FROM reviews WHERE is_sample = 1);
      DELETE FROM reviews WHERE is_sample = 1;
      DELETE FROM lecturers WHERE is_sample = 1 AND id NOT IN (SELECT lecturer_id FROM reviews WHERE lecturer_id IS NOT NULL);`);
  } else {
    db.exec('DELETE FROM lecturer_suggestions; DELETE FROM reports; DELETE FROM takedowns; DELETE FROM mod_log; DELETE FROM reviews; DELETE FROM lecturers; DELETE FROM courses; DELETE FROM departments;');
  }
  const dataDir = path.join(__dirname, '..', 'data');
  const files = fs.readdirSync(dataDir).filter((f) => /^courses-.*\.json$/.test(f));
  const addDept = db.prepare('INSERT INTO departments (code, name) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET name = excluded.name');
  // first handbook to list a course wins within a run; a later run with a newer handbook updates it
  const seen = new Set();
  const DETAILS = ['outline', 'entry', 'corequisites', 'lectures', 'periods', 'period_choice', 'days', 'dp', 'assessment', 'exam_weight', 'not_offered', 'table_only', 'sessions', 'topics'];
  const addCourse = db.prepare(`INSERT INTO courses (code, title, dept, credits, nqf, conveners, source, ${DETAILS.join(', ')})
    VALUES (?, ?, ?, ?, ?, ?, ?, ${DETAILS.map(() => '?').join(', ')})
    ON CONFLICT(code) DO UPDATE SET title = excluded.title, credits = excluded.credits, nqf = excluded.nqf, conveners = excluded.conveners, source = excluded.source,
    ${DETAILS.map((d) => `${d} = excluded.${d}`).join(', ')}`);
  const addLecturer = db.prepare('INSERT OR IGNORE INTO lecturers (name, dept, is_sample) VALUES (?, ?, ?)');
  for (const f of files) {
    const { source, courses } = JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));
    for (const c of courses) {
      if (seen.has(c.code)) continue;
      seen.add(c.code);
      const dept = c.code.slice(0, 3);
      addDept.run(dept, DEPARTMENTS[dept] || dept);
      addCourse.run(c.code, c.title, dept, c.credits, c.nqf, c.conveners.join('|'), source,
        c.outline || '', c.entry || '', c.corequisites || '', c.lectures || '', (c.periods || []).join('|'), c.periodChoice ? 1 : 0,
        (c.days || []).join('|'), c.dp || '', c.assessment || '', c.examWeight ?? null, c.notOffered ?? null, c.tableOnly ? 1 : 0, c.sessions?.length ? JSON.stringify(c.sessions) : '', c.topics?.length ? JSON.stringify(c.topics) : '');
      for (const name of c.conveners) addLecturer.run(name, dept, 0);
    }
  }
  addStaff(db, addDept);
  if (samples) addSamples(db);
  const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  return { courses: n('courses'), lecturers: n('lecturers'), reviews: n('reviews') };
}

// Department teaching staff from the handbooks (data/staff-2026.json, scripts/import-staff.js), so students can pick
// who taught them. Someone already listed as a convener in the same department ("Associate Professor P Marais" and
// "Associate Professor P C Marais": same surname and first initial) gets their role added instead of a second entry.
function addStaff(db, addDept) {
  const file = path.join(__dirname, '..', 'data', 'staff-2026.json');
  if (!fs.existsSync(file)) return;
  const key = (name) => {
    const parts = name.replace(/^(?:Associate Professor|Professor|Prof|Doctor|Dr|Mr|Ms|Mrs)\.?\s+/i, '').replace(/[.*]/g, '').trim().split(/\s+/);
    return `${parts[0][0]}|${parts[parts.length - 1]}`.toLowerCase();
  };
  const known = new Map();
  for (const l of db.prepare('SELECT id, name, dept FROM lecturers WHERE is_sample = 0').all()) known.set(`${l.dept}|${key(l.name)}`, l.id);
  const add = db.prepare('INSERT OR IGNORE INTO lecturers (name, dept, is_sample, role) VALUES (?, ?, 0, ?)');
  const setRole = db.prepare("UPDATE lecturers SET role = ? WHERE id = ? AND role = ''");
  for (const s of JSON.parse(fs.readFileSync(file, 'utf8')).staff) {
    addDept.run(s.dept, DEPARTMENTS[s.dept] || s.dept);
    const id = known.get(`${s.dept}|${key(s.name)}`);
    if (id) setRole.run(s.role, id);
    else known.set(`${s.dept}|${key(s.name)}`, Number(add.run(s.name, s.dept, s.role).lastInsertRowid));
  }
}

// ---- demo data ----
const SAMPLE_COURSES = {
  // code: [teaching, engagement, exams, support, difficulty, workload] "personality" the random reviews wobble around
  MAM1020F: [3.4, 2.8, 3.0, 3.6, 4.2, 4.0], MAM1021S: [3.0, 2.6, 2.5, 3.2, 4.6, 4.4], PHY1012F: [4.1, 4.4, 3.4, 4.0, 4.0, 3.6],
  MEC1009F: [3.8, 3.5, 3.8, 3.9, 3.4, 3.4], MEC2047F: [3.2, 3.0, 2.6, 3.0, 4.7, 4.3], MEC1007F: [4.3, 3.9, 4.4, 4.5, 2.4, 3.8],
  MEC3077F: [3.6, 3.2, 3.1, 3.5, 4.3, 4.1], EEE1008F: [4.4, 4.6, 4.0, 4.3, 3.0, 3.0], EEE2046F: [4.0, 4.1, 3.6, 4.2, 3.7, 4.5],
  EEE3096S: [3.7, 3.8, 3.3, 3.6, 4.1, 4.7], EEE3099S: [4.5, 4.2, 4.3, 4.4, 3.2, 4.6], CSC1016S: [4.2, 3.7, 3.9, 4.1, 3.3, 3.5],
  CHE1007S: [3.3, 2.9, 3.4, 3.8, 3.9, 3.9], CIV3042F: [3.9, 3.4, 3.7, 3.5, 3.8, 3.5],
};
const SAMPLE_NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'];
const BODIES = {
  good: [
    'Lectures are genuinely fun and the notes are excellent. Go to every single one.',
    'Explains the hard stuff slowly and properly. Consults are super helpful.',
    'Exam was exactly what we practised in tuts. No surprises.',
    'One of the best courses I have done. Would take again.',
  ],
  mid: [
    'Content is fine but the pace picks up a lot after the first test.',
    'Do every past paper. The tutorials are where it actually clicks.',
    'Decent course, just a lot of work in the last block.',
    'Lectures are a bit dry, but the slides are good for self-study.',
  ],
  low: [
    'Tests felt much harder than the tutorial problems. Start studying early.',
    'Hard to follow in lectures. YouTube and the textbook carried me.',
    'Heavy workload and the marking is strict. Ask for help early.',
  ],
};
const TAG_POOL = {
  good: ['Great notes', 'Engaging lectures', 'Clear marking', 'Would take again'],
  mid: ['Past papers are gold', 'Tuts are essential', 'Attendance matters', 'Lots of group work'],
  low: ['Tough tests', 'Self-study heavy', 'Past papers are gold'],
};

function addSamples(db) {
  let seed = 42;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const clamp = (x) => Math.max(1, Math.min(5, Math.round(x)));
  const addLecturer = db.prepare('INSERT OR IGNORE INTO lecturers (name, dept, is_sample) VALUES (?, ?, 1)');
  const addReview = db.prepare(`INSERT INTO reviews (course, lecturer_id, year, teaching, engagement, exams, support, difficulty, workload, overall, tags, body, is_sample, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`);
  const year = new Date().getFullYear();
  // two made-up lecturers per department; each course mostly has one of them
  const byDept = {};
  let named = 0;
  const lecturersIn = (dept) => (byDept[dept] ??= ['Prof', 'Dr'].map((title) => {
    const name = `${title} Sample ${SAMPLE_NAMES[named++ % SAMPLE_NAMES.length]}`;
    addLecturer.run(name, dept);
    return db.prepare('SELECT id FROM lecturers WHERE name = ? AND dept = ?').get(name, dept).id;
  }));
  Object.entries(SAMPLE_COURSES).forEach(([code, base], courseIdx) => {
    const dept = code.slice(0, 3);
    if (!db.prepare('SELECT 1 FROM courses WHERE code = ?').get(code)) return;
    const [main, other] = courseIdx % 2 ? lecturersIn(dept).toReversed() : lecturersIn(dept);
    const count = 4 + Math.floor(rand() * 6);
    for (let i = 0; i < count; i++) {
      const [teaching, engagement, exams, support, difficulty, workload] = base.map((b) => clamp(b + (rand() - 0.5) * 2));
      const r = { teaching, engagement, exams, support, difficulty, workload };
      r.overall = overallOf(r);
      const mood = r.overall >= 4 ? 'good' : r.overall >= 3 ? 'mid' : 'low';
      const tags = [...new Set([pick(TAG_POOL[mood]), pick(TAG_POOL[mood])])].slice(0, 1 + Math.floor(rand() * 2));
      const took = year - Math.floor(rand() * 2);
      const start = Math.min(Date.UTC(took, 4, 1), Date.now()); // posted some time after the course started, never in the future
      const created = new Date(start + rand() * (Date.now() - start)).toISOString().slice(0, 19).replace('T', ' ');
      addReview.run(code, rand() < 0.8 ? main : other, took, r.teaching, r.engagement, r.exams, r.support, r.difficulty, r.workload,
        r.overall, tags.join('|'), rand() < 0.75 ? pick(BODIES[mood]) : '', created);
    }
  });
}

// ---- the lecturer demo (DEMO_MODE=1) ----
// Only data/demo/courses.json: made-up departments, courses and lecturers, never a real person or course, so a
// lecturer trying the demo never meets reviews of a colleague. Reviews are generated the same way every time, and two
// wait for a moderator to show what screening holds back. Small on purpose: it seeds in well under a second.
function seedDemo(db) {
  const demo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'demo', 'courses.json'), 'utf8'));
  db.exec('DELETE FROM reports; DELETE FROM takedowns; DELETE FROM mod_log; DELETE FROM reviews; DELETE FROM verdict_reports; DELETE FROM verdicts; DELETE FROM lecturer_suggestions; DELETE FROM lecturers; DELETE FROM courses; DELETE FROM departments;');
  db.exec('BEGIN');
  try {
    const addDept = db.prepare('INSERT INTO departments (code, name) VALUES (?, ?)');
    for (const [code, name] of Object.entries(demo.departments)) addDept.run(code, name);
    const addLecturer = db.prepare('INSERT INTO lecturers (name, dept, is_sample, role) VALUES (?, ?, 1, ?)');
    const lecturerId = new Map(demo.lecturers.map((l) => [l.name, Number(addLecturer.run(l.name, l.dept, l.role).lastInsertRowid)]));
    const addCourse = db.prepare(`INSERT INTO courses (code, title, dept, credits, nqf, conveners, source, outline, entry, lectures, periods, period_choice, days, dp, assessment, exam_weight)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`);
    for (const c of demo.courses) {
      addCourse.run(c.code, c.title, c.code.slice(0, 3), c.credits, c.nqf, c.conveners.join('|'), 'Kwaai demo (made up)', c.outline, c.entry, c.lectures,
        c.periods.join('|'), c.days.join('|'), c.dp, c.assessment, c.examWeight);
    }
    let seed = 7;
    const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const pick = (a) => a[Math.floor(rand() * a.length)];
    const clamp = (x) => Math.max(1, Math.min(5, Math.round(x)));
    const addReview = db.prepare(`INSERT INTO reviews (course, lecturer_id, year, teaching, engagement, exams, support, difficulty, workload, overall, tags, body, status, flags, is_sample, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`);
    const year = new Date().getFullYear();
    const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    for (const c of demo.courses) {
      const count = 5 + Math.floor(rand() * 4); // 5 to 8, so every demo course is past the small-class rule
      for (let i = 0; i < count; i++) {
        const [teaching, engagement, exams, support, difficulty, workload] = c.personality.map((b) => clamp(b + (rand() - 0.5) * 2));
        const r = { teaching, engagement, exams, support, difficulty, workload };
        r.overall = overallOf(r);
        const mood = r.overall >= 4 ? 'good' : r.overall >= 3 ? 'mid' : 'low';
        const tags = [...new Set([pick(TAG_POOL[mood]), pick(TAG_POOL[mood])])].slice(0, 1 + Math.floor(rand() * 2));
        addReview.run(c.code, lecturerId.get(pick(c.taughtBy)), year - Math.floor(rand() * 2), r.teaching, r.engagement, r.exams, r.support, r.difficulty, r.workload,
          r.overall, tags.join('|'), rand() < 0.8 ? pick(demo.bodies[mood]) : '', 'published', '', day(10 + Math.floor(rand() * 300)));
      }
    }
    // kwaai-or-nah votes from 7 made-up voters, most with a tip, so every course has its vote result and tips showing.
    // Their accounts aren't demo-...@ (src/db.js deletes those after 48 hours).
    const addVoter = db.prepare(`INSERT INTO users (email, uni, is_test, agreed_at) VALUES (?, 'uct', 1, CURRENT_TIMESTAMP) ON CONFLICT(email) DO UPDATE SET is_test = 1 RETURNING id`);
    const voters = Array.from({ length: 7 }, (_, i) => Number(addVoter.get(`sample-voter-${i + 1}@kwaai.invalid`).id));
    const addVerdict = db.prepare(`INSERT INTO verdicts (course, user_id, year, lekker, tip, created_at) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const c of demo.courses) {
      const liked = c.personality.slice(0, 4).reduce((a, b) => a + b, 0) / 4; // the four scores behind the stars
      const used = new Set(); // no tip twice on one course
      for (const id of voters) {
        const lekker = rand() < (liked - 2) / 2.5 ? 1 : 0;
        const tip = rand() < 0.85 ? pick(demo.tips[lekker ? 'kwaai' : 'nah'].filter((t) => !used.has(t))) ?? '' : '';
        used.add(tip);
        addVerdict.run(c.code, id, year - Math.floor(rand() * 2), lekker, tip, day(5 + Math.floor(rand() * 200)));
      }
    }
    for (const h of demo.held) {
      const c = demo.courses.find((x) => x.code === h.course);
      addReview.run(c.code, lecturerId.get(c.taughtBy[0]), year, 2, 2, 2, 2, 4, 4, 2, '', h.body, 'held', h.flags, day(2));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  return { courses: n('courses'), lecturers: n('lecturers'), reviews: n('reviews') };
}

if (require.main === module) {
  const db = openDb();
  console.log('seeded', seed(db, { samples: process.env.SAMPLES ? process.env.SAMPLES !== '0' : process.env.NODE_ENV !== 'production' }));
}

module.exports = { seed, seedDemo, DEPARTMENTS };
