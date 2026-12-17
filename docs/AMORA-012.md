# AMORA-012 — Ajuda em Próximos pagamentos

Antes, “Total previsto” não explicitava que incluía as metas, e “Sobra acumulada” não explicava como o mês anterior afetava o atual.

Em ui.js, paymentSection consulta o indicador ativo ao abrir a ajuda. Exibe o saldo de hoje ou o resultado do mês anterior, a entrada estimada quando aplicável e o total de contas e metas. paymentSummary é compartilhado pelo card e pelo modal. Um resultado negativo mostra quanto pode faltar em valor absoluto. Zero é uma sobra de zero. Saldo ausente aparece como indisponível.

O cálculo de room permanece o mesmo. O teste no Chromium abre a ajuda após avançar um mês, verifica o mês exibido e os termos em destaque e cobre resultado zero, negativo e ausente. Cache amora-shell-24.
