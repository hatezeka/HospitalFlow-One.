// W21 — actual Chrome regression of the P16.05 Doctor workspace (P16.07 stabilization S-A).
// Synthetic doctor, ward nurse and patient; doctor and nursing calls are answered by the
// labelled synthetic P16.05/P07 backend (src/test-utils/nursing-backend.ts).
import { layoutChecks, navigateInApp, testIds, tid } from '../lib.mjs';

const H = '/api/v1/hospitals';
const PRIVATE_DESCRIPTION = 'Synthetic: needs help to sit up';

export async function runDoctor(s) {
  const { world, record, check, visible, click, maybeConfirm, shot, apiLog, open } = s;
  const { NUR } = world.harness;
  const doctorCalls = (label) => apiLog(label).filter((l) => l.path.startsWith(`${H}/doctors/`));
  const subs = [];
  const sub = async (letter, name, fn) => {
    const ok = await check(`W21 Doctor: ${name}`, fn, `W21${letter}`);
    subs.push(s.results[s.results.length - 1]);
    return ok;
  };

  // A doctor review requested by the ward nurse for the synthetic physician (fixture = another actor).
  const review = world.harness.seedDoctorReview();

  let doc;
  await sub('a', 'physician signs in; the chooser offers Doctor and not Nursing (F-02); Doctor opens its home', async () => {
    doc = await open('physician', { label: 'physician', locale: 'en' });
    const home = await testIds(doc.page);
    const offersDoctor = home.includes('workspace-doctor');
    const offersNursing = home.includes('workspace-nursing'); // F-02 concerns Nursing; Patients and encounters (careRecords) is shared by both roles
    await shot(doc.page, 'w21-01-physician-chooser-en-light-390');
    await click(doc.page, 'workspace-doctor');
    await visible(doc.page, 'screen-doctor-home', 20000);
    return { pass: offersDoctor && !offersNursing, detail: `entries=${home.filter((x) => x.startsWith('workspace-') && x !== 'workspace-header' && x !== 'workspace-list').join(',')}` };
  });

  await sub('b', 'home shows the published identity (staff code, role, specialization, department)', async () => {
    await visible(doc.page, 'doctor-context-card');
    await visible(doc.page, 'doctor-specializations');
    await doc.page.waitForTimeout(800);
    const card = await tid(doc.page, 'doctor-context-card').innerText();
    const specs = await tid(doc.page, 'doctor-specializations').innerText();
    const dept = await tid(doc.page, 'doctor-department-5e000000-0000-4000-8000-00000000d311').isVisible();
    await shot(doc.page, 'w21-02-doctor-home-en-light-390');
    const ok = /Staff code DOC-0001/.test(card) && /Doctor/.test(card) && /Synthetic internal medicine/.test(specs) && dept;
    return { pass: ok, detail: `card="${card.replace(/\s+/g, ' ').slice(0, 120)}"; specialization=${/Synthetic internal medicine/.test(specs)}; department=${dept}` };
  });

  await sub('c', 'assigned patients list only the assigned patient', async () => {
    await click(doc.page, 'doctor-link-patients');
    await visible(doc.page, `doctor-patient-${NUR.patient1}`, 20000);
    const ids = await testIds(doc.page);
    await shot(doc.page, 'w21-03-assigned-patients-en-light-390');
    const other = ids.includes(`doctor-patient-${NUR.patient2}`);
    return { pass: !other, detail: `assigned patient listed; unassigned patient listed=${other}` };
  });

  await sub('d', 'review inbox opens and lists the offered review', async () => {
    await doc.page.goBack();
    await click(doc.page, 'doctor-link-inbox');
    await visible(doc.page, 'screen-doctor-inbox', 20000);
    await visible(doc.page, `doctor-inbox-${review.inboxAssignmentId}`, 20000);
    await shot(doc.page, 'w21-04-review-inbox-en-light-390');
    return { pass: true, detail: `row doctor-inbox-${review.inboxAssignmentId}` };
  });

  await sub('e', 'review detail never shows or requests the private assistance description', async () => {
    await click(doc.page, `doctor-inbox-${review.inboxAssignmentId}`);
    await visible(doc.page, 'doctor-stage-offered', 20000);
    const text = await doc.page.locator('body').innerText();
    const shown = text.includes(PRIVATE_DESCRIPTION);
    const requested = apiLog('physician').some((l) => l.path.includes('/assistance'));
    await shot(doc.page, 'w21-05-review-offered-en-light-390');
    return { pass: !shown && !requested, detail: `description shown=${shown}; assistance requested=${requested}` };
  });

  await sub('f', 'accepting the review sends one POST with the expected doctor-task version and an Idempotency-Key', async () => {
    const v0 = review.doctorTaskVersion();
    const before = apiLog('physician').length;
    await click(doc.page, 'doctor-action-accept');
    await maybeConfirm(doc.page, 'doctor-review-actions');
    await visible(doc.page, 'doctor-stage-accepted', 20000);
    const posts = apiLog('physician').slice(before).filter((l) => l.method === 'POST');
    const accept = posts.filter((l) => l.path === `${H}/doctors/reviews/${review.reviewId}/accept`);
    await shot(doc.page, 'w21-06-review-accepted-en-light-390');
    const ok = accept.length === 1 && posts.length === 1 && accept[0].body?.version === v0 && !!accept[0].idem && accept[0].status === 200;
    return { pass: ok, detail: `posts=${posts.length}; body=${JSON.stringify(accept[0]?.body)}; expected version=${v0}; key=${accept[0]?.idem ? 'present' : 'missing'}; status=${accept[0]?.status}; doctor task version now ${review.doctorTaskVersion()}` };
  });

  await sub('g', 'a ward nurse (encounter.read.assigned) is not offered Doctor; in-app /doctor is denied with zero doctor requests (F-02)', async () => {
    const nurse = await open('nurseP07', { label: 'nurseP07', locale: 'en' });
    const home = await testIds(nurse.page);
    const offersDoctor = home.includes('workspace-doctor');
    const offersNursing = home.includes('workspace-nursing'); // F-02 concerns Nursing; Patients and encounters (careRecords) is shared by both roles
    await navigateInApp(nurse.page, '/doctor');
    await visible(nurse.page, 'access-denied', 20000);
    await shot(nurse.page, 'w21-07-nurse-denied-doctor-en-light-390');
    const calls = doctorCalls('nurseP07');
    return { pass: !offersDoctor && offersNursing && calls.length === 0, detail: `offers nursing=${offersNursing}; offers doctor=${offersDoctor}; doctor requests=${calls.length}` };
  });

  await sub('h', 'a patient-only identity navigating to /doctor and a review is denied with zero doctor requests (F-01)', async () => {
    const p = await open('patient', { label: 'patient-f01', locale: 'en' });
    const home = await testIds(p.page);
    await navigateInApp(p.page, '/doctor');
    await visible(p.page, 'access-denied', 20000);
    await navigateInApp(p.page, `/doctor/reviews/${review.reviewId}`);
    await visible(p.page, 'access-denied', 20000);
    await shot(p.page, 'w21-08-patient-denied-doctor-en-light-390');
    const calls = doctorCalls('patient-f01');
    return { pass: !home.includes('workspace-doctor') && calls.length === 0, detail: `offers doctor=${home.includes('workspace-doctor')}; doctor requests=${calls.length}` };
  });

  await sub('i', 'doctor home and review inbox at sq/en × light/dark × 390/320 px: no horizontal overflow, targets ≥ 44 px, language follows the UI', async () => {
    const problems = [];
    const seen = [];
    for (const locale of ['sq', 'en']) {
      for (const scheme of ['light', 'dark']) {
        for (const width of [390, 320]) {
          const tag = `${locale}-${scheme}-${width}`;
          const c = await open('physician', { label: `physician-${tag}`, locale, scheme, width });
          await click(c.page, 'workspace-doctor');
          await visible(c.page, 'doctor-context-card', 20000);
          await c.page.waitForTimeout(600);
          const home = await layoutChecks(c.page);
          await shot(c.page, `w21-matrix-${tag}-01-doctor-home`);
          await click(c.page, 'doctor-link-inbox');
          await visible(c.page, 'screen-doctor-inbox', 20000);
          await c.page.waitForTimeout(600);
          const inbox = await layoutChecks(c.page);
          await shot(c.page, `w21-matrix-${tag}-02-review-inbox`);
          for (const [name, l] of [['home', home], ['inbox', inbox]]) {
            seen.push(`${tag}/${name}:overflow=${l.overflow},small=${l.small.length},lang=${l.lang}`);
            if (l.overflow > 0) problems.push(`${tag}/${name} overflow ${l.overflow}px`);
            if (l.small.length) problems.push(`${tag}/${name} small targets ${l.small.map((b) => `${b.id ?? b.label}(${b.w}x${b.h})`).join(';')}`);
            if (l.lang !== locale) problems.push(`${tag}/${name} lang=${l.lang}`);
          }
          await c.context.close();
        }
      }
    }
    return { pass: problems.length === 0, detail: problems.length ? problems.slice(0, 8).join(' | ') : seen.join(' ') };
  });

  const fails = subs.filter((r) => r.pass === false).length;
  const notTested = subs.filter((r) => r.pass === null).length;
  record(
    'Existing Doctor workspace (P16.05) still reachable for an assigned doctor',
    fails ? false : notTested ? null : true,
    `${subs.length} sub-checks (W21a–W21${String.fromCharCode(96 + subs.length)}): ${subs.length - fails - notTested} pass, ${fails} fail, ${notTested} not tested`,
    'W21',
  );
}
