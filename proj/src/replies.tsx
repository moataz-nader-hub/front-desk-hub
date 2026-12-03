// @ts-nocheck
import React from 'react';
import { Caption, CopyButton } from '@instinct/files';

const R = [
  ['Upset guest', 'I am very sorry about this, and thank you for telling me. I understand how frustrating it is. Let me fix it now. [What I will do]. I will personally check back with you at [time] to make sure it is solved.'],
  ['Room change request', 'Of course, I will be happy to look at that for you. Let me check what we have available. Please give me a moment. [If available: I can move you to room ___ now. / If not: we are full tonight, but I will move you first thing tomorrow if a room opens.]'],
  ['Late check-in', 'Welcome, and thank you for letting us know. Your room will be held for you and we are here 24 hours, so you can arrive at any time. Please show your ID and the booking confirmation at the front desk.'],
  ['Early check-in not ready', 'Thank you for arriving early. Your room is not ready yet. Standard check-in is from [time]. I can store your bags safely and message you the moment the room is ready. You are welcome to use [lobby / breakfast area] meanwhile.'],
  ['Late check-out', 'Thank you for asking. Check-out is at [time]. [If possible: I can give you a late check-out until ___ at no charge. / If a fee applies: late check-out until ___ is available for AED ___.] Please tell me what you prefer.'],
  ['Noise complaint', 'I am sorry you were disturbed. I will send someone to check right now. If you would like, I can also offer you a quieter room. Please tell me and I will arrange it.'],
  ['Room not as expected', 'Thank you for telling me. I apologize that the room is not what you expected. Let me check the room type you booked and what we can do for you. [Offer: change room / other solution].'],
  ['Payment or deposit question', 'Thank you for your question. At check-in we need [a card for incidentals / the payment as per your booking]. Your booking shows [details]. I will happily go through it with you at the desk.'],
  ['Thank you after a problem', 'Thank you for your patience and understanding. We are glad we could help. If there is anything else you need during your stay, please call the front desk, any time.'],
];
export function Replies() {
  return <div>
    <Caption>Tap copy, paste, then fill the [brackets]. No guest data is stored.</Caption>
    <div className="hub-need-list">{R.map(([t, b], i) => <div className="hub-card" key={i}><div className="hub-card-top"><div className="hub-card-name">{t}</div><CopyButton text={b} label="Copy" variant="secondary" compact /></div><div className="hub-meta">{b}</div></div>)}</div>
  </div>;
}
