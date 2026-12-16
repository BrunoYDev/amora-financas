# Arquitetura

O backend serve somente os arquivos públicos explicitamente permitidos em app.py. A pasta de dados é externa ao código. O frontend calcula os resumos em engine.js; o backend guarda os movimentos bancários originais e as preferências de planejamento. automation.py coordena as consultas e notify.cjs envia avisos. As URLs públicas permanecem iguais após a reorganização. O instalador copia backend e frontend preservando a base privada. Os testes usam dados fictícios e diretórios temporários.
