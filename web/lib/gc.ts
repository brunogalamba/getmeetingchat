export interface Cores {
  nomeFundo: string;
  nomeTexto: string;
  textoFundo: string;
  textoTexto: string;
}

/**
 * Modelos do GC. Em `linha`, o nome fica sobre o fundo da mensagem e a cor de
 * fundo do nome vira o detalhe (barra ou traço). As cores são só a sugestão inicial.
 */
export const MODELOS = {
  classico: { titulo: 'Clássico', linha: false, cores: { nomeFundo: '#0b57d0', nomeTexto: '#ffffff', textoFundo: '#14171c', textoTexto: '#ffffff' } },
  lateral: { titulo: 'Barra lateral', linha: true, cores: { nomeFundo: '#0b57d0', nomeTexto: '#0b3a86', textoFundo: '#ffffff', textoTexto: '#1f2933' } },
  faixa: { titulo: 'Faixa inteira', linha: false, cores: { nomeFundo: '#12355b', nomeTexto: '#ffffff', textoFundo: '#f3f5f7', textoTexto: '#1b2733' } },
  citacao: { titulo: 'Citação', linha: true, cores: { nomeFundo: '#f2b705', nomeTexto: '#d5dbe1', textoFundo: '#1f242a', textoTexto: '#ffffff' } },
  etiqueta: { titulo: 'Etiqueta', linha: false, cores: { nomeFundo: '#a3243b', nomeTexto: '#ffffff', textoFundo: '#ffffff', textoTexto: '#22262b' } },
  central: { titulo: 'Central', linha: true, cores: { nomeFundo: '#4da3ff', nomeTexto: '#b9dcff', textoFundo: '#0f2747', textoTexto: '#ffffff' } },
} satisfies Record<string, { titulo: string; linha: boolean; cores: Cores }>;

export type Modelo = keyof typeof MODELOS;
export const ehModelo = (v: unknown): v is Modelo => typeof v === 'string' && Object.hasOwn(MODELOS, v);

const rgb = (cor: string) => [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));

/** Contraste entre duas cores pela WCAG, de 1 a 21. */
export function contraste(a: string, b: string): number {
  const luz = (cor: string) => {
    const [r, g, z] = rgb(cor).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * z;
  };
  const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** O que pode dar errado no ar com estas cores. */
export function problemas(modelo: Modelo, c: Cores): string[] {
  const lista: string[] = [];
  if (contraste(c.nomeTexto, MODELOS[modelo].linha ? c.textoFundo : c.nomeFundo) < 4.5) lista.push('Nome com pouco contraste: pode ficar difícil de ler.');
  if (contraste(c.textoTexto, c.textoFundo) < 4.5) lista.push('Mensagem com pouco contraste: pode ficar difícil de ler.');
  const some = Object.values(c).some((cor) => {
    const [r, g, b] = rgb(cor);
    return g > 120 && g > r * 1.5 && g > b * 1.5;
  });
  if (some) lista.push('Há um verde parecido com o fundo de recorte: ele pode sumir no vMix. Troque a cor ou use o link transparente.');
  return lista;
}
