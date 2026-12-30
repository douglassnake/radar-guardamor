# Radar Guarda-Mor Mobile

Aplicativo nativo com Capacitor para Android e iOS.

## Radar interativo V24

Use Node 22 ou superior e Python 3. Para criar os projetos nativos execute `npm install` e, de acordo com a plataforma, `npm run native:android:init` ou `npm run native:ios:init`. Esses comandos aplicam as permissões de localização após a criação do projeto. Para um projeto preexistente execute `python3 scripts/configure_location.py android` ou `python3 scripts/configure_location.py ios`. Sincronize com `npm run native:sync`.

A posição é opcional e usada apenas sob demanda no mapa. Não há rastreamento em segundo plano. A tela de previsão continua usando a cidade selecionada. O mapa usa blocos da área visível, inclusive após centralizar na posição do aparelho. Os índices dos blocos podem indicar a região consultada aos provedores. Ao enviar às lojas, confira a declaração de privacidade de acordo com o uso efetivo dos serviços.

Teste em aparelho antes de distribuir. Confira a navegação sem acesso ao GPS, o pedido de permissão apenas ao tocar em **Minha posição**, a indicação de precisão, a opção **Cidade**, a animação de chuva com zoom e a recuperação após trocar de município. O executável Electron mantém a política de bloqueio de permissões, com navegação manual.

A escala cartográfica vai de 5 a 12. O [RainViewer](https://www.rainviewer.com/api/weather-maps-api.html) usa nível máximo 7. Acima desse nível os blocos de chuva e cobertura são ampliados com a mesma projeção do mapa-base. Os anéis de 10, 25, 50 e 100 km e a distância da mira usam uma Terra esférica de raio médio 6.371,0088 km. As verificações locais de chuva permanecem com as regras da [V23](V23.md).
