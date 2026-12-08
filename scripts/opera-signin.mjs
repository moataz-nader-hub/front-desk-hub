// Microsoft work sign-in with a one-time code supplied by the caller. No passkey, no push. Stops (never loops) if Microsoft asks for anything else.
export async function signIn(page, user, pass, getCode) {
  const vis = async (sel) => { const l = page.locator(sel); for (let i = 0, n = Math.min(await l.count().catch(() => 0), 20); i < n; i++) if (await l.nth(i).isVisible().catch(() => false)) return l.nth(i); return null; };
  const press = async () => { const b = await vis('#idSIButton9, input[type=submit], button[type=submit]'); if (b) await b.click(); };
  let sentCode = 0, last = '';
  for (let step = 0; step < 80; step++) {
    await page.waitForTimeout(700);
    if (/oraclecloud\.com/i.test(page.url()) && !/login|signin|sso|idcs/i.test(page.url()) && await vis('[id*="pt1:"], a[id*="ode_pg_sdbr_"]')) return true;
    let e = await vis('input[name=loginfmt]'); if (e && last !== 'u' + page.url()) { last = 'u' + page.url(); await e.fill(user); await press(); continue; }
    e = await vis('input[name=passwd]'); if (e && last !== 'p' + page.url()) { last = 'p' + page.url(); await e.fill(pass); await press(); continue; }
    e = await vis('input[name=otc]'); if (e) { if (++sentCode > 2) throw new Error('code not accepted'); await e.fill(await getCode()); await press(); await page.waitForTimeout(2500); continue; }
    const alt = await vis('[data-value=PhoneAppOTP], a:text-matches("use a verification code","i"), a:text-matches("sign in another way|other ways","i")'); if (alt) { await alt.click(); continue; }
    const stay = await vis('#idBtn_Back'); if (stay) { await stay.click(); continue; }
    const sso = await vis('button:text-matches("^Sign in with Microsoft$","i"), a:text-matches("^Sign in with Microsoft$","i")'); if (sso) { await sso.click(); continue; }
  }
  throw new Error('sign-in did not finish (unsupported prompt)');
}
