# Radar Guarda-Mor — Windows 1.0.0

Aplicativo desktop para Windows 10/11 de 64 bits (x64), com Electron isolado em `desktop/`. Não requer navegador separado nem Node.js no computador do usuário.

## Distribuição

Na aba Actions do GitHub, execute **Radar Guarda-Mor Windows** ou abra a execução do último commit. O artefato `Radar-Guarda-Mor-Windows-x64` contém:

- `Radar-Guarda-Mor-Setup-1.0.0-x64.exe`: instalador por usuário, com atalhos e desinstalação.
- `Radar-Guarda-Mor-Portable-1.0.0-x64.exe`: versão sem instalação.
- `SHA256SUMS.txt`: integridade dos dois executáveis.

Os executáveis não têm assinatura Authenticode nesta etapa; o Windows pode exibir um aviso de reputação. Para distribuir amplamente, configure assinatura de código antes de uma versão pública definitiva.

## Comportamento

A janela carrega o painel HTTPS oficial do projeto, sem integração Node.js na página, com isolamento de contexto, sandbox, permissões negadas e links externos no navegador padrão. Aplica CSS exclusivamente desktop, com duas colunas em telas largas e radar maior. Usa armazenamento persistente do perfil do aplicativo, separado do navegador e do celular. O painel e os dados meteorológicos dependem da internet; em falha de carregamento é apresentada uma tela local com instrução de nova tentativa. As alterações publicadas no site passam a aparecer na janela desktop sem reinstalação, mas alterações no Electron ou na interface exclusiva desktop exigem um novo instalador.

Menu Radar: Início, Atualizar (F5) e avisos INMET. Menu Exibir: ampliação da interface, tamanho original e tela cheia. A ampliação é da interface, não zoom cartográfico.

## Desenvolvimento

Com Node.js 24 e Windows x64:

```powershell
cd desktop
npm install
npm test
npm start
```

O workflow gera o ícone a partir do ícone existente, compila os dois executáveis, verifica a inicialização local do aplicativo empacotado e publica os artefatos. O teste de inicialização não valida a disponibilidade das APIs meteorológicas nem substitui a homologação visual em um PC real.
