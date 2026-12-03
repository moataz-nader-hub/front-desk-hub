// @ts-nocheck
// Invented demo guests only. No real guest data lives in this page.
const pad = (s, n) => String(s).padEnd(n);
export function sampleArrivals() {
  const rows = [
    ['0201', 'Doe,Jane,Ms.', 'T- DEMO TRAVEL LTD', '24-11-26', '27-11-26', 'QEB', 2, 0, 1, 'TE', '2G', 'GCC', '500000001', '01:30', 'General Non-ALL member guest with a non-eligible stay: Invite them to sign up to enjoy benefits from their next booking. RESERVATION Birthday surprise for guest, NonSmoke, LargeBed, AirportTransfer, QuietRoom, AirportTransferNotes:XX 123 07.55 am. RESERVATION Collect payment from guests at your property. ** DO NOT CHARGE CREDIT CARD ** Genius Booker'],
    ['', 'Roe,Sam,Mr.', 'C- SAMPLE CORP', '24-11-26', '26-11-26', 'TWB', 1, 0, 1, 'TA', '1D', 'GCC', '500000002', '0305', 'General Platinum member room upgrade: eligible for room upgrade. Inform the guest if the upgrade has been done. Premium Wi-Fi access guaranteed as an ALL member RESERVATION Extra bed needed, late check-out 2pm, bill to company'],
    ['', 'Poe,Alex,Mr.', '', '24-11-26', '25-11-26', 'QEB', 1, 0, 1, 'TE', '2G', 'GCC', '500000003', '23:15', 'General Email missing in the booking details. Add it to enrich the customer profile. RESERVATION You have received a virtual credit card for this reservation. ** Genius Booker **'],
  ];
  let t = '                 Demo Hotel                 24-11-26\n\nRoom        Name                         Company\n\n Arrival Date         24-11-26\n\n';
  for (const r of rows) t += `${pad(r[0], 12)}${pad(r[1], 29)}${pad(r[2], 24)}${r[3]} ${r[4]} ${pad(r[5], 13)}${r[6]}     ${r[7]}    ${r[8]} ${pad(r[9], 7)}${pad(r[10], 7)}${r[11]}\n           ${r[12]}${r[13] ? '                                  ' + r[13] : ''}\n${r[14] ? '           Reservation Notes: ' + r[14] + '\n' : ''}`;
  return t + '                          Arrival Date Total     4     0   3\n                               Grand Total     4     0   3\n'.replace('4     0   3', '4     0   3');
}
export function sampleDepartures() {
  const rows = [
    ['0101', 'Poe,Alex,Mr.', 'T- DEMO TRAVEL LTD', '22-11-26', '24-11-26', 1, 0, 1, 2, 'QEB', '', 'FLRA1', 'DUOT', '12:00', 'CA'],
    ['0102', 'Lee,Kim,Ms.', 'C- SAMPLE CORP', '20-11-26', '24-11-26', 1, 0, 1, 4, 'TWB', '', 'CORPRO', 'DUOT', '', 'MC'],
  ];
  let t = '                 Demo Hotel                 24-11-26\n\n Room Name                        Company\n\n Departure      24-11-26\n';
  for (const r of rows) t += ` ${pad(r[0], 8)}${pad(r[1], 25)}${pad(r[2], 49)}${r[3]} ${r[4]}         ${r[5]}    ${r[6]}      ${r[7]}    ${pad(r[8], 3)}${pad(r[9], 6)}${pad(r[10], 6)}${pad(r[11], 7)}${pad(r[12], 8)}${pad(r[13], 8)}${r[14]}\n`;
  return t + '                                                                    Total      2      0    2    6\n';
}
