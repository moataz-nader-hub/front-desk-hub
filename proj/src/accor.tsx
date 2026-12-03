// @ts-nocheck
import React from 'react';
import saleImg from './photos/sale.jpg';
import ennImg from './photos/ennismore.jpg';
import { Callout, Caption, Paragraph, Bullets, TextLink } from '@instinct/files';

export const ACCOR_CHECKED = '29 Nov 2026';
const B = 'https://all.accor.com';
const SRC = {
  benefits: B + '/loyalty-program/cards-status-benefits-details/index.en.shtml',
  terms: B + '/a/en/loyalty-program/legal/terms-and-conditions-limitless.html',
  sale: B + '/a/en/offers/meapac/hotel-escape-sale.html',
  enn: B + '/a/en/offers/ennismore-offer-2026.html',
  sig: B + '/a/en/offers/luxury/smge-signature-escapes.html',
  deals: B + '/a/en/deals-corner.html',
  program: B + '/a/en/loyalty-program/accor-live-limitless-hotel-loyalty-program.html',
};

export const OFFERS = [
  { id: 1, name: 'Global Hotel Sale, Middle East, Africa and Asia Pacific', where: 'Participating hotels in Middle East, Africa and Asia Pacific (list on the page)', deal: '15% off the public flexible rate, no minimum stay. ALL members save an extra 5% on top.', book: '14 Oct 2026 to 11 Dec 2026 (Saudi Arabia to 31 Dec 2026, Pacific to 10 Jan 2027)', stay: '17 Oct 2026 to 19 Apr 2027', terms: 'Prepaid at booking, non-cancellable, non-refundable, non-modifiable. Limited rooms, blackout dates apply.', url: SRC.sale, img: saleImg },
  { id: 2, name: 'Signature Escapes, Sofitel, MGallery and Emblems', where: 'Participating Sofitel, Sofitel Legend, MGallery and Emblems hotels worldwide', deal: '25% off the flexible rate, 2 to 10 nights. ALL members can get an extra discount.', book: 'Until 1 Dec 2026', stay: '8 Dec 2026 to 28 Mar 2027', terms: 'Flexible, modify or cancel per the hotel policy. Can be combined with the Member Rate.', url: SRC.sig },
  { id: 3, name: 'Stay for More, Ennismore lifestyle and all-inclusive (Middle East and Africa)', where: 'Participating hotels in the Middle East and Africa. Offer is for ALL members.', deal: '20% off the public rate, minimum 2 consecutive nights. Members may get up to 30% more, subject to the hotel.', book: '14 Oct 2026 to 11 Dec 2026', stay: '17 Oct 2026 to 19 Apr 2027', terms: 'Flexible payment, modify or cancel per the hotel policy. Other regions have other rates on the page.', url: SRC.enn, img: ennImg },
  { id: 4, name: 'Stay for More, Europe and Hoxton (Ennismore offer)', where: 'Participating hotels in Europe, including Hoxton. Offer is for ALL members.', deal: '25% off the public rate, minimum 2 consecutive nights. Members may get up to 35% more, subject to the hotel.', book: '13 Nov 2026 to 1 Dec 2026', stay: '7 Dec 2026 to 19 Apr 2027', terms: 'See the page for the hotel list and conditions.', url: SRC.enn },
];

export const TIERS = [
  { name: 'Classic', need: 'Free on joining', perks: ['Member rate (2% to 10% off public rates, card must be shown at the hotel)', 'Premium Wi-Fi', 'Earn Reward points', 'Partner benefits'], bonus: '' },
  { name: 'Silver', need: '10 nights or 2,000 status points', perks: ['Everything in Classic', 'Welcome drink', 'Priority welcome', 'Late check-out'], bonus: '24% bonus Reward points' },
  { name: 'Gold', need: '30 nights or 7,000 status points', perks: ['Everything in Silver', 'Guaranteed room availability', 'Room upgrade', 'Early check-in OR late check-out'], bonus: '48% bonus Reward points' },
  { name: 'Platinum', need: '60 nights or 14,000 status points', perks: ['Everything in Gold', 'Suite Night Upgrades', 'Lounge access', 'Early check-in AND late check-out'], bonus: '76% bonus Reward points' },
  { name: 'Diamond', need: '26,000 status points', perks: ['Everything in Platinum', 'Complimentary breakfast on weekends', 'Dining and spa rewards', 'Gold status for a person of choice'], bonus: '100% bonus Reward points' },
  { name: 'Limitless', need: 'By invitation', perks: ['Everything in Diamond', '24/7 personal assistant and concierge', 'Platinum status for a person of choice', 'Transfer of points'], bonus: '100% bonus Reward points' },
];

const RULES = [
  'Benefits are for the member who shows the card: members must give their card number or show the digital card at check-in (Terms of membership).',
  'Member Rate: 2% to 10% off public rates, subject to availability, and only if the member produces their card at the hotel.',
  'Room availability guarantee (Gold and above): covers a room, not a room type. Book before 12:00 hotel time, at least 3 days ahead for Gold and 2 days ahead for Platinum and above, and ask for it at booking. Standard or full rate only, one room, not on blackout dates.',
  'Suite Night Upgrade (Platinum and above): must be booked ahead on ALL.com, the ALL app, or by phone. It cannot be added to an existing booking. One upgrade per night, valid one night.',
  'Flight + Hotel packages do not earn status nights and give no status benefits (welcome drink, upgrade, guaranteed availability).',
  'Most benefits depend on the hotel and brand taking part. Check the hotel before promising a guest anything.',
];

export function AccorOffers() {
  return <div>
    <Callout title={`Checked on ${ACCOR_CHECKED}`} tone="warning">This is a dated copy, not a live feed. Tap the source on any offer to see it live on all.accor.com before promising it to a guest. Offers shown are the ones whose booking dates cover today.</Callout>
    <div className="hub-acc-list">
      {OFFERS.map((o) => <div className="hub-acc-card" key={o.id}>
        {o.img && <img className="hub-acc-img" src={o.img} alt={o.name} loading="lazy" />}
        <b>{o.name}</b>
        <div>{o.deal}</div>
        <Caption>{o.where}</Caption>
        <div className="hub-acc-dates"><span>Book: {o.book}</span><span>Stay: {o.stay}</span></div>
        <Caption>{o.terms}</Caption>
        <TextLink href={o.url}>Source on all.accor.com</TextLink>
      </div>)}
    </div>
    <Caption>Images: official ALL Accor offer pages (c) Accor, shown here for internal reference only, linked to their source. All offers: <TextLink href={SRC.deals}>all.accor.com/a/en/deals-corner.html</TextLink>. That page was out of date when checked (it still showed September campaigns), so only offers with dates on their own page are listed here. The earlier 25% Europe and North Africa line is no longer on the sale page, so it is replaced by the Europe offer on the Ennismore page.</Caption>
  </div>;
}

export function AccorMembership() {
  return <div>
    <Callout title={`Checked on ${ACCOR_CHECKED}`} tone="warning">Status levels and benefits from ALL Accor official pages. Hotel and brand rules apply.</Callout>
    <div className="hub-acc-list">
      {TIERS.map((t) => <div className={'hub-acc-card' + (t.name === 'Gold' ? ' hub-acc-gold' : '')} key={t.name}>
        <b>{t.name}</b> <Caption>{t.need}</Caption>
        <Bullets items={t.perks} />
        {t.bonus && <div>{t.bonus} on stays</div>}
      </div>)}
    </div>
    <Callout title="Enrolment line at the desk" tone="note">Are you an ALL member? If not, you can join in a minute with the QR code. When you have your member number, I will check if I can add it to your booking. Do not say the booking is invalid if the guest is not a member. Explain rate conditions separately, and give points rules only as written in the official terms.</Callout>
    <Paragraph>At check-in, the rules that matter:</Paragraph>
    <Bullets items={RULES} />
    <Caption>Sources: <TextLink href={SRC.benefits}>benefits and status</TextLink>, <TextLink href={SRC.terms}>terms of membership</TextLink>, <TextLink href={SRC.program}>programme overview</TextLink>. Status points figure is per the official page (10 EUR = 25 points, most brands). Not covered: property list per tier benefit and the Suite Night Upgrade hotel list, which are on the Accor site.</Caption>
  </div>;
}
