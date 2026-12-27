/** Preto ou branco, o que ler melhor sobre a faixa. */
export function corDoNome(cor: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#000' : '#fff';
}
