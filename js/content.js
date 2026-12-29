export async function loadContent() {
  const response = await fetch('data/content.json');
  if (!response.ok) throw new Error(`Advice could not be loaded (${response.status})`);
  const content = await response.json();
  if (content.schemaVersion !== 1) throw new Error('Unsupported content version');
  return content;
}

export function matchCards(cards, behavior, age, trait) {
  return cards.filter((card) => card.behaviors.includes(behavior)
    && card.ages.includes(age) && card.traits.includes(trait));
}

// Fisher–Yates. `avoid` lists card ids that should not come first if another can.
export function shuffle(cards, avoid = []) {
  const order = [...cards];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.length > 1 && avoid.includes(order[0].id)) {
    const other = order.findIndex((card) => !avoid.includes(card.id));
    const swap = other === -1 ? 1 : other;
    [order[0], order[swap]] = [order[swap], order[0]];
  }
  return order;
}
