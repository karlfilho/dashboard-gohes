# Painel GO · HES

Panorama da Tocoginecologia do Hospital Estadual de Sumaré para a diretoria: metas do relatório mensal,
volume de atendimentos, cobertura da escala por setor e períodos críticos do CO. Só números agregados.

- `build.py` lê o banco "📊 Relatório Mensal GO — HES" no Notion (secret `NOTION_TOKEN`) e a escala
  publicada em `escala-hes-site`; gera `site/data.json` (nunca vai para o git).
- `metas.json`: indicadores e metas. Indicador novo = coluna no banco + linha aqui.
- Forçar atualização: `gh workflow run atualizar.yml -R karlfilho/dashboard-gohes`
