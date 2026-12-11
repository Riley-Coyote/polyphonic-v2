export function topupQuote(priceId: 'topup_500' | 'topup_1000', quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    throw new Error('Choose between 1 and 100 packs.');
  }
  const unit = priceId === 'topup_1000' ? { credits: 1000, cents: 2500 } : { credits: 500, cents: 1500 };
  return { credits: unit.credits * quantity, cents: unit.cents * quantity };
}
