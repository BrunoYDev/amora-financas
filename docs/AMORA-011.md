# AMORA-011 — Grupos de aplicações e navegação mensal

Antes, o nome curto do produto unia investimentos com taxas diferentes. O extrato, os resgates e o saldo apareciam juntos. Agora investments.identify cria um identificador estável de grupo por conexão, emissor, produto, nome e condições de rendimento. Sem taxa numérica, aplicações sem identificação de caixinha ficam separadas por lote. O histórico mensal continua por lote.

O grupo representa condições iguais. Não garante a identidade de uma caixinha do banco. Não inferir nomes comerciais pela taxa ou pelo comportamento. Caixinhas sem posição enviada não podem ser enumeradas. Exibir os resgates no mês correspondente mesmo para lotes encerrados.

O lápis grava somente bucket:<identificador do grupo> na instalação local. Nome vazio desfaz o apelido. Detalhes mantém o produto original. A chave não depende do saldo, das datas de consulta ou dos apelidos. Mudanças de conexão ou condições podem gerar outro grupo. Nomes antigos por lote não são propagados automaticamente.

Em Próximos pagamentos a rolagem horizontal nativa usa encaixe por mês, quatro indicadores clicáveis, setas do teclado, Home e End. Só o mês ativo é interativo. O modal de investimentos separa explicações e ações em uma grade com espaçamento próprio.

Testar separação e estabilidade em test_amora009.py. No Chromium validar persistência do nome, espaçamento, toque nos indicadores e gesto horizontal. Cache amora-shell-23.
