// Reads Arrivals only (first version). Read-only: clicks menu/search, types nothing into reservations.
// The page reader runs inside the page; guest names never leave the page. Only counts and room numbers come back.
import fs from 'node:fs';
const READER = fs.readFileSync(new URL('./opera-list-reader.js', import.meta.url), 'utf8');
export async function readLists(page) {
  const click = async (re) => { const l = page.locator('a, button, [role=menuitem], span').filter({ hasText: re }).first(); await l.click({ timeout: 15000 }); await page.waitForTimeout(1500); };
  await click(/^Front Desk$/i).catch(() => {}); await click(/^Arrivals$/i);
  await page.getByRole('button', { name: /^search$/i }).first().click({ timeout: 15000 }).catch(() => {}); await page.waitForTimeout(4000);
  const r = await page.evaluate(({ src }) => {
    const hdr = (document.body.innerText.match(/\b[A-Z]{2}\d{3}\b/g) || [])[0] || '';
    (0, eval)(src); const d = readResList(document);
    const rows = d.rows || []; const withRoom = rows.filter((x) => /^\d{4}$/.test(x.room || '') && !/^9/.test(x.room));
    return { hdr, listType: d.listType, total: d.totalResults || 0, read: rows.length, withRoom: withRoom.length, rooms: withRoom.map((x) => x.room), day: d.todayGuess || '' };
  }, { src: READER });
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(r.day || ''); const day = m ? `${m[3]}-${m[2]}-${m[1]}` : /^\d{4}-\d{2}-\d{2}$/.test(r.day) ? r.day : '';
  const property = /^[A-Z]{2}\d{3}$/.test(r.hdr) ? r.hdr : ''; // read from the OPERA header, not configured
  const complete = r.listType === 'arrivals' && property && r.total && r.read >= r.total;
  return { property, businessDate: day, state: complete ? 'done' : 'partial', lists: { arrivals: { total: r.total, read: r.read, withRoom: r.withRoom } } };
}
