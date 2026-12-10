export function topupQuote(priceId: 'topup_150' | 'topup_500', quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    throw new Error('Choose between 1 and 100 packs.');
  }
  const unit = priceId === 'topup_500' ? { credits: 500, cents: 2900 } : { credits: 150, cents: 1000 };
  return { credits: unit.credits * quantity, cents: unit.cents * quantity };
}
