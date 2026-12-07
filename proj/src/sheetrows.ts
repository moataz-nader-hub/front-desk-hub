// @ts-nocheck
// Turns Arrivals records into rows in the column order of the monthly Purpose of Stay sheet.
// Only what the Arrivals report shows is filled. Nothing is guessed or repaired.
export const SHEET_COLS = ['Day', 'Date', 'Room', 'Confirmation No.', 'Name', 'Purpose of Stay', 'Night of Stay', 'Nationality', 'Origin of Travel', 'Email', 'Booking Source', 'How you hear about us'];
// Origin of Travel in the SHEET = the Nationality's country name (Momo's
// ruling, 2026-12-07 21:03: "الاورجين انا عايزه نفس الجنسيه، لو أمريكي يبقي
// اورجين امريكا"). This supersedes the same-day "never copied" rule FOR THE
// SHEET SURFACES ONLY (Guest sheet, Purpose export, monthly sheet): when a
// row's Origin has no real value — his own Origin edit and a stored Guest
// Memory origin both win over this — the Origin cell shows the country name
// derived from the Nationality by originFromNat() below (country name, not
// the adjective, not the code: Egyptian -> Egypt, American -> United
// States). The reservation's captured residence (originOfTravel) is never
// overwritten anywhere; this only fills the sheet's Origin cell.
export const ORIGIN_SAME_AS_NATIONALITY = true;
// ISO 3166 alpha-2 -> country name. Same table the feed bookmarklet carries
// (autofeed.js ISOCC), so a code read by either side names the same country.
export const ISOCC = { AF: 'Afghanistan', AL: 'Albania', DZ: 'Algeria', US: 'United States', GB: 'United Kingdom', AE: 'United Arab Emirates', SA: 'Saudi Arabia', QA: 'Qatar', KW: 'Kuwait', OM: 'Oman', BH: 'Bahrain', JO: 'Jordan', LB: 'Lebanon', SY: 'Syria', IQ: 'Iraq', YE: 'Yemen', EG: 'Egypt', LY: 'Libya', TN: 'Tunisia', MA: 'Morocco', SD: 'Sudan', IN: 'India', PK: 'Pakistan', BD: 'Bangladesh', LK: 'Sri Lanka', NP: 'Nepal', PH: 'Philippines', ID: 'Indonesia', MY: 'Malaysia', SG: 'Singapore', TH: 'Thailand', VN: 'Vietnam', CN: 'China', HK: 'Hong Kong', TW: 'Taiwan', JP: 'Japan', KR: 'South Korea', AU: 'Australia', NZ: 'New Zealand', RU: 'Russia', UA: 'Ukraine', BY: 'Belarus', KZ: 'Kazakhstan', UZ: 'Uzbekistan', TJ: 'Tajikistan', KG: 'Kyrgyzstan', TM: 'Turkmenistan', AZ: 'Azerbaijan', GE: 'Georgia', AM: 'Armenia', TR: 'Turkey', IR: 'Iran', IL: 'Israel', PS: 'Palestine', FR: 'France', DE: 'Germany', IT: 'Italy', ES: 'Spain', PT: 'Portugal', NL: 'Netherlands', BE: 'Belgium', CH: 'Switzerland', AT: 'Austria', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland', IE: 'Ireland', PL: 'Poland', CZ: 'Czech Republic', SK: 'Slovakia', HU: 'Hungary', RO: 'Romania', BG: 'Bulgaria', GR: 'Greece', HR: 'Croatia', RS: 'Serbia', BA: 'Bosnia', ME: 'Montenegro', MK: 'North Macedonia', SI: 'Slovenia', LT: 'Lithuania', LV: 'Latvia', EE: 'Estonia', IS: 'Iceland', MT: 'Malta', CY: 'Cyprus', LU: 'Luxembourg', MC: 'Monaco', AD: 'Andorra', CA: 'Canada', MX: 'Mexico', BR: 'Brazil', AR: 'Argentina', CL: 'Chile', CO: 'Colombia', PE: 'Peru', VE: 'Venezuela', EC: 'Ecuador', CU: 'Cuba', DO: 'Dominican Republic', ZA: 'South Africa', NG: 'Nigeria', KE: 'Kenya', GH: 'Ghana', ET: 'Ethiopia', TZ: 'Tanzania', UG: 'Uganda', AO: 'Angola', MZ: 'Mozambique', MG: 'Madagascar', CM: 'Cameroon', CI: 'Ivory Coast', SN: 'Senegal', ML: 'Mali', BF: 'Burkina Faso', NE: 'Niger', TD: 'Chad', SO: 'Somalia', ER: 'Eritrea', DJ: 'Djibouti', MR: 'Mauritania', GM: 'Gambia', GW: 'Guinea-Bissau', LR: 'Liberia', SL: 'Sierra Leone', TG: 'Togo', BJ: 'Benin', RW: 'Rwanda', BI: 'Burundi', ZW: 'Zimbabwe', ZM: 'Zambia', BW: 'Botswana', NA: 'Namibia', LS: 'Lesotho', SZ: 'Eswatini', MU: 'Mauritius', SC: 'Seychelles', KM: 'Comoros', CV: 'Cape Verde', ST: 'Sao Tome and Principe', GQ: 'Equatorial Guinea', GA: 'Gabon', CG: 'Congo', CD: 'Congo DR', CF: 'Central African Republic', SS: 'South Sudan', MV: 'Maldives', BT: 'Bhutan', MM: 'Myanmar', KH: 'Cambodia', LA: 'Laos', BN: 'Brunei', MN: 'Mongolia', KP: 'North Korea', PG: 'Papua New Guinea', FJ: 'Fiji' };
const ISO3 = { USA: 'United States', GBR: 'United Kingdom', ARE: 'United Arab Emirates', EGY: 'Egypt', IND: 'India', PHL: 'Philippines', SAU: 'Saudi Arabia', QAT: 'Qatar', KWT: 'Kuwait', OMN: 'Oman', BHR: 'Bahrain', JOR: 'Jordan', LBN: 'Lebanon', SYR: 'Syria', IRQ: 'Iraq', YEM: 'Yemen', PAK: 'Pakistan', BGD: 'Bangladesh', LKA: 'Sri Lanka', NPL: 'Nepal', IDN: 'Indonesia', MYS: 'Malaysia', SGP: 'Singapore', THA: 'Thailand', VNM: 'Vietnam', CHN: 'China', JPN: 'Japan', KOR: 'South Korea', AUS: 'Australia', RUS: 'Russia', TUR: 'Turkey', FRA: 'France', DEU: 'Germany', ITA: 'Italy', ESP: 'Spain', AFG: 'Afghanistan', LBY: 'Libya', TUN: 'Tunisia', MAR: 'Morocco', DZA: 'Algeria', SDN: 'Sudan' };
const CODE_ALIAS = { UK: 'United Kingdom', UAE: 'United Arab Emirates', KSA: 'Saudi Arabia' };
// Nationality adjective (lowercase) -> country name, for the nationalities
// a Dubai front desk actually sees. Anything not here and not a code or a
// country name falls back to the nationality text itself (the old mirror).
const ADJ = { american: 'United States', egyptian: 'Egypt', indian: 'India', filipino: 'Philippines', british: 'United Kingdom', english: 'United Kingdom', scottish: 'United Kingdom', welsh: 'United Kingdom', emirati: 'United Arab Emirates', saudi: 'Saudi Arabia', 'saudi arabian': 'Saudi Arabia', qatari: 'Qatar', kuwaiti: 'Kuwait', omani: 'Oman', bahraini: 'Bahrain', jordanian: 'Jordan', lebanese: 'Lebanon', syrian: 'Syria', iraqi: 'Iraq', yemeni: 'Yemen', libyan: 'Libya', tunisian: 'Tunisia', moroccan: 'Morocco', algerian: 'Algeria', sudanese: 'Sudan', pakistani: 'Pakistan', bangladeshi: 'Bangladesh', 'sri lankan': 'Sri Lanka', nepali: 'Nepal', nepalese: 'Nepal', indonesian: 'Indonesia', malaysian: 'Malaysia', singaporean: 'Singapore', thai: 'Thailand', vietnamese: 'Vietnam', chinese: 'China', japanese: 'Japan', korean: 'South Korea', 'south korean': 'South Korea', australian: 'Australia', 'new zealander': 'New Zealand', russian: 'Russia', ukrainian: 'Ukraine', belarusian: 'Belarus', kazakh: 'Kazakhstan', uzbek: 'Uzbekistan', tajik: 'Tajikistan', kyrgyz: 'Kyrgyzstan', turkmen: 'Turkmenistan', azerbaijani: 'Azerbaijan', georgian: 'Georgia', armenian: 'Armenia', turkish: 'Turkey', iranian: 'Iran', israeli: 'Israel', palestinian: 'Palestine', french: 'France', german: 'Germany', italian: 'Italy', spanish: 'Spain', portuguese: 'Portugal', dutch: 'Netherlands', belgian: 'Belgium', swiss: 'Switzerland', austrian: 'Austria', swedish: 'Sweden', norwegian: 'Norway', danish: 'Denmark', finnish: 'Finland', irish: 'Ireland', polish: 'Poland', czech: 'Czech Republic', slovak: 'Slovakia', hungarian: 'Hungary', romanian: 'Romania', bulgarian: 'Bulgaria', greek: 'Greece', croatian: 'Croatia', serbian: 'Serbia', bosnian: 'Bosnia', montenegrin: 'Montenegro', macedonian: 'North Macedonia', slovenian: 'Slovenia', lithuanian: 'Lithuania', latvian: 'Latvia', estonian: 'Estonia', icelandic: 'Iceland', maltese: 'Malta', cypriot: 'Cyprus', luxembourgish: 'Luxembourg', monegasque: 'Monaco', andorran: 'Andorra', canadian: 'Canada', mexican: 'Mexico', brazilian: 'Brazil', argentinian: 'Argentina', argentine: 'Argentina', chilean: 'Chile', colombian: 'Colombia', peruvian: 'Peru', venezuelan: 'Venezuela', ecuadorian: 'Ecuador', cuban: 'Cuba', dominican: 'Dominican Republic', 'south african': 'South Africa', nigerian: 'Nigeria', kenyan: 'Kenya', ghanaian: 'Ghana', ethiopian: 'Ethiopia', tanzanian: 'Tanzania', ugandan: 'Uganda', angolan: 'Angola', mozambican: 'Mozambique', malagasy: 'Madagascar', cameroonian: 'Cameroon', ivorian: 'Ivory Coast', senegalese: 'Senegal', malian: 'Mali', somali: 'Somalia', eritrean: 'Eritrea', djiboutian: 'Djibouti', mauritanian: 'Mauritania', gambian: 'Gambia', liberian: 'Liberia', togolese: 'Togo', rwandan: 'Rwanda', burundian: 'Burundi', zimbabwean: 'Zimbabwe', zambian: 'Zambia', botswanan: 'Botswana', namibian: 'Namibia', mauritian: 'Mauritius', seychellois: 'Seychelles', comorian: 'Comoros', maldivian: 'Maldives', bhutanese: 'Bhutan', burmese: 'Myanmar', cambodian: 'Cambodia', laotian: 'Laos', bruneian: 'Brunei', mongolian: 'Mongolia', fijian: 'Fiji', afghan: 'Afghanistan', albanian: 'Albania' };
// The country name for a nationality value, however it was stored: an ISO
// code ('EG', 'USA'), a country name ('Egypt'), or an adjective
// ('Egyptian'). Unresolvable values pass through unchanged.
export function originFromNat(nat) {
  const v = String(nat || '').trim(); if (!v) return '';
  const up = v.toUpperCase();
  if (CODE_ALIAS[up]) return CODE_ALIAS[up];
  if (/^[A-Z]{2}$/.test(up) && ISOCC[up]) return ISOCC[up];
  if (/^[A-Z]{3}$/.test(up) && ISO3[up]) return ISO3[up];
  const low = v.toLowerCase().replace(/\s+/g, ' ');
  for (const k of Object.keys(ISOCC)) if (ISOCC[k].toLowerCase() === low) return ISOCC[k];
  if (ADJ[low]) return ADJ[low];
  return v;
}
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const day = (iso) => (iso ? WEEK[new Date(iso + 'T00:00:00Z').getUTCDay()] : '');
const date = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}` : '');
const nights = (a, d) => (a && d ? String(Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)) : '');
// Online booking sources: [text to look for in the company, short name shown in the sheet]. Add a pair to count more.
export const ONLINE = [['booking.com', 'Booking.com'], ['expedia', 'Expedia'], ['agoda', 'Agoda'], ['hotelbeds', 'Hotelbeds'], ['ctrip', 'Ctrip'], ['trip.com', 'Trip.com'], ['hotels.com', 'Hotels.com'], ['airbnb', 'Airbnb'], ['tripadvisor', 'Tripadvisor'], ['trivago', 'Trivago'], ['webbeds', 'WebBeds'], ['despegar', 'Despegar'], ['makemytrip', 'MakeMyTrip'], ['traveloka', 'Traveloka'], ['hrs', 'HRS']];
export const ONLINE_WORDS = ONLINE.map((o) => o[1]);
const hit = (c) => { const t = String(c || '').toLowerCase(); return ONLINE.find(([w]) => (w === 'hrs' ? /\bhrs\b/.test(t) : t.includes(w))); };
export const isOnline = (c) => !!hit(c);
export const shortSource = (c) => { const h = hit(c); return h ? h[1] : String(c || ''); };
export function sheetRows(recs) {
  return recs.map((r) => {
    const cells = [day(r.arr), date(r.arr), r.room || '', r.conf || '', `${r.title ? r.title + ' ' : ''}${r.name || ''}`.trim(), '', nights(r.arr, r.dep), '', '', '', shortSource(r.company), isOnline(r.company) ? 'Online' : ''];
    const notes = [];
    if (!r.room) notes.push('No room yet');
    if (!r.conf) notes.push('No confirmation no.');
    if (!r.company) notes.push('No booking source');
    else if (r.kind === 'Travel agent' && !isOnline(r.company)) notes.push('Travel agent not in the online list, How you hear left empty');
    if (r.nts !== undefined && String(r.nts) !== cells[6] && cells[6]) notes.push(`Report says ${r.nts} nights, dates give ${cells[6]}`);
    return { cells, notes };
  });
}
export const sheetTsv = (rows, header) => [...(header ? [SHEET_COLS.join('\t')] : []), ...rows.map((r) => r.cells.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t'))].join('\n');
