// Hotel setting: the per-night fee in the payment rule. Novotel (HC474, default) 15 AED, Mercure and Ibis 10 AED.
export const HOTELS: { [k: string]: number } = { Novotel: 15, Mercure: 10, Ibis: 10 };
const HK = 'hub.hotel.v1';
export function getHotel(): string { try { const h = localStorage.getItem(HK); if (h && HOTELS[h] !== undefined) return h; } catch (e) { } return 'Novotel'; }
export function setHotel(h: string) { try { if (HOTELS[h] !== undefined) localStorage.setItem(HK, h); } catch (e) { } }
export const hotelFee = () => HOTELS[getHotel()];
export const ruleText = () => '(rate x 1.225 + ' + hotelFee() + ' AED) x nights (' + getHotel() + ')';
