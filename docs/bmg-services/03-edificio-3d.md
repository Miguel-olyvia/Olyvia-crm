# O edifício em 3D

O pedido do Rúben, a 15 de dezembro de 2026, foi «elevar a fasquia» na gestão dos prédios. Isso quer dizer quatro coisas:

- um mapa 3D interativo, reconstruído a partir do Google Maps e da morada da empresa do cliente;
- o interior preenchido com vídeos e plantas, com a IA a refazer tudo em modelos 3D dentro da Olyvia;
- um acesso para o cliente gerar alertas e falar connosco;
- uma área dos técnicos, onde cada um só vê as suas rotinas, os mapas e os alertas.

## O edifício é o centro

- **Cada edifício existe uma vez** e é partilhado.
- **A BMG vê todos.** A BM24 e a BMClean veem os edifícios onde trabalham.
- **A ficha do edifício tem oito separadores:**
  - Mapa 3D;
  - Pisos e espaços;
  - Equipamentos;
  - Serviços e contrato;
  - Planeado;
  - Pedidos e alertas;
  - Documentos;
  - Historial.
- **Cada empresa abre a ficha no separador que lhe interessa:** a BM24 nos equipamentos, a BMClean nos espaços, a BMG no contrato.

## Como se faz

1. **A morada.** O Google dá as coordenadas e mostra o prédio em 3D realista, com a rua à volta. Marca-se o contorno do edifício.
2. **As plantas e os vídeos.** Carregam-se as plantas, em PDF ou imagem, e vídeos feitos no telemóvel a percorrer cada piso.
3. **A IA monta.** Lê as plantas e os vídeos e propõe pisos, espaços e equipamentos: extintores, quadros, AVAC, bombas, portões, contadores. Monta o interior com modelos 3D. Uma pessoa revê e valida.
4. **O edifício vivo.**
   - Cada espaço e cada equipamento é clicável e mostra o historial, a próxima preventiva, os alertas e o QR.
   - Ao entrar no prédio, passa-se do mapa do Google para o nosso visualizador 3D.

## O caso dos dois andares

O primeiro edifício é o de um cliente que ocupa **dois andares de um prédio**. Faz-se assim:

- **No mapa do Google:** o prédio aparece inteiro, como é na rua.
- **Na nossa camada:**
  - o prédio fica dividido em andares;
  - os dois andares do cliente ficam destacados e com interior;
  - os outros andares ficam só como volume, sem nada dentro.
- **Ao tocar num dos andares do cliente,** entra-se no interior, com espaços, equipamentos e alertas.

## A tecnologia do Google

Confirmada na documentação atual do Maps JavaScript, a 15 de dezembro de 2026:

- **`Map3DElement`:**
  - mostra o mapa 3D realista nos modos `SATELLITE` ou `HYBRID`;
  - leva a câmara até à morada com `flyCameraTo`;
  - roda à volta do prédio com `flyCameraAround`.
- **`Model3DElement`:** coloca no mapa um modelo nosso em glTF (`.glb`), no sítio certo, com posição, orientação e escala.
- **`Polygon3DElement`, `Marker3DInteractiveElement` e `PopoverElement`:** servem para o contorno, os pontos clicáveis e as janelas de informação.
- **As coordenadas** vêm da morada, pela geocodificação.

## O que a Olyvia já tem e serve

- **Plantas pelos documentos:** a função `obra-planta-docs`, com Gemini, já lê plantas e monta o 3D da obra.
- **O visualizador 3D e a biblioteca de modelos** do Estúdio.
- **O Blender,** para imagens de qualidade.
- **A Olyvia por voz e chat,** com a base de conhecimento.
- **O Hoje do técnico no telemóvel,** com a barra «Agora» e as horas num toque.
- **O portal do cliente e a conversa.** A mecânica aproveita-se; o design é novo.

## Os limites

- **O Google só dá o exterior.** O interior é sempre nosso.
- **Não há 3D realista em todas as moradas.** Confirma-se morada a morada. Sem cobertura, mostra-se o mapa normal com o nosso modelo.
- **É preciso uma chave de browser da Google Maps Platform,** com faturação ativa e limitada aos domínios da Olyvia. Cada carregamento do mapa tem custo.
  - Hoje existe uma `GOOGLE_MAPS_API_KEY`, mas só no servidor, para o Distance Matrix da função `auto-schedule`.
  - Essa chave não deve ir para o browser.
- **Os vídeos ajudam, mas não medem.** As medidas certas vêm das plantas. O vídeo serve para encontrar espaços e equipamentos.
