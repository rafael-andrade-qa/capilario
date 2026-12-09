// Ficha de exemplo (dados fictícios) para simular a função hair-report nos testes e nos prints.
export const SAMPLE_RESULT = {
  hair_type: 'Ondulado 2C',
  tendency: 'tende a 3A no dia 2',
  goal: 'Quero um cabelo prático: lavo, passo os produtos e ele seca pronto para o dia, sem escova.',
  evolution: 'Em novembro as análises liam 2B; desde dezembro, 2C.',
  traits: ['fio médio', 'boa densidade', 'topo mais solto', 'nuca bem enrolada'],
  summary:
    'Seu cabelo é ondulado e fecha em cachos soltos no dia seguinte, principalmente atrás e nas laterais. O ponto de atenção é o topo e a frente, que ficam mais abertos e com frizz fino em todas as finalizações.',
  zones: {
    nape: 'Enrola mais que o resto: S fechado, quase cacho, e agrupa bem. Encolhe bastante ao secar.',
    sides: 'Ondas marcadas e agrupadas, parecidas com a nuca. Também encolhem ao secar.',
    top: 'Mais aberto e solto, com pontas mais claras. Provavelmente ainda tem comprimento antigo.',
    front: 'Muito volume e frizz fino; os fios soltam fácil quando mexidos.',
  },
  behavior: [
    'O dia 2 é melhor que o dia 1: as ondas fecham e agrupam mais.',
    'Encolhe bastante do molhado para o seco, principalmente atrás.',
    'Ar úmido arma o topo e a frente, mesmo com fixador.',
  ],
  history:
    'Fez selagem e usava escova giratória quase todo dia. Como as laterais são curtas e cortadas sempre, ali o cabelo já é quase todo novo; o topo, mais comprido, provavelmente ainda tem a parte com química, e por isso fica mais solto.',
  routine: 'Lava com shampoo e condicionador, usa leave-in e finaliza com creme de pentear e geleia. Não usa escova.',
  consider: [
    'Corte a seco, com o cabelo já finalizado, para ver onde cada onda cai.',
    'Camadas no topo para tirar peso e deixar as ondas de cima aparecerem.',
    'Ir tirando aos poucos o comprimento antigo do topo e da frente.',
    'Cuidado com o encolhimento nas laterais: cortar menos do que parece.',
  ],
  avoid: ['Navalha e tesoura desfiadeira: abrem a onda e aumentam o frizz.', 'Repicar a frente molhada: ela encolhe e sobe.'],
  face: {
    shape: 'oval',
    second: 'retangular',
    features: ['entradas nas têmporas', 'testa alta'],
    why: 'O rosto é mais comprido que largo e afina suave até o queixo.',
  },
  styles: [
    { name: 'Shag ondulado', why: 'Camadas que tiram peso do topo e deixam a onda aparecer no cabelo todo.', search: 'shag ondulado' },
    { name: 'Textured crop', why: 'Laterais mais baixas e textura em cima, para quem quer menos manutenção.', search: 'textured crop cabelo ondulado' },
    { name: 'Franja cortina', why: 'Usa o volume da frente a favor, caindo para os lados.', search: 'franja cortina cabelo ondulado' },
  ],
}
